from django.urls import path

from .views import AuthCSRFView, StaffLoginView, StaffLogoutView, StaffMeView

urlpatterns = [
    path("csrf/", AuthCSRFView.as_view(), name="auth-csrf"),
    path("login/", StaffLoginView.as_view(), name="auth-login"),
    path("logout/", StaffLogoutView.as_view(), name="auth-logout"),
    path("me/", StaffMeView.as_view(), name="auth-me"),
]
