from django.urls import path

from .views import (
    ExpenseCategoryDetailView,
    ExpenseCategoryListCreateView,
    ExpenseDetailView,
    ExpenseListCreateView,
    ExpenseVoidView,
)

urlpatterns = [
    path("categories/", ExpenseCategoryListCreateView.as_view(), name="expense-categories"),
    path("categories/<int:pk>/", ExpenseCategoryDetailView.as_view(), name="expense-category-detail"),
    path("", ExpenseListCreateView.as_view(), name="expenses-list-create"),
    path("<int:pk>/", ExpenseDetailView.as_view(), name="expense-detail"),
    path("<int:pk>/void/", ExpenseVoidView.as_view(), name="expense-void"),
]
