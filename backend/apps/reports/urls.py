from django.urls import path

from .views import (
    FinancialReportFilterOptionsView,
    FinancialReportPDFView,
    FinancialReportView,
)

urlpatterns = [
    path("financial/", FinancialReportView.as_view(), name="reports-financial"),
    path("financial/pdf/", FinancialReportPDFView.as_view(), name="reports-financial-pdf"),
    path("filter-options/", FinancialReportFilterOptionsView.as_view(), name="reports-filter-options"),
]
