"""Unmanaged permission carrier for Sinadia management financial reports (PR10)."""

from django.db import models


class ReportAccess(models.Model):
    """Holds fine-grained Django permissions for management reports without creating a table."""

    class Meta:
        managed = False
        default_permissions = ()
        permissions = [
            (
                "view_management_reports",
                "Can view Sinadia management financial reports and export Persian PDFs",
            ),
        ]
