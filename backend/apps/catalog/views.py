from datetime import date, datetime, time, timedelta
import logging

from django.core.exceptions import ValidationError
from django.db.models import Prefetch
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .calendar import (
    BUSINESS_TIME_ZONE,
    format_jalali_date,
    format_jalali_display_label,
    format_persian_time,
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
from .recurrence import MAX_QUERY_DAYS, enumerate_occurrences
from .serializers import (
    PublicEditorialBlockSerializer,
    PublicEventCategorySerializer,
    PublicGalleryCollectionSerializer,
    PublicMenuCategorySerializer,
    PublicMenuItemSerializer,
    PublicSiteSettingsSerializer,
    public_identifier,
)

DEFAULT_EVENT_HORIZON_DAYS = 90
logger = logging.getLogger(__name__)


class PublicReadOnlyAPIView(APIView):
    """Explicitly allow anonymous read-only requests without weakening global DRF defaults."""

    permission_classes = [AllowAny]
    http_method_names = ["get", "head", "options"]


class PublicMenuAPIView(PublicReadOnlyAPIView):
    def get(self, request):
        categories = list(MenuCategory.objects.order_by("position", "pk"))
        items = list(
            MenuItem.objects.filter(is_available=True)
            .select_related("category")
            .order_by("position", "pk")
        )
        favorites_by_group: dict[str, list[str]] = {
            group: [] for group in HomepageFavorite.Group.values
        }
        favorites = (
            HomepageFavorite.objects.filter(item__is_available=True)
            .select_related("item")
            .order_by("group", "position", "pk")
        )
        for favorite in favorites:
            favorites_by_group[favorite.group].append(public_identifier(favorite.item))

        return Response(
            {
                "currency": "toman",
                "categories": PublicMenuCategorySerializer(categories, many=True).data,
                "items": PublicMenuItemSerializer(items, many=True).data,
                "favorites": favorites_by_group,
            }
        )


def _parse_event_query_window(request) -> tuple[date, date, int]:
    raw_days = request.query_params.get("days")
    if raw_days is None or raw_days == "":
        days = DEFAULT_EVENT_HORIZON_DAYS
    else:
        try:
            days = int(raw_days)
        except (TypeError, ValueError) as exc:
            raise ValueError("days must be an integer between 1 and 366.") from exc
        if not 1 <= days <= MAX_QUERY_DAYS:
            raise ValueError(f"days must be between 1 and {MAX_QUERY_DAYS}.")

    raw_from = request.query_params.get("from")
    if raw_from is None or raw_from == "":
        starts_on = datetime.now(BUSINESS_TIME_ZONE).date()
    else:
        try:
            starts_on = date.fromisoformat(raw_from)
        except ValueError as exc:
            raise ValueError("from must be a valid ISO date (YYYY-MM-DD).") from exc

    ends_on = starts_on + timedelta(days=days - 1)
    return starts_on, ends_on, days


class PublicEventsAPIView(PublicReadOnlyAPIView):
    def get(self, request):
        try:
            starts_on, ends_on, days = _parse_event_query_window(request)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        category_filter = (request.query_params.get("category") or "").strip()
        categories = list(EventCategory.objects.order_by("position", "pk"))
        category_id_by_pk = {category.pk: public_identifier(category) for category in categories}

        public_series = list(
            EventSeries.objects.public().prefetch_related(
                Prefetch(
                    "schedules",
                    queryset=EventSchedule.objects.filter(is_retired=False).order_by("revision"),
                    to_attr="active_schedules",
                ),
                Prefetch(
                    "occurrence_exceptions",
                    queryset=EventOccurrenceException.objects.filter(
                        occurrence_on__gte=starts_on,
                        occurrence_on__lte=ends_on,
                    ),
                    to_attr="window_exceptions",
                ),
            )
        )
        occurrences_payload: list[tuple[date, time, str, dict]] = []
        for series in public_series:
            series_public_id = public_identifier(series)
            active_schedules = series.active_schedules
            exceptions_by_day = {exc.occurrence_on: exc for exc in series.window_exceptions}
            is_recurring_series = any(
                s.recurrence == EventSchedule.Recurrence.WEEKLY for s in active_schedules
            )
            try:
                occurrences = enumerate_occurrences(
                    series,
                    starts_on,
                    ends_on,
                    preloaded_schedules=active_schedules,
                    preloaded_exceptions=exceptions_by_day,
                )
            except ValidationError as exc:
                logger.error(
                    "Skipping public event series %s due to invalid schedule state: %s",
                    series_public_id,
                    exc,
                )
                continue
            for occurrence in occurrences:
                if occurrence.cancelled:
                    continue
                category_public_id = category_id_by_pk.get(occurrence.category_id, str(occurrence.category_id))
                if category_filter and category_public_id != category_filter:
                    continue
                event_public_id = (
                    f"{series_public_id}-{occurrence.occurrence_on.isoformat()}"
                    if is_recurring_series
                    else series_public_id
                )
                occurrences_payload.append(
                    (
                        occurrence.occurrence_on,
                        occurrence.start_time or time.max,
                        event_public_id,
                        {
                            "id": event_public_id,
                            "series_id": series_public_id,
                            "category": category_public_id,
                            "title": occurrence.title,
                            "description": occurrence.description,
                            "date_label": format_jalali_display_label(occurrence.occurrence_on),
                            "time": format_persian_time(occurrence.start_time),
                            "occurrence_on": occurrence.occurrence_on.isoformat(),
                            "jalali_date": format_jalali_date(occurrence.occurrence_on, persian_digits=False),
                            "start_time": occurrence.start_time.strftime("%H:%M") if occurrence.start_time else None,
                            "end_on": occurrence.end_on.isoformat() if occurrence.end_on else None,
                            "end_time": occurrence.end_time.strftime("%H:%M") if occurrence.end_time else None,
                            "image": occurrence.image,
                            "alt": occurrence.alt,
                        },
                    )
                )

        occurrences_payload.sort(key=lambda entry: (entry[0], entry[1], entry[2]))
        return Response(
            {
                "timezone": "Asia/Tehran",
                "window": {
                    "starts_on": starts_on.isoformat(),
                    "ends_on": ends_on.isoformat(),
                    "days": days,
                },
                "categories": PublicEventCategorySerializer(categories, many=True).data,
                "events": [item[3] for item in occurrences_payload],
            }
        )


class PublicGalleryAPIView(PublicReadOnlyAPIView):
    def get(self, request):
        collections = list(
            GalleryCollection.objects.filter(status=GalleryCollection.Status.PUBLISHED)
            .order_by("audience", "position", "pk")
        )
        return Response(
            {
                "collections": PublicGalleryCollectionSerializer(collections, many=True).data,
            }
        )


class PublicSiteAPIView(PublicReadOnlyAPIView):
    def get(self, request):
        settings_obj = PublicSiteSettings.objects.filter(singleton_key="site").first()
        blocks = list(EditorialBlock.objects.exclude(block_key__startswith="draft:").order_by("block_key"))
        return Response(
            {
                "settings": PublicSiteSettingsSerializer(settings_obj).data if settings_obj else None,
                "editorial_blocks": {
                    block.block_key: PublicEditorialBlockSerializer(block).data
                    for block in blocks
                },
            }
        )
