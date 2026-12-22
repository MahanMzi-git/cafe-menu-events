from django.conf import settings
from django.conf.urls.static import static
from django.urls import include, path


urlpatterns = [
    path("api/v1/health/", include("apps.health.urls")),
    path("api/v1/auth/", include("apps.accounts.urls")),
    path("api/v1/public/", include("apps.catalog.urls")),
    path("api/v1/manage/", include("apps.catalog.manage_urls")),
    path("api/v1/manage/sales/", include("apps.sales.urls")),
    path("api/v1/manage/expenses/", include("apps.expenses.urls")),
    path("api/v1/manage/reports/", include("apps.reports.urls")),
    path("api/v1/manage/access/", include("apps.accounts.manage_urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
