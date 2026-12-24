import hashlib

from django.core.exceptions import RequestDataTooBig, ValidationError as DjangoValidationError
from django.db import IntegrityError, connection, transaction
from django.db.models import Count, Max, Prefetch
from django.db.models.deletion import ProtectedError
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from rest_framework import status
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsManagerUser, IsStaffUser

from .media_library import (
    MediaInUseError,
    delete_uploaded_media_asset,
    get_max_video_upload_bytes,
    list_media_library_assets,
    process_and_store_uploaded_video,
)
from .media_upload import (
    MediaStorageError,
    MediaTooLargeError,
    MediaUploadIPRateThrottle,
    MediaUploadUserRateThrottle,
    MediaValidationError,
    get_max_upload_bytes,
    process_and_store_uploaded_image,
)

from .locks import acquire_catalog_consistency_lock
from .manage_serializers import (
    GalleryReorderSerializer,
    ManageEditorialBlockSerializer,
    ManageEventCategorySerializer,
    ManageEventSeriesCreateSerializer,
    ManageEventSeriesReadSerializer,
    ManageGalleryCollectionSerializer,
    ManageHomepageFavoritesUpdateSerializer,
    ManageMenuCategorySerializer,
    ManageMenuItemSerializer,
    ManageSiteSettingsSerializer,
    ReorderIdsSerializer,
    parse_optional_date,
    parse_optional_time,
    raise_as_drf_validation_error,
)
from .models import (
    EditorialBlock,
    EventCategory,
    EventOccurrenceException,
    EventSchedule,
    EventSeries,
    GalleryCollection,
    HomepageFavorite,
    MenuCategory,
    MenuItem,
    PublicSiteSettings,
)
from .recurrence import (
    cancel_occurrence,
    edit_entire_series,
    edit_occurrence,
    edit_selected_and_future,
    stop_future_occurrences,
    unstop_future_occurrences,
)


def _require_json_object(request) -> dict:
    if not isinstance(request.data, dict):
        raise DRFValidationError({"detail": "Request body must be a JSON object."})
    return request.data


def _acquire_scope_lock(scope: str) -> None:
    """Acquire a transaction-scoped PostgreSQL advisory lock for ``scope``.

    The lock is held automatically until the surrounding ``transaction.atomic()``
    commits or rolls back, serializing concurrent operations even on empty
    tables while allowing independent scopes to run concurrently.
    """

    if connection.vendor != "postgresql":
        return
    digest = hashlib.sha256(f"sinadia:catalog:{scope}".encode("utf-8")).digest()
    lock_key = int.from_bytes(digest[:8], "big", signed=True)
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [lock_key])


def _next_position(queryset) -> int:
    current_max = queryset.aggregate(max_pos=Max("position"))["max_pos"]
    return 1 if current_max is None else int(current_max) + 1


def _atomic_reorder(queryset, ordered_ids: list[int], *, lock_scope: str | None = None) -> None:
    """Atomically reorder all rows in ``queryset`` to match ``ordered_ids``.

    Acquires the optional transaction-scoped advisory lock before row locks so
    reorders and concurrent automatic-position inserts follow one consistent
    lock order, then applies a two-phase positive-offset shift inside
    ``transaction.atomic()`` so both immediate and deferred PostgreSQL unique
    constraints on ``position`` remain valid throughout the transaction.
    """

    with transaction.atomic():
        if lock_scope in ("position:menu_category", "position:menu_item"):
            acquire_catalog_consistency_lock()
        if lock_scope:
            _acquire_scope_lock(lock_scope)
        rows = list(queryset.select_for_update().order_by("position", "pk"))
        by_id = {row.pk: row for row in rows}
        expected_ids = set(by_id.keys())
        submitted_ids = set(ordered_ids)

        if submitted_ids != expected_ids:
            missing = sorted(expected_ids - submitted_ids)
            unexpected = sorted(submitted_ids - expected_ids)
            detail = {}
            if missing:
                detail["missing_ids"] = missing
            if unexpected:
                detail["unexpected_ids"] = unexpected
            raise DRFValidationError(
                {
                    "ids": "Reorder payload must include every record in scope exactly once.",
                    **detail,
                }
            )

        if not rows:
            return

        offset = max(row.position for row in rows) + len(rows) + 10
        for idx, row_id in enumerate(ordered_ids):
            row = by_id[row_id]
            row.position = offset + idx
            row.save(update_fields=("position",))

        for idx, row_id in enumerate(ordered_ids, start=1):
            row = by_id[row_id]
            row.position = idx
            row.save(update_fields=("position",))


def _save_with_full_clean(instance, *, update_fields=None):
    try:
        instance.full_clean()
        if update_fields is not None:
            instance.save(update_fields=update_fields)
        else:
            instance.save()
    except DjangoValidationError as exc:
        raise_as_drf_validation_error(exc)
    except IntegrityError as exc:
        raise DRFValidationError({"detail": "Request conflicts with an existing unique constraint."}) from exc
    return instance


@method_decorator(never_cache, name="dispatch")
class StaffManagementAPIView(APIView):
    """Base class for all authenticated staff management endpoints."""

    permission_classes = [IsStaffUser]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


# ---------------------------------------------------------------------------
# Menu Categories
# ---------------------------------------------------------------------------


class ManageMenuCategoryListCreateView(StaffManagementAPIView):
    http_method_names = ["get", "post", "head", "options"]

    def get(self, request):
        qs = MenuCategory.objects.annotate(item_count=Count("items")).order_by("position", "pk")
        return Response({"categories": ManageMenuCategorySerializer(qs, many=True).data})

    def post(self, request):
        serializer = ManageMenuCategorySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            acquire_catalog_consistency_lock()
            _acquire_scope_lock("position:menu_category")
            position = serializer.validated_data.get("position")
            if position is None:
                position = _next_position(MenuCategory.objects.all())
            category = MenuCategory(
                name=serializer.validated_data["name"],
                position=position,
            )
            _save_with_full_clean(category)
        category.item_count = 0
        return Response(
            ManageMenuCategorySerializer(category).data,
            status=status.HTTP_201_CREATED,
        )


class ManageMenuCategoryDetailView(StaffManagementAPIView):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def _get_object(self, pk: int) -> MenuCategory:
        return get_object_or_404(MenuCategory.objects.annotate(item_count=Count("items")), pk=pk)

    def get(self, request, pk: int):
        return Response(ManageMenuCategorySerializer(self._get_object(pk)).data)

    def patch(self, request, pk: int):
        category = self._get_object(pk)
        serializer = ManageMenuCategorySerializer(category, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            acquire_catalog_consistency_lock()
            if "position" in serializer.validated_data:
                _acquire_scope_lock("position:menu_category")
            locked = get_object_or_404(MenuCategory.objects.select_for_update(), pk=category.pk)
            for field, value in serializer.validated_data.items():
                setattr(locked, field, value)
            _save_with_full_clean(locked)
        locked.item_count = locked.items.count()
        return Response(ManageMenuCategorySerializer(locked).data)

    def delete(self, request, pk: int):
        with transaction.atomic():
            acquire_catalog_consistency_lock()
            category = get_object_or_404(MenuCategory.objects.select_for_update(), pk=pk)
            item_count = category.items.count()
            if item_count > 0:
                return Response(
                    {
                        "detail": "Cannot delete a menu category that is still referenced by menu items.",
                        "item_count": item_count,
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            deleted_id = category.pk
            try:
                with transaction.atomic():
                    category.delete()
            except (ProtectedError, IntegrityError):
                return Response(
                    {
                        "detail": "Cannot delete a menu category that is still referenced by menu items.",
                        "item_count": category.items.count(),
                    },
                    status=status.HTTP_409_CONFLICT,
                )
        return Response({"action": "deleted", "id": deleted_id})


class ManageMenuCategoryReorderView(StaffManagementAPIView):
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = ReorderIdsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        _atomic_reorder(
            MenuCategory.objects.all(),
            serializer.validated_data["ids"],
            lock_scope="position:menu_category",
        )
        qs = MenuCategory.objects.annotate(item_count=Count("items")).order_by("position", "pk")
        return Response({"categories": ManageMenuCategorySerializer(qs, many=True).data})


# ---------------------------------------------------------------------------
# Menu Items
# ---------------------------------------------------------------------------


class ManageMenuItemListCreateView(StaffManagementAPIView):
    http_method_names = ["get", "post", "head", "options"]

    def get(self, request):
        qs = MenuItem.objects.select_related("category").order_by("position", "pk")
        category_id = request.query_params.get("category_id")
        if category_id:
            try:
                qs = qs.filter(category_id=int(category_id))
            except ValueError as exc:
                raise DRFValidationError({"category_id": "category_id must be an integer."}) from exc
        available_param = request.query_params.get("is_available")
        if available_param in {"true", "false"}:
            qs = qs.filter(is_available=(available_param == "true"))
        return Response(
            {
                "currency": "toman",
                "items": ManageMenuItemSerializer(qs, many=True).data,
            }
        )

    def post(self, request):
        serializer = ManageMenuItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                acquire_catalog_consistency_lock()
                _acquire_scope_lock("position:menu_item")
                data = dict(serializer.validated_data)
                category = data["category"]
                if not MenuCategory.objects.select_for_update().filter(pk=category.pk).exists():
                    raise DRFValidationError({"category_id": "Selected menu category no longer exists."})
                if data.get("position") is None:
                    data["position"] = _next_position(MenuItem.objects.all())
                item = MenuItem(**data)
                _save_with_full_clean(item)
        except IntegrityError as exc:
            raise DRFValidationError({"detail": "Request conflicts with an existing database constraint."}) from exc
        item = MenuItem.objects.select_related("category").get(pk=item.pk)
        return Response(ManageMenuItemSerializer(item).data, status=status.HTTP_201_CREATED)


class ManageMenuItemDetailView(StaffManagementAPIView):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get(self, request, pk: int):
        item = get_object_or_404(MenuItem.objects.select_related("category"), pk=pk)
        return Response(ManageMenuItemSerializer(item).data)

    def patch(self, request, pk: int):
        item = get_object_or_404(MenuItem.objects.select_related("category"), pk=pk)
        serializer = ManageMenuItemSerializer(item, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                # Global lock order: catalog_consistency -> advisory("position:menu_item") -> MenuCategory -> MenuItem
                acquire_catalog_consistency_lock()
                if "position" in serializer.validated_data:
                    _acquire_scope_lock("position:menu_item")
                if "category" in serializer.validated_data:
                    target_category = serializer.validated_data["category"]
                    if not MenuCategory.objects.select_for_update().filter(pk=target_category.pk).exists():
                        raise DRFValidationError({"category_id": "Selected menu category no longer exists."})
                locked = get_object_or_404(MenuItem.objects.select_for_update(of=("self",)), pk=item.pk)
                for field, value in serializer.validated_data.items():
                    setattr(locked, field, value)
                _save_with_full_clean(locked)
        except IntegrityError as exc:
            raise DRFValidationError({"detail": "Request conflicts with an existing database constraint."}) from exc
        locked = MenuItem.objects.select_related("category").get(pk=locked.pk)
        return Response(ManageMenuItemSerializer(locked).data)

    def delete(self, request, pk: int):
        """D07: Archive/deactivate menu item without destroying historical records."""

        with transaction.atomic():
            acquire_catalog_consistency_lock()
            item = get_object_or_404(MenuItem.objects.select_for_update().select_related("category"), pk=pk)
            if item.is_available:
                item.is_available = False
                _save_with_full_clean(item, update_fields=("is_available",))
        return Response(
            {
                "action": "archived",
                "item": ManageMenuItemSerializer(item).data,
            }
        )


class ManageMenuItemReorderView(StaffManagementAPIView):
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = ReorderIdsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        _atomic_reorder(
            MenuItem.objects.all(),
            serializer.validated_data["ids"],
            lock_scope="position:menu_item",
        )
        qs = MenuItem.objects.select_related("category").order_by("position", "pk")
        return Response({"items": ManageMenuItemSerializer(qs, many=True).data})


# ---------------------------------------------------------------------------
# Homepage Favorites
# ---------------------------------------------------------------------------


class ManageHomepageFavoritesView(StaffManagementAPIView):
    http_method_names = ["get", "put", "head", "options"]

    def _serialize_groups(self) -> dict[str, list[int]]:
        grouped: dict[str, list[int]] = {group: [] for group in HomepageFavorite.Group.values}
        for fav in HomepageFavorite.objects.order_by("group", "position", "pk"):
            grouped[fav.group].append(fav.item_id)
        return grouped

    def get(self, request):
        return Response({"favorites": self._serialize_groups()})

    def put(self, request):
        serializer = ManageHomepageFavoritesUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        all_item_ids = {
            item_id
            for group in HomepageFavorite.Group.values
            for item_id in data.get(group, [])
        }
        with transaction.atomic():
            _acquire_scope_lock("homepage_favorites")
            existing_ids = set(MenuItem.objects.filter(pk__in=all_item_ids).values_list("pk", flat=True))
            missing = sorted(all_item_ids - existing_ids)
            if missing:
                raise DRFValidationError({"detail": f"Unknown menu item IDs: {missing}"})

            HomepageFavorite.objects.all().delete()
            for group in HomepageFavorite.Group.values:
                for pos, item_id in enumerate(data.get(group, []), start=1):
                    fav = HomepageFavorite(group=group, item_id=item_id, position=pos)
                    _save_with_full_clean(fav)
        return Response({"favorites": self._serialize_groups()})


# ---------------------------------------------------------------------------
# Event Categories
# ---------------------------------------------------------------------------


class ManageEventCategoryListCreateView(StaffManagementAPIView):
    http_method_names = ["get", "post", "head", "options"]

    def get(self, request):
        qs = EventCategory.objects.annotate(schedule_count=Count("schedules")).order_by("position", "pk")
        return Response({"categories": ManageEventCategorySerializer(qs, many=True).data})

    def post(self, request):
        serializer = ManageEventCategorySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            _acquire_scope_lock("position:event_category")
            position = serializer.validated_data.get("position")
            if position is None:
                position = _next_position(EventCategory.objects.all())
            category = EventCategory(
                name=serializer.validated_data["name"],
                position=position,
            )
            _save_with_full_clean(category)
        category.schedule_count = 0
        return Response(
            ManageEventCategorySerializer(category).data,
            status=status.HTTP_201_CREATED,
        )


class ManageEventCategoryDetailView(StaffManagementAPIView):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def _get_object(self, pk: int) -> EventCategory:
        return get_object_or_404(EventCategory.objects.annotate(schedule_count=Count("schedules")), pk=pk)

    def get(self, request, pk: int):
        return Response(ManageEventCategorySerializer(self._get_object(pk)).data)

    def patch(self, request, pk: int):
        category = self._get_object(pk)
        serializer = ManageEventCategorySerializer(category, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            if "position" in serializer.validated_data:
                _acquire_scope_lock("position:event_category")
            locked = get_object_or_404(EventCategory.objects.select_for_update(), pk=category.pk)
            for field, value in serializer.validated_data.items():
                setattr(locked, field, value)
            _save_with_full_clean(locked)
        locked.schedule_count = locked.schedules.count()
        return Response(ManageEventCategorySerializer(locked).data)

    def delete(self, request, pk: int):
        with transaction.atomic():
            category = get_object_or_404(EventCategory.objects.select_for_update(), pk=pk)
            schedule_count = category.schedules.count()
            if schedule_count > 0:
                return Response(
                    {
                        "detail": "Cannot delete an event category that is still referenced by event schedules.",
                        "schedule_count": schedule_count,
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            deleted_id = category.pk
            try:
                with transaction.atomic():
                    category.delete()
            except (ProtectedError, IntegrityError):
                return Response(
                    {
                        "detail": "Cannot delete an event category that is still referenced by event schedules.",
                        "schedule_count": category.schedules.count(),
                    },
                    status=status.HTTP_409_CONFLICT,
                )
        return Response({"action": "deleted", "id": deleted_id})


class ManageEventCategoryReorderView(StaffManagementAPIView):
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = ReorderIdsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        _atomic_reorder(
            EventCategory.objects.all(),
            serializer.validated_data["ids"],
            lock_scope="position:event_category",
        )
        qs = EventCategory.objects.annotate(schedule_count=Count("schedules")).order_by("position", "pk")
        return Response({"categories": ManageEventCategorySerializer(qs, many=True).data})


# ---------------------------------------------------------------------------
# Event Series & Schedules (reusing recurrence.py domain services)
# ---------------------------------------------------------------------------


def _event_series_admin_queryset():
    return EventSeries.objects.administrative().prefetch_related(
        Prefetch(
            "schedules",
            queryset=EventSchedule.objects.select_related("category").order_by("revision", "pk"),
        ),
        Prefetch(
            "occurrence_exceptions",
            queryset=EventOccurrenceException.objects.order_by("occurrence_on", "pk"),
        ),
    )


class ManageEventSeriesListCreateView(StaffManagementAPIView):
    http_method_names = ["get", "post", "head", "options"]

    def get(self, request):
        qs = _event_series_admin_queryset().order_by("pk")
        status_filter = request.query_params.get("status")
        if status_filter in EventSeries.Status.values:
            qs = qs.filter(status=status_filter)
        return Response({"events": ManageEventSeriesReadSerializer(qs, many=True).data})

    def post(self, request):
        serializer = ManageEventSeriesCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            with transaction.atomic():
                if not EventCategory.objects.select_for_update().filter(pk=data["category"].pk).exists():
                    raise DRFValidationError({"category_id": "Selected event category no longer exists."})
                series = EventSeries(status=data["status"])
                _save_with_full_clean(series)
                schedule = EventSchedule(
                    series=series,
                    category=data["category"],
                    revision=1,
                    title=data["title"],
                    description=data.get("description", ""),
                    start_on=data["start_on"],
                    start_time=data.get("start_time"),
                    end_on=data.get("end_on"),
                    end_time=data.get("end_time"),
                    image=data.get("image", ""),
                    alt=data.get("alt", ""),
                    recurrence=data["recurrence"],
                    weekday=data.get("weekday"),
                    recurrence_end_on=data.get("recurrence_end_on"),
                    date_confirmation_required=False,
                    date_confirmation_reason="",
                )
                _save_with_full_clean(schedule)
                # Re-validate series status against active schedule invariants
                _save_with_full_clean(series, update_fields=("status",))
        except IntegrityError as exc:
            raise DRFValidationError({"detail": "Request conflicts with an existing database constraint."}) from exc

        loaded = _event_series_admin_queryset().get(pk=series.pk)
        return Response(ManageEventSeriesReadSerializer(loaded).data, status=status.HTTP_201_CREATED)


class ManageEventSeriesDetailView(StaffManagementAPIView):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get(self, request, pk: int):
        series = get_object_or_404(_event_series_admin_queryset(), pk=pk)
        return Response(ManageEventSeriesReadSerializer(series).data)

    def patch(self, request, pk: int):
        payload = _require_json_object(request)

        allowed_fields = {
            "status",
            "category_id",
            "title",
            "description",
            "start_time",
            "end_on",
            "end_jalali",
            "end_time",
            "recurrence_end_on",
            "recurrence_end_jalali",
            "image",
            "alt",
        }
        unexpected = set(payload.keys()) - allowed_fields
        if unexpected:
            raise DRFValidationError(
                {"detail": f"Unsupported fields for whole-series update: {', '.join(sorted(unexpected))}."}
            )

        try:
            with transaction.atomic():
                # Global lock order: EventCategory -> EventSeries -> EventSchedule
                changes = {}
                if "category_id" in payload:
                    try:
                        target_category_id = int(payload["category_id"])
                    except (TypeError, ValueError) as exc:
                        raise DRFValidationError({"category_id": "Invalid event category."}) from exc
                    target_category = EventCategory.objects.select_for_update().filter(pk=target_category_id).first()
                    if target_category is None:
                        raise DRFValidationError({"category_id": "Selected event category no longer exists."})
                    changes["category"] = target_category

                series = get_object_or_404(EventSeries.objects.select_for_update(), pk=pk)

                for text_field in ("title", "description", "image", "alt"):
                    if text_field in payload:
                        changes[text_field] = payload[text_field]
                if "start_time" in payload:
                    changes["start_time"] = parse_optional_time(payload["start_time"], "start_time")
                if "end_time" in payload:
                    changes["end_time"] = parse_optional_time(payload["end_time"], "end_time")
                if "end_on" in payload or "end_jalali" in payload:
                    changes["end_on"] = parse_optional_date(
                        payload.get("end_on"),
                        payload.get("end_jalali"),
                        "end_on",
                    )
                if "recurrence_end_on" in payload or "recurrence_end_jalali" in payload:
                    changes["recurrence_end_on"] = parse_optional_date(
                        payload.get("recurrence_end_on"),
                        payload.get("recurrence_end_jalali"),
                        "recurrence_end_on",
                    )

                if changes:
                    try:
                        edit_entire_series(series, **changes)
                    except DjangoValidationError as exc:
                        raise_as_drf_validation_error(exc)

                if "status" in payload:
                    new_status = payload["status"]
                    if new_status not in EventSeries.Status.values:
                        raise DRFValidationError({"status": "Invalid event status."})
                    series.status = new_status
                    _save_with_full_clean(series, update_fields=("status",))
        except IntegrityError as exc:
            raise DRFValidationError({"detail": "Request conflicts with an existing database constraint."}) from exc

        loaded = _event_series_admin_queryset().get(pk=pk)
        return Response(ManageEventSeriesReadSerializer(loaded).data)

    def delete(self, request, pk: int):
        """D07: Hide/archive event series while preserving schedules, revisions, and exceptions."""

        with transaction.atomic():
            series = get_object_or_404(EventSeries.objects.select_for_update(), pk=pk)
            if series.status != EventSeries.Status.HIDDEN:
                series.status = EventSeries.Status.HIDDEN
                _save_with_full_clean(series, update_fields=("status",))
        loaded = _event_series_admin_queryset().get(pk=pk)
        return Response(
            {
                "action": "archived",
                "event": ManageEventSeriesReadSerializer(loaded).data,
            }
        )


class ManageEventCancelOccurrenceView(StaffManagementAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk: int):
        payload = _require_json_object(request)
        series = get_object_or_404(EventSeries, pk=pk)
        occurrence_on = parse_optional_date(
            payload.get("occurrence_on"),
            payload.get("occurrence_jalali"),
            "occurrence_on",
        )
        if occurrence_on is None:
            raise DRFValidationError({"occurrence_on": "occurrence_on or occurrence_jalali is required."})
        try:
            cancel_occurrence(series, occurrence_on)
        except DjangoValidationError as exc:
            raise_as_drf_validation_error(exc)
        loaded = _event_series_admin_queryset().get(pk=pk)
        return Response(ManageEventSeriesReadSerializer(loaded).data)


class ManageEventEditOccurrenceView(StaffManagementAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk: int):
        payload = _require_json_object(request)
        series = get_object_or_404(EventSeries, pk=pk)
        occurrence_on = parse_optional_date(
            payload.get("occurrence_on"),
            payload.get("occurrence_jalali"),
            "occurrence_on",
        )
        if occurrence_on is None:
            raise DRFValidationError({"occurrence_on": "occurrence_on or occurrence_jalali is required."})
        overrides = payload.get("overrides")
        if not isinstance(overrides, dict) or not overrides:
            raise DRFValidationError({"overrides": "Provide a non-empty overrides object."})
        parsed_overrides = dict(overrides)
        if "start_time" in parsed_overrides:
            parsed_overrides["start_time"] = parse_optional_time(parsed_overrides["start_time"], "start_time")
        if "end_time" in parsed_overrides:
            parsed_overrides["end_time"] = parse_optional_time(parsed_overrides["end_time"], "end_time")
        if "end_on" in parsed_overrides or "end_jalali" in parsed_overrides:
            parsed_overrides["end_on"] = parse_optional_date(
                parsed_overrides.get("end_on"),
                parsed_overrides.pop("end_jalali", None),
                "end_on",
            )
        try:
            edit_occurrence(series, occurrence_on, **parsed_overrides)
        except DjangoValidationError as exc:
            raise_as_drf_validation_error(exc)
        loaded = _event_series_admin_queryset().get(pk=pk)
        return Response(ManageEventSeriesReadSerializer(loaded).data)


class ManageEventEditFutureView(StaffManagementAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk: int):
        payload = _require_json_object(request)
        series = get_object_or_404(EventSeries, pk=pk)
        effective_on = parse_optional_date(
            payload.get("effective_on"),
            payload.get("effective_jalali"),
            "effective_on",
        )
        if effective_on is None:
            raise DRFValidationError({"effective_on": "effective_on or effective_jalali is required."})
        raw_changes = payload.get("changes")
        if not isinstance(raw_changes, dict) or not raw_changes:
            raise DRFValidationError({"changes": "Provide a non-empty changes object."})
        changes = dict(raw_changes)
        if "start_time" in changes:
            changes["start_time"] = parse_optional_time(changes["start_time"], "start_time")
        if "end_time" in changes:
            changes["end_time"] = parse_optional_time(changes["end_time"], "end_time")
        if "end_on" in changes or "end_jalali" in changes:
            changes["end_on"] = parse_optional_date(
                changes.get("end_on"),
                changes.pop("end_jalali", None),
                "end_on",
            )
        if "recurrence_end_on" in changes or "recurrence_end_jalali" in changes:
            changes["recurrence_end_on"] = parse_optional_date(
                changes.get("recurrence_end_on"),
                changes.pop("recurrence_end_jalali", None),
                "recurrence_end_on",
            )
        try:
            edit_selected_and_future(series, effective_on, **changes)
        except DjangoValidationError as exc:
            raise_as_drf_validation_error(exc)
        loaded = _event_series_admin_queryset().get(pk=pk)
        return Response(ManageEventSeriesReadSerializer(loaded).data)


class ManageEventStopView(StaffManagementAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk: int):
        payload = _require_json_object(request)
        series = get_object_or_404(EventSeries, pk=pk)
        last_on = parse_optional_date(
            payload.get("last_occurrence_on"),
            payload.get("last_occurrence_jalali"),
            "last_occurrence_on",
        )
        if last_on is None:
            raise DRFValidationError({"last_occurrence_on": "last_occurrence_on or last_occurrence_jalali is required."})
        try:
            stop_future_occurrences(series, last_on)
        except DjangoValidationError as exc:
            raise_as_drf_validation_error(exc)
        loaded = _event_series_admin_queryset().get(pk=pk)
        return Response(ManageEventSeriesReadSerializer(loaded).data)


class ManageEventUnstopView(StaffManagementAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk: int):
        series = get_object_or_404(EventSeries, pk=pk)
        try:
            unstop_future_occurrences(series)
        except DjangoValidationError as exc:
            raise_as_drf_validation_error(exc)
        loaded = _event_series_admin_queryset().get(pk=pk)
        return Response(ManageEventSeriesReadSerializer(loaded).data)


# ---------------------------------------------------------------------------
# Gallery Collections (GalleryItem explicitly excluded from PR04)
# ---------------------------------------------------------------------------


class ManageGalleryCollectionListCreateView(StaffManagementAPIView):
    http_method_names = ["get", "post", "head", "options"]

    def get(self, request):
        qs = GalleryCollection.objects.order_by("audience", "position", "pk")
        audience = request.query_params.get("audience")
        if audience in GalleryCollection.Audience.values:
            qs = qs.filter(audience=audience)
        return Response({"collections": ManageGalleryCollectionSerializer(qs, many=True).data})

    def post(self, request):
        serializer = ManageGalleryCollectionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            data = dict(serializer.validated_data)
            _acquire_scope_lock(f"position:gallery_collection:{data['audience']}")
            if data.get("position") is None:
                data["position"] = _next_position(
                    GalleryCollection.objects.filter(audience=data["audience"])
                )
            collection = GalleryCollection(**data)
            _save_with_full_clean(collection)
        return Response(
            ManageGalleryCollectionSerializer(collection).data,
            status=status.HTTP_201_CREATED,
        )


class ManageGalleryCollectionDetailView(StaffManagementAPIView):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get(self, request, pk: int):
        collection = get_object_or_404(GalleryCollection, pk=pk)
        return Response(ManageGalleryCollectionSerializer(collection).data)

    def patch(self, request, pk: int):
        collection = get_object_or_404(GalleryCollection, pk=pk)
        serializer = ManageGalleryCollectionSerializer(collection, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        touches_ordering = "audience" in serializer.validated_data or "position" in serializer.validated_data
        with transaction.atomic():
            # When audience or position changes, acquire both audience scope locks
            # in deterministic alphabetical order ("men" -> "women") BEFORE locking
            # the row. Any pre-lock read of collection.audience is stale under
            # concurrency, and locking the row before advisory locks would invert
            # the lock order against reorder/create. Unrelated metadata PATCHes
            # (title, description, status, etc.) acquire no advisory locks at all.
            if touches_ordering:
                for aud in sorted(GalleryCollection.Audience.values):
                    _acquire_scope_lock(f"position:gallery_collection:{aud}")
            locked = get_object_or_404(GalleryCollection.objects.select_for_update(), pk=collection.pk)
            new_audience = serializer.validated_data.get("audience", locked.audience)
            if new_audience != locked.audience and "position" not in serializer.validated_data:
                locked.position = _next_position(
                    GalleryCollection.objects.filter(audience=new_audience)
                )
            for field, value in serializer.validated_data.items():
                setattr(locked, field, value)
            _save_with_full_clean(locked)
        return Response(ManageGalleryCollectionSerializer(locked).data)

    def delete(self, request, pk: int):
        """D07: Unpublish/archive gallery collection to draft instead of physical deletion."""

        with transaction.atomic():
            collection = get_object_or_404(GalleryCollection.objects.select_for_update(), pk=pk)
            if collection.status != GalleryCollection.Status.DRAFT:
                collection.status = GalleryCollection.Status.DRAFT
                _save_with_full_clean(collection, update_fields=("status",))
        return Response(
            {
                "action": "archived",
                "collection": ManageGalleryCollectionSerializer(collection).data,
            }
        )


class ManageGalleryCollectionReorderView(StaffManagementAPIView):
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = GalleryReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        audience = serializer.validated_data["audience"]
        _atomic_reorder(
            GalleryCollection.objects.filter(audience=audience),
            serializer.validated_data["ids"],
            lock_scope=f"position:gallery_collection:{audience}",
        )
        qs = GalleryCollection.objects.filter(audience=audience).order_by("position", "pk")
        return Response({"collections": ManageGalleryCollectionSerializer(qs, many=True).data})


# ---------------------------------------------------------------------------
# Editorial Blocks
# ---------------------------------------------------------------------------

ALLOWED_EDITORIAL_BLOCK_DEFAULTS: dict[str, dict[str, str]] = {
    "home-hero-title": {
        "title": "تیتر اصلی هیروی صفحه اصلی",
        "text": "خانه سینادیا؛ سینا و نادیا",
    },
    "home-hero-tagline": {
        "title": "زیرتیتر هیروی صفحه اصلی",
        "text": "کافه، فرهنگ، رویدادها و گالری زیورآلات در مشهد",
    },
    "home-intro-title": {
        "title": "تیتر معرفی خانه در صفحه اصلی",
        "text": "پیوند کافه، فرهنگ و هنر در یک خانه",
    },
    "home-intro-copy": {
        "title": "توضیح معرفی خانه در صفحه اصلی",
        "text": "خانه سینادیا فضایی آرام و صمیمی است که فرهنگ کافه‌نشینی، حال‌وهوای کتاب و گفت‌وگو، برنامه‌های هنری و گالری زیورآلات سینادیا را در کنار هم جمع کرده است.",
    },
    "home-jewelry-title": {
        "title": "تیتر پیش‌نمایش گالری در صفحه اصلی",
        "text": "زیورآلات؛ بخشی اصیل از هویت هنری خانه",
    },
    "home-jewelry-copy": {
        "title": "توضیح پیش‌نمایش گالری در صفحه اصلی",
        "text": "در کنار فنجان قهوه و فضای فرهنگی کافه، مجموعه‌های منتخب گالری زیورآلات سینادیا را از نزدیک ببینید.",
    },
    "home-events-empty": {
        "title": "متن حالت خالی رویدادها در صفحه اصلی",
        "text": "خانه سینادیا میزبان برنامه‌های فرهنگی، هنری و دورهمی‌های منتخب است. در حال حاضر رویداد زمان‌بندی‌شده‌ای ثبت نشده؛ برای اطلاع از برنامه‌ها یا هماهنگی رویداد می‌توانید با خانه تماس بگیرید.",
    },
    "home-message": {
        "title": "عنوان بخش داستان ما",
        "text": "خانه سینادیا؛ جایی برای کمی ماندن",
    },
    "home-story": {
        "title": "متن اصلی داستان ما",
        "text": "",
    },
    "home-story-quote": {
        "title": "نقل‌قول بخش داستان ما",
        "text": "«برای کمی ماندن، همیشه جا هست.»",
    },
    "menu-intro": {
        "title": "معرفی کوتاه هدر منو",
        "text": "",
    },
    "shop-hero-eyebrow": {
        "title": "برچسب بالای هیروی گالری زیورآلات",
        "text": "زیبایی ماندگار، با امضای سینادیا",
    },
    "shop-hero-copy": {
        "title": "توضیح هیروی گالری زیورآلات",
        "text": "طراحی‌های منحصربه‌فرد سینادیا. برای درخشیدن در مهم‌ترین لحظات زندگی شما.",
    },
    "gallery-story": {
        "title": "روایت «آبیِ ماندگار» در صفحه گالری",
        "text": "",
    },
    "reservation-help": {
        "title": "راهنمای فرم رزرو خانه",
        "text": "جزئیات درخواستتان را آماده کنید و با کافه تماس بگیرید. ظرفیت و زمان برنامه‌ها در تماس بررسی می‌شود و رزرو پس از تأیید کافه قطعی است.",
    },
    "home-seo-title": {
        "title": "عنوان سئو (Meta Title) صفحه اصلی",
        "text": "خانه سینادیا | کافه و گالری زیورآلات در مشهد",
    },
    "home-seo-description": {
        "title": "توضیحات سئو (Meta Description) صفحه اصلی",
        "text": "خانه سینادیا در مشهد؛ فضای کافه، فرهنگ، رویدادها و گالری زیورآلات در احمدآباد، پاستور ۹.",
    },
    "home-hero-video": {
        "title": "ویدیوی پس‌زمینه هیرو صفحه اصلی",
        "text": "/assets/cafe/media/cinadia-hero.mp4",
    },
    "home-hero-poster": {
        "title": "تصویر پوستر ویدیوی هیرو",
        "text": "/assets/cafe/media/cinadia-poster.webp",
    },
    "home-hero-video-caption": {
        "title": "توضیح دسترسی‌پذیری ویدیوی هیرو",
        "text": "ویدیوی معرفی خانه سینادیا",
    },
    "home-story-video": {
        "title": "ویدیوی بخش داستان ما",
        "text": "/assets/cafe/media/landingpage-video.mp4",
    },
    "home-story-poster": {
        "title": "تصویر پوستر ویدیوی داستان ما",
        "text": "/assets/cafe/media/cinadia-story-poster.webp",
    },
    "home-story-video-caption": {
        "title": "توضیح دسترسی‌پذیری ویدیوی داستان ما",
        "text": "ویدیوی فضای خانه سینادیا",
    },
}


class ManageEditorialBlockListView(StaffManagementAPIView):
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        all_blocks = list(EditorialBlock.objects.order_by("block_key"))
        drafts_by_key: dict[str, EditorialBlock] = {}
        published_by_key: dict[str, EditorialBlock] = {}
        for block in all_blocks:
            if block.block_key.startswith("draft:"):
                drafts_by_key[block.block_key[6:]] = block
            else:
                published_by_key[block.block_key] = block

        all_keys = sorted(set(published_by_key.keys()) | set(drafts_by_key.keys()))
        payload = []
        for key in all_keys:
            pub = published_by_key.get(key)
            draft = drafts_by_key.get(key)
            if pub is not None:
                entry = ManageEditorialBlockSerializer(pub).data
            else:
                spec = ALLOWED_EDITORIAL_BLOCK_DEFAULTS.get(key, {"title": key, "text": ""})
                entry = {
                    "block_key": key,
                    "title": spec["title"],
                    "text": spec["text"],
                }
            entry["has_draft"] = draft is not None
            entry["draft_title"] = draft.title if draft is not None else None
            entry["draft_text"] = draft.text if draft is not None else None
            payload.append(entry)
        return Response({"editorial_blocks": payload})


class ManageEditorialBlockDetailView(StaffManagementAPIView):
    http_method_names = ["get", "patch", "head", "options"]

    def _serialize_with_draft(self, block_key: str) -> dict:
        pub = EditorialBlock.objects.filter(block_key=block_key).first()
        draft = EditorialBlock.objects.filter(block_key=f"draft:{block_key}").first()
        if pub is not None:
            data = ManageEditorialBlockSerializer(pub).data
        else:
            spec = ALLOWED_EDITORIAL_BLOCK_DEFAULTS.get(block_key)
            if spec is None:
                raise Http404("Editorial block not found.")
            data = {
                "block_key": block_key,
                "title": spec["title"],
                "text": spec["text"],
            }
        data["has_draft"] = draft is not None
        data["draft_title"] = draft.title if draft is not None else None
        data["draft_text"] = draft.text if draft is not None else None
        return data

    def get(self, request, block_key: str):
        if block_key.startswith("draft:"):
            raise Http404("Editorial block not found.")
        return Response(self._serialize_with_draft(block_key))

    @staticmethod
    def _get_or_create_locked_block(block_key: str, *, defaults: dict[str, str]) -> EditorialBlock:
        try:
            with transaction.atomic():
                obj, _ = EditorialBlock.objects.select_for_update().get_or_create(
                    block_key=block_key,
                    defaults=defaults,
                )
                return obj
        except IntegrityError:
            return EditorialBlock.objects.select_for_update().get(block_key=block_key)

    def patch(self, request, block_key: str):
        if block_key.startswith("draft:"):
            raise Http404("Editorial block not found.")
        existing = EditorialBlock.objects.filter(block_key=block_key).first()
        default_spec = ALLOWED_EDITORIAL_BLOCK_DEFAULTS.get(block_key)
        if existing is None and default_spec is None:
            raise Http404("Editorial block not found.")

        mode = str(request.data.get("mode") or "publish").strip().lower()
        if mode not in {"publish", "draft", "discard_draft"}:
            raise DRFValidationError({"mode": "mode must be one of: publish, draft, discard_draft."})

        draft_key = f"draft:{block_key}"

        with transaction.atomic():
            if mode == "discard_draft":
                EditorialBlock.objects.filter(block_key=draft_key).delete()
                return Response(self._serialize_with_draft(block_key))

            if mode == "draft":
                base_title = existing.title if existing else default_spec["title"]
                base_text = existing.text if existing else default_spec["text"]
                draft_obj = self._get_or_create_locked_block(
                    draft_key,
                    defaults={"title": base_title, "text": base_text},
                )
                serializer = ManageEditorialBlockSerializer(draft_obj, data=request.data, partial=True)
                serializer.is_valid(raise_exception=True)
                for field, value in serializer.validated_data.items():
                    setattr(draft_obj, field, value)
                _save_with_full_clean(draft_obj)
                return Response(self._serialize_with_draft(block_key))

            # mode == "publish": update published block and clear any pending draft
            if existing is None:
                block = self._get_or_create_locked_block(
                    block_key,
                    defaults={
                        "title": default_spec["title"],
                        "text": default_spec["text"],
                    },
                )
            else:
                block = EditorialBlock.objects.select_for_update().get(pk=existing.pk)

            incoming = dict(request.data)
            # If publishing without explicit title/text, promote existing draft if present
            pending_draft = EditorialBlock.objects.filter(block_key=draft_key).first()
            if pending_draft is not None and "title" not in incoming and "text" not in incoming:
                incoming["title"] = pending_draft.title
                incoming["text"] = pending_draft.text

            serializer = ManageEditorialBlockSerializer(block, data=incoming, partial=True)
            serializer.is_valid(raise_exception=True)
            for field, value in serializer.validated_data.items():
                setattr(block, field, value)
            _save_with_full_clean(block)
            EditorialBlock.objects.filter(block_key=draft_key).delete()
        return Response(self._serialize_with_draft(block_key))


# ---------------------------------------------------------------------------
# Singleton PublicSiteSettings
# ---------------------------------------------------------------------------


class ManageSiteSettingsView(StaffManagementAPIView):
    http_method_names = ["get", "put", "patch", "head", "options"]

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsManagerUser()]

    def _get_or_create_singleton(self) -> PublicSiteSettings:
        try:
            with transaction.atomic():
                obj, _ = PublicSiteSettings.objects.select_for_update().get_or_create(
                    singleton_key="site",
                    defaults={"name": "سینادیا"},
                )
                return obj
        except IntegrityError:
            return PublicSiteSettings.objects.get(singleton_key="site")

    def get(self, request):
        settings_obj = PublicSiteSettings.objects.filter(singleton_key="site").first()
        if settings_obj is None:
            return Response({"settings": None})
        return Response({"settings": ManageSiteSettingsSerializer(settings_obj).data})

    def _update(self, request, *, partial: bool):
        with transaction.atomic():
            settings_obj = self._get_or_create_singleton()
            locked = PublicSiteSettings.objects.select_for_update().get(pk=settings_obj.pk)
            serializer = ManageSiteSettingsSerializer(locked, data=request.data, partial=partial)
            serializer.is_valid(raise_exception=True)
            for field, value in serializer.validated_data.items():
                setattr(locked, field, value)
            _save_with_full_clean(locked)
        return Response({"settings": ManageSiteSettingsSerializer(locked).data})

    def patch(self, request):
        return self._update(request, partial=True)

    def put(self, request):
        return self._update(request, partial=False)


# ---------------------------------------------------------------------------
# Secure Media Upload (PR05 / D08)
# ---------------------------------------------------------------------------

MULTIPART_ENVELOPE_OVERHEAD_BYTES = 64 * 1024


@method_decorator(csrf_protect, name="dispatch")
class ManageMediaUploadView(StaffManagementAPIView):
    """Staff-only multipart image upload with Pillow validation, sanitization, and local storage."""

    http_method_names = ["post", "options"]
    parser_classes = [MultiPartParser]
    throttle_classes = [MediaUploadUserRateThrottle, MediaUploadIPRateThrottle]

    def post(self, request):
        max_bytes = get_max_upload_bytes()
        raw_content_length = request.META.get("CONTENT_LENGTH")
        if raw_content_length not in (None, ""):
            try:
                content_length = int(raw_content_length)
            except (TypeError, ValueError):
                return Response(
                    {"detail": "Invalid Content-Length header."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if content_length < 0:
                return Response(
                    {"detail": "Invalid Content-Length header."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if content_length > max_bytes + MULTIPART_ENVELOPE_OVERHEAD_BYTES:
                return Response(
                    {
                        "file": ["Image size must not exceed 2 MB."],
                        "detail": "Image size must not exceed 2 MB.",
                    },
                    status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                )

        try:
            files = request.FILES
        except RequestDataTooBig:
            return Response(
                {
                    "file": ["Image size must not exceed 2 MB."],
                    "detail": "Image size must not exceed 2 MB.",
                },
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )

        if not files:
            return Response(
                {
                    "file": ["An image file is required."],
                    "detail": "An image file is required.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if set(files.keys()) != {"file"}:
            return Response(
                {
                    "file": ["Upload the image using the 'file' form field."],
                    "detail": "Upload the image using the 'file' form field.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_files = files.getlist("file")
        if len(uploaded_files) != 1:
            return Response(
                {
                    "file": ["Upload exactly one image file per request."],
                    "detail": "Upload exactly one image file per request.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            stored = process_and_store_uploaded_image(uploaded_files[0])
        except MediaTooLargeError as exc:
            return Response(
                {"file": [str(exc)], "detail": str(exc)},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )
        except MediaValidationError as exc:
            return Response(
                {"file": [str(exc)], "detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except MediaStorageError:
            return Response(
                {"detail": "Could not store uploaded image."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response(
            {
                "url": stored.url,
                "filename": stored.filename,
                "format": stored.format,
                "content_type": stored.content_type,
                "width": stored.width,
                "height": stored.height,
                "size_bytes": stored.size_bytes,
            },
            status=status.HTTP_201_CREATED,
        )


@method_decorator(csrf_protect, name="dispatch")
class ManageVideoUploadView(StaffManagementAPIView):
    """Staff-only multipart MP4/WebM video upload with signature validation and local storage."""

    http_method_names = ["post", "options"]
    parser_classes = [MultiPartParser]
    throttle_classes = [MediaUploadUserRateThrottle, MediaUploadIPRateThrottle]

    def post(self, request):
        max_bytes = get_max_video_upload_bytes()
        limit_mb = max_bytes // (1024 * 1024)
        raw_content_length = request.META.get("CONTENT_LENGTH")
        if raw_content_length not in (None, ""):
            try:
                content_length = int(raw_content_length)
            except (TypeError, ValueError):
                return Response(
                    {"detail": "Invalid Content-Length header."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if content_length < 0:
                return Response(
                    {"detail": "Invalid Content-Length header."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if content_length > max_bytes + MULTIPART_ENVELOPE_OVERHEAD_BYTES:
                msg = f"Video size must not exceed {limit_mb} MB."
                return Response(
                    {"file": [msg], "detail": msg},
                    status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                )

        try:
            files = request.FILES
        except RequestDataTooBig:
            msg = f"Video size must not exceed {limit_mb} MB."
            return Response(
                {"file": [msg], "detail": msg},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )

        if not files or set(files.keys()) != {"file"}:
            return Response(
                {
                    "file": ["Upload the video using the 'file' form field."],
                    "detail": "Upload the video using the 'file' form field.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_files = files.getlist("file")
        if len(uploaded_files) != 1:
            return Response(
                {
                    "file": ["Upload exactly one video file per request."],
                    "detail": "Upload exactly one video file per request.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            stored = process_and_store_uploaded_video(uploaded_files[0])
        except MediaTooLargeError as exc:
            return Response(
                {"code": getattr(exc, "error_code", "VIDEO_TOO_LARGE"), "file": [str(exc)], "detail": str(exc)},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )
        except MediaValidationError as exc:
            return Response(
                {"code": getattr(exc, "error_code", "MEDIA_VALIDATION_ERROR"), "file": [str(exc)], "detail": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except MediaStorageError:
            return Response(
                {"code": "MEDIA_STORAGE_ERROR", "detail": "Could not store uploaded video."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response(stored, status=status.HTTP_201_CREATED)


@method_decorator(csrf_protect, name="dispatch")
class ManageMediaLibraryView(StaffManagementAPIView):
    """List reusable uploaded + built-in media assets with live usages, and safely delete uploads."""

    http_method_names = ["get", "delete", "head", "options"]

    def get(self, request):
        media_type = (request.query_params.get("type") or "").strip().lower()
        items = list_media_library_assets()
        if media_type in {"video", "image"}:
            items = [item for item in items if item.get("media_type") == media_type]
        return Response(
            {
                "assets": items,
                "limits": {
                    "image_max_bytes": get_max_upload_bytes(),
                    "video_max_bytes": get_max_video_upload_bytes(),
                    "allowed_video_formats": ["mp4", "webm"],
                    "allowed_image_formats": ["jpg", "jpeg", "png", "webp"],
                },
            }
        )

    def delete(self, request):
        storage_path = str(request.data.get("storage_path") or request.query_params.get("storage_path") or "").strip()
        force_raw = request.data.get("force", request.query_params.get("force", False))
        force = str(force_raw).lower() in {"1", "true", "yes"}
        try:
            result = delete_uploaded_media_asset(storage_path, force=force)
        except MediaInUseError as exc:
            return Response(
                {
                    "detail": "این فایل در حال حاضر در محتوای وب‌سایت استفاده می‌شود. برای حذف آن تأیید صریح لازم است.",
                    "in_use": True,
                    "usages": exc.usages,
                },
                status=status.HTTP_409_CONFLICT,
            )
        except FileNotFoundError:
            return Response({"detail": "Media asset not found."}, status=status.HTTP_404_NOT_FOUND)
        except MediaValidationError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result, status=status.HTTP_200_OK)
