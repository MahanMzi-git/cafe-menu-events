import re

from rest_framework import serializers

from .calendar import normalize_digits
from .models import (
    EditorialBlock,
    EventCategory,
    GalleryCollection,
    MenuCategory,
    MenuItem,
    PublicSiteSettings,
)


def public_identifier(obj) -> str:
    return obj.legacy_id or str(obj.pk)


_PHONE_DECORATION_RE = re.compile(r"[\s().-]+")
_INSTAGRAM_HANDLE_RE = re.compile(r"^[A-Za-z0-9._]{1,30}$")


def format_phone_href(phone: str) -> str:
    raw = normalize_digits(phone or "").strip()
    compact = _PHONE_DECORATION_RE.sub("", raw)
    if not compact:
        return ""
    has_leading_plus = compact.startswith("+")
    digits = compact[1:] if has_leading_plus else compact
    if not digits.isdigit() or len(digits) < 7 or len(digits) > 15:
        return ""
    if has_leading_plus:
        return f"tel:+{digits}"
    if digits.startswith("0") and len(digits) in {10, 11}:
        return f"tel:+98{digits[1:]}"
    return f"tel:{digits}"


def format_instagram_url(handle: str) -> str:
    cleaned = (handle or "").strip()
    if cleaned.startswith("@"):
        cleaned = cleaned[1:]
    if not _INSTAGRAM_HANDLE_RE.fullmatch(cleaned):
        return ""
    return f"https://www.instagram.com/{cleaned}/"


class PublicMenuCategorySerializer(serializers.ModelSerializer):
    id = serializers.SerializerMethodField()

    class Meta:
        model = MenuCategory
        fields = ("id", "name", "position")

    def get_id(self, obj: MenuCategory) -> str:
        return public_identifier(obj)


class PublicMenuItemSerializer(serializers.ModelSerializer):
    id = serializers.SerializerMethodField()
    category = serializers.SerializerMethodField()

    class Meta:
        model = MenuItem
        fields = (
            "id",
            "name",
            "category",
            "description",
            "price_toman",
            "image",
            "is_available",
            "position",
        )

    def get_id(self, obj: MenuItem) -> str:
        return public_identifier(obj)

    def get_category(self, obj: MenuItem) -> str:
        return public_identifier(obj.category)


class PublicEventCategorySerializer(serializers.ModelSerializer):
    id = serializers.SerializerMethodField()

    class Meta:
        model = EventCategory
        fields = ("id", "name", "position")

    def get_id(self, obj: EventCategory) -> str:
        return public_identifier(obj)


class PublicGalleryCollectionSerializer(serializers.ModelSerializer):
    id = serializers.SerializerMethodField()
    category = serializers.CharField(source="category_key")
    width = serializers.IntegerField(source="image_width", allow_null=True)
    height = serializers.IntegerField(source="image_height", allow_null=True)
    position = serializers.CharField(source="focal_position")
    sort_order = serializers.IntegerField(source="position")

    class Meta:
        model = GalleryCollection
        fields = (
            "id",
            "category",
            "audience",
            "name",
            "title",
            "description",
            "image",
            "alt",
            "width",
            "height",
            "position",
            "sort_order",
        )

    def get_id(self, obj: GalleryCollection) -> str:
        return public_identifier(obj)


class PublicSiteSettingsSerializer(serializers.ModelSerializer):
    phone_href = serializers.SerializerMethodField()
    instagram_url = serializers.SerializerMethodField()

    class Meta:
        model = PublicSiteSettings
        fields = (
            "name",
            "phone",
            "phone_href",
            "address",
            "hours",
            "instagram",
            "instagram_url",
        )

    def get_phone_href(self, obj: PublicSiteSettings) -> str:
        return format_phone_href(obj.phone)

    def get_instagram_url(self, obj: PublicSiteSettings) -> str:
        return format_instagram_url(obj.instagram)


class PublicEditorialBlockSerializer(serializers.ModelSerializer):
    class Meta:
        model = EditorialBlock
        fields = ("title", "text")
