from django.urls import path

from .views import (
    CustomerDetailView,
    CustomerListCreateView,
    CustomerMetricsView,
    DiscountCampaignDetailView,
    DiscountCampaignListCreateView,
    DiscountCampaignPreviewView,
    LoyaltySettingsView,
    PurchaseCorrectView,
    PurchaseDetailView,
    PurchaseListCreateView,
    PurchasePaymentCreateView,
    PurchaseRefundView,
    PurchaseVoidView,
)

urlpatterns = [
    path("customers/", CustomerListCreateView.as_view(), name="sales-customers"),
    path("customers/metrics/", CustomerMetricsView.as_view(), name="sales-customer-metrics"),
    path("customers/<int:pk>/", CustomerDetailView.as_view(), name="sales-customer-detail"),
    path("purchases/", PurchaseListCreateView.as_view(), name="sales-purchases"),
    path("purchases/<int:pk>/", PurchaseDetailView.as_view(), name="sales-purchase-detail"),
    path("purchases/<int:pk>/payments/", PurchasePaymentCreateView.as_view(), name="sales-purchase-payments"),
    path("purchases/<int:pk>/correct/", PurchaseCorrectView.as_view(), name="sales-purchase-correct"),
    path("purchases/<int:pk>/refund/", PurchaseRefundView.as_view(), name="sales-purchase-refund"),
    path("purchases/<int:pk>/void/", PurchaseVoidView.as_view(), name="sales-purchase-void"),
    path("loyalty/settings/", LoyaltySettingsView.as_view(), name="sales-loyalty-settings"),
    path("campaigns/", DiscountCampaignListCreateView.as_view(), name="sales-campaigns"),
    path("campaigns/preview/", DiscountCampaignPreviewView.as_view(), name="sales-campaign-preview"),
    path("campaigns/<int:pk>/", DiscountCampaignDetailView.as_view(), name="sales-campaign-detail"),
]
