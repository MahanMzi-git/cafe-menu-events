from django.contrib.auth import authenticate, login, logout
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import status
from rest_framework.authentication import SessionAuthentication
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import IsStaffUser
from .serializers import StaffLoginSerializer, StaffUserSerializer
from .throttling import LoginAccountRateThrottle, LoginIPRateThrottle


def _no_store(response: Response) -> Response:
    response["Cache-Control"] = "no-store"
    return response


@method_decorator(ensure_csrf_cookie, name="dispatch")
@method_decorator(never_cache, name="dispatch")
class AuthCSRFView(APIView):
    """Issue a CSRF cookie and token for same-origin session requests."""

    permission_classes = [AllowAny]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        return _no_store(Response({"csrfToken": get_token(request)}))


@method_decorator(csrf_protect, name="dispatch")
@method_decorator(never_cache, name="dispatch")
class StaffLoginView(APIView):
    """Authenticate an active staff user into a Django session."""

    authentication_classes = [SessionAuthentication]
    permission_classes = [AllowAny]
    throttle_classes = [LoginIPRateThrottle, LoginAccountRateThrottle]
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = StaffLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = authenticate(
            request=request,
            username=serializer.validated_data["username"],
            password=serializer.validated_data["password"],
        )
        if user is None or not user.is_active or not user.is_staff:
            return _no_store(
                Response(
                    {"detail": "Invalid credentials."},
                    status=status.HTTP_401_UNAUTHORIZED,
                )
            )

        login(request, user)
        return _no_store(
            Response(
                {
                    "user": StaffUserSerializer(user).data,
                    "csrfToken": get_token(request),
                }
            )
        )


@method_decorator(never_cache, name="dispatch")
class StaffLogoutView(APIView):
    """Flush the current authenticated session."""

    permission_classes = [IsAuthenticated]
    http_method_names = ["post", "options"]

    def post(self, request):
        logout(request)
        return _no_store(Response({"detail": "Logged out."}))


@method_decorator(never_cache, name="dispatch")
class StaffMeView(APIView):
    """Return the currently authenticated staff profile."""

    permission_classes = [IsStaffUser]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        return _no_store(Response({"user": StaffUserSerializer(request.user).data}))
