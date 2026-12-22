import getpass
import os

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction


class Command(BaseCommand):
    help = "Provision or update a staff/superuser account via trusted CLI only."

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True, help="Unique username for the staff account.")
        parser.add_argument("--email", default="", help="Optional email address.")
        parser.add_argument("--first-name", default="", help="Optional first name.")
        parser.add_argument("--last-name", default="", help="Optional last name.")
        parser.add_argument(
            "--superuser",
            action="store_true",
            help="Grant Django superuser privileges in addition to is_staff.",
        )
        parser.add_argument(
            "--sales-manager",
            action="store_true",
            help="Grant non-superuser sales manager role (sales_manager group + sales.manage_sales_financials permission).",
        )
        parser.add_argument(
            "--password-env",
            default="",
            help="Environment variable name holding the password (avoids shell history exposure).",
        )
        parser.add_argument(
            "--update",
            action="store_true",
            help="Allow updating an existing user's staff status, profile, or password.",
        )

    def _read_password(self, password_env: str, *, required: bool) -> str | None:
        if password_env:
            value = os.environ.get(password_env)
            if not value:
                raise CommandError(f"Environment variable {password_env!r} is empty or unset.")
            return value
        if not required:
            return None
        password = getpass.getpass("Password: ")
        confirm = getpass.getpass("Password (again): ")
        if password != confirm:
            raise CommandError("Passwords do not match.")
        if not password:
            raise CommandError("Password cannot be empty.")
        return password

    @transaction.atomic
    def handle(self, *args, **options):
        User = get_user_model()
        username = options["username"].strip()
        if not username:
            raise CommandError("Username cannot be empty.")

        existing = User.objects.filter(username=username).first()
        if existing is not None and not options["update"]:
            raise CommandError(
                f"User {username!r} already exists. Pass --update to modify an existing account."
            )

        password = self._read_password(
            options["password_env"],
            required=existing is None,
        )

        user = existing or User(username=username)
        if options["email"] or existing is None:
            user.email = options["email"].strip()
        if options["first_name"] or existing is None:
            user.first_name = options["first_name"].strip()
        if options["last_name"] or existing is None:
            user.last_name = options["last_name"].strip()
        user.is_active = True
        user.is_staff = True
        if options["superuser"]:
            user.is_superuser = True

        if password is not None:
            try:
                validate_password(password, user=user)
            except ValidationError as exc:
                raise CommandError("; ".join(exc.messages)) from exc
            user.set_password(password)

        user.full_clean()
        user.save()

        if options["sales_manager"]:
            mgr_group, _ = Group.objects.get_or_create(name="sales_manager")
            for app_label, codename in (
                ("sales", "manage_sales_financials"),
                ("expenses", "manage_expenses"),
            ):
                perm = Permission.objects.filter(
                    content_type__app_label=app_label,
                    codename=codename,
                ).first()
                if perm is not None:
                    mgr_group.permissions.add(perm)
                    user.user_permissions.add(perm)
            user.groups.add(mgr_group)

        action = "Updated" if existing is not None else "Provisioned"
        if user.is_superuser:
            role = "superuser"
        elif options["sales_manager"]:
            role = "sales_manager"
        else:
            role = "staff"
        self.stdout.write(self.style.SUCCESS(f"{action} {role} account: {user.username}"))
