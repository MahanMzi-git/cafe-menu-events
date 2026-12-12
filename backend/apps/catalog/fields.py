import re

from django.core.exceptions import ValidationError
from django.db import models


class TomanAmountField(models.PositiveBigIntegerField):
    """An integer amount that cannot silently round/truncate a price on save."""

    def to_python(self, value):
        if value is None:
            return None
        if type(value) is int:
            return value
        if isinstance(value, str) and re.fullmatch(r"[0-9]+", value):
            return int(value)
        raise ValidationError("Enter an exact whole Toman amount without formatting or rounding.")

    def get_prep_value(self, value):
        # Model.save(), QuerySet.update(), and bulk_create() bypass full_clean().
        # Validate here as well so a float/Decimal never becomes a truncated int.
        return super().get_prep_value(self.to_python(value))
