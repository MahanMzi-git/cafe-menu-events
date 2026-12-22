from django.contrib.auth import get_user_model
from rest_framework import serializers

from .permissions import is_expense_manager, is_reports_viewer, is_sales_manager

User = get_user_model()


class StaffLoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150, trim_whitespace=True)
    password = serializers.CharField(write_only=True, trim_whitespace=False)


class StaffUserSerializer(serializers.ModelSerializer):
    is_manager = serializers.SerializerMethodField()
    is_expense_manager = serializers.SerializerMethodField()
    can_view_reports = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "first_name",
            "last_name",
            "email",
            "is_staff",
            "is_superuser",
            "is_manager",
            "is_expense_manager",
            "can_view_reports",
        )
        read_only_fields = fields

    def get_is_manager(self, obj) -> bool:
        return is_sales_manager(obj)

    def get_is_expense_manager(self, obj) -> bool:
        return is_expense_manager(obj)

    def get_can_view_reports(self, obj) -> bool:
        return is_reports_viewer(obj)
