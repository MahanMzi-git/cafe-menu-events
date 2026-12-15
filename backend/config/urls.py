from django.urls import include, path


urlpatterns = [
    path("api/v1/health/", include("apps.health.urls")),
    path("api/v1/auth/", include("apps.accounts.urls")),
    path("api/v1/public/", include("apps.catalog.urls")),
    path("api/v1/manage/", include("apps.catalog.manage_urls")),
]
