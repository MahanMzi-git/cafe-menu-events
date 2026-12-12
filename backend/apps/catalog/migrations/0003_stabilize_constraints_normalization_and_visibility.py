# Generated for PR02 stabilization on 2026-12-12.

from django.db import migrations, models
from django.db.models import Q

from apps.catalog.normalization import normalize_category_name


def populate_and_stabilize_existing_rows(apps, schema_editor):
    for model_name in ("MenuCategory", "EventCategory"):
        model = apps.get_model("catalog", model_name)
        seen = {}
        for category in model.objects.order_by("pk"):
            normalized = normalize_category_name(category.name)
            if not normalized:
                raise RuntimeError(f"{model_name} id={category.pk} produced an empty normalized name.")
            if normalized in seen:
                raise RuntimeError(
                    f"{model_name} ids {seen[normalized]} and {category.pk} collide after Persian/Arabic normalization."
                )
            seen[normalized] = category.pk
            category.normalized_name = normalized
            category.save(update_fields=("normalized_name",))

    EventSeries = apps.get_model("catalog", "EventSeries")
    EventSchedule = apps.get_model("catalog", "EventSchedule")
    EventSchedule.objects.filter(
        start_on__isnull=True,
        date_confirmation_required=True,
        recurrence="once",
    ).update(recurrence="unconfirmed")

    unconfirmed_series_ids = EventSchedule.objects.filter(
        is_retired=False,
    ).filter(
        Q(start_on__isnull=True) | Q(date_confirmation_required=True) | Q(recurrence="unconfirmed")
    ).values_list("series_id", flat=True)
    EventSeries.objects.filter(pk__in=unconfirmed_series_ids, status="published").update(status="hidden")


def reverse_stabilize_rows(apps, schema_editor):
    EventSeries = apps.get_model("catalog", "EventSeries")
    EventSchedule = apps.get_model("catalog", "EventSchedule")
    EventSchedule.objects.filter(recurrence="unconfirmed").update(recurrence="once")
    EventSeries.objects.filter(status="hidden").update(status="draft")


class Migration(migrations.Migration):

    dependencies = [
        ("catalog", "0002_strict_prices_and_event_clock_constraints"),
    ]

    operations = [
        migrations.AddField(
            model_name="menucategory",
            name="normalized_name",
            field=models.CharField(default="", editable=False, max_length=200),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name="eventcategory",
            name="normalized_name",
            field=models.CharField(default="", editable=False, max_length=200),
            preserve_default=False,
        ),
        migrations.RemoveConstraint(
            model_name="eventschedule",
            name="event_recurrence_requires_date",
        ),
        migrations.AlterField(
            model_name="eventseries",
            name="status",
            field=models.CharField(
                choices=[("draft", "Draft"), ("hidden", "Hidden"), ("published", "Published")],
                default="draft",
                max_length=12,
            ),
        ),
        migrations.AlterField(
            model_name="eventschedule",
            name="recurrence",
            field=models.CharField(
                choices=[("once", "Once"), ("weekly", "Weekly"), ("unconfirmed", "Unconfirmed (legacy)")],
                default="once",
                max_length=16,
            ),
        ),
        migrations.RunPython(populate_and_stabilize_existing_rows, reverse_stabilize_rows),
        migrations.AlterField(
            model_name="menucategory",
            name="normalized_name",
            field=models.CharField(editable=False, max_length=200, unique=True),
        ),
        migrations.AlterField(
            model_name="eventcategory",
            name="normalized_name",
            field=models.CharField(editable=False, max_length=200, unique=True),
        ),
        migrations.RemoveConstraint(
            model_name="menuitem",
            name="menu_item_position_uniq",
        ),
        migrations.AddConstraint(
            model_name="menuitem",
            constraint=models.UniqueConstraint(
                deferrable=models.Deferrable.DEFERRED,
                fields=("position",),
                name="menu_item_position_uniq",
            ),
        ),
        migrations.AddConstraint(
            model_name="eventschedule",
            constraint=models.CheckConstraint(
                condition=Q(
                    Q(
                        ("date_confirmation_required", False),
                        ("recurrence", "weekly"),
                        ("start_on__isnull", False),
                        ("weekday__gte", 0),
                        ("weekday__isnull", False),
                        ("weekday__lte", 6),
                    ),
                    Q(
                        ("date_confirmation_required", False),
                        ("recurrence", "once"),
                        ("recurrence_end_on__isnull", True),
                        ("start_on__isnull", False),
                        ("weekday__isnull", True),
                    ),
                    Q(
                        ("date_confirmation_required", True),
                        ("recurrence", "unconfirmed"),
                        ("recurrence_end_on__isnull", True),
                        ("start_on__isnull", True),
                        ("weekday__isnull", True),
                    ),
                    _connector="OR",
                ),
                name="event_recurrence_requires_date",
            ),
        ),
    ]
