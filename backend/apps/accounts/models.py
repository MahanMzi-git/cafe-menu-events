from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.core.exceptions import ValidationError
from django.db import models


class User(AbstractUser):
    """Custom user model for Sinadia staff authentication (owner decision D04).

    Initial PR04 authorization relies on Django's native ``is_staff`` and
    ``is_superuser`` flags while keeping ``AUTH_USER_MODEL`` extensible for
    future granular roles without rewriting identity migrations.
    """

    class Meta(AbstractUser.Meta):
        swappable = "AUTH_USER_MODEL"


class ImmutableSecurityAuditLogQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise ValidationError("سوابق ممیزی امنیتی غیرقابل ویرایش هستند.")

    def delete(self):
        raise ValidationError("سوابق ممیزی امنیتی غیرقابل حذف هستند.")


class SecurityAuditLog(models.Model):
    """Immutable audit trail for RBAC role, permission, and user-access mutations (PR11)."""

    class Action(models.TextChoices):
        ROLE_CREATED = "role_created", "ایجاد نقش"
        ROLE_UPDATED = "role_updated", "ویرایش مجوزهای نقش"
        ROLE_DELETED = "role_deleted", "حذف نقش"
        USER_ROLES_UPDATED = "user_roles_updated", "تغییر نقش‌های کاربر"

    action = models.CharField(max_length=32, choices=Action.choices, db_index=True)
    target_type = models.CharField(max_length=32, db_index=True)
    target_id = models.CharField(max_length=64)
    target_label = models.CharField(max_length=160)
    reason = models.TextField()
    before_snapshot = models.JSONField(default=dict)
    after_snapshot = models.JSONField(default=dict)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="security_audit_actions",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    objects = ImmutableSecurityAuditLogQuerySet.as_manager()

    class Meta:
        ordering = ("-created_at", "-pk")
        permissions = [
            (
                "manage_rbac",
                "Can manage Sinadia staff roles, permissions, and security audit logs",
            ),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValidationError("سوابق ممیزی امنیتی پس از ثبت قابل ویرایش نیستند.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError("سوابق ممیزی امنیتی غیرقابل حذف هستند.")

    def __str__(self) -> str:
        return f"{self.action} -> {self.target_label} by {self.actor_id}"
