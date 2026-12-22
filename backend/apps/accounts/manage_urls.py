from django.urls import path

from .rbac_views import (
    RbacAuditLogListView,
    RbacPermissionCatalogView,
    RbacRoleDetailView,
    RbacRoleListCreateView,
    RbacUserListView,
    RbacUserRolesUpdateView,
)

urlpatterns = [
    path("permissions/", RbacPermissionCatalogView.as_view(), name="rbac-permissions"),
    path("roles/", RbacRoleListCreateView.as_view(), name="rbac-roles-list-create"),
    path("roles/<int:pk>/", RbacRoleDetailView.as_view(), name="rbac-roles-detail"),
    path("users/", RbacUserListView.as_view(), name="rbac-users-list"),
    path("users/<int:pk>/roles/", RbacUserRolesUpdateView.as_view(), name="rbac-user-roles-update"),
    path("audit-logs/", RbacAuditLogListView.as_view(), name="rbac-audit-logs"),
]
