from django.urls import path

from .views import (
    PublicEventsAPIView,
    PublicGalleryAPIView,
    PublicMenuAPIView,
    PublicSiteAPIView,
)

urlpatterns = [
    path("menu/", PublicMenuAPIView.as_view(), name="public-menu"),
    path("events/", PublicEventsAPIView.as_view(), name="public-events"),
    path("gallery/", PublicGalleryAPIView.as_view(), name="public-gallery"),
    path("site/", PublicSiteAPIView.as_view(), name="public-site"),
]
