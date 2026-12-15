"""Safe quarantine-first abandoned media cleanup management command (PR06 / D10)."""

from __future__ import annotations

import json

from django.core.management.base import BaseCommand, CommandError

from apps.catalog.media_cleanup import (
    DEFAULT_MAX_FILES,
    MIN_QUARANTINE_HOURS,
    MIN_UNUSED_HOURS,
    MediaCleanupError,
    run_purge_quarantine,
    run_quarantine_cleanup,
)


class Command(BaseCommand):
    help = (
        "Inspect, quarantine, or separately purge abandoned uploaded media files. "
        "Defaults to read-only dry-run; mutations require explicit --apply."
    )

    def add_arguments(self, parser):
        mode = parser.add_mutually_exclusive_group()
        mode.add_argument(
            "--quarantine",
            action="store_true",
            help=(
                "Stage 1: evaluate or move abandoned uploads (>=72h unused) to an external "
                "quarantine directory outside MEDIA_ROOT (dry-run unless --apply is also passed)."
            ),
        )
        mode.add_argument(
            "--purge-quarantine",
            action="store_true",
            help=(
                "Stage 2 (separate explicit operation): evaluate or permanently delete "
                "quarantined files aged >=72h after repeating the full 5-location DB reference "
                "check (dry-run unless --apply is also passed)."
            ),
        )
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Perform filesystem moves (--quarantine) or permanent unlinks (--purge-quarantine).",
        )
        parser.add_argument(
            "--quarantine-dir",
            default=None,
            help=(
                "Absolute path to quarantine storage strictly outside MEDIA_ROOT "
                "(falls back only to DJANGO_MEDIA_QUARANTINE_ROOT; never MEDIA_ROOT/.quarantine)."
            ),
        )
        parser.add_argument(
            "--min-age-hours",
            type=int,
            default=MIN_UNUSED_HOURS,
            help=f"Minimum unused file age in hours before quarantine (minimum and default: {MIN_UNUSED_HOURS}).",
        )
        parser.add_argument(
            "--quarantine-age-hours",
            type=int,
            default=MIN_QUARANTINE_HOURS,
            help=(
                "Minimum retention time in hours inside quarantine before permanent deletion "
                f"(minimum and default: {MIN_QUARANTINE_HOURS})."
            ),
        )
        parser.add_argument(
            "--max-files",
            type=int,
            default=DEFAULT_MAX_FILES,
            help=f"Circuit breaker maximum file count per run (default: {DEFAULT_MAX_FILES}).",
        )
        parser.add_argument(
            "--allow-large-batch",
            action="store_true",
            help="Explicitly override the --max-files circuit breaker after reviewing dry-run output.",
        )
        parser.add_argument(
            "--json",
            action="store_true",
            dest="as_json",
            help="Emit machine-readable JSON audit output.",
        )

    def handle(self, *args, **options):
        purge_mode = bool(options["purge_quarantine"])
        quarantine_mode = bool(options["quarantine"])
        apply_flag = bool(options["apply"])

        if apply_flag and not (quarantine_mode or purge_mode):
            raise CommandError(
                "--apply requires an explicit stage: pass --quarantine --apply or --purge-quarantine --apply."
            )

        try:
            if purge_mode:
                report = run_purge_quarantine(
                    apply=apply_flag,
                    quarantine_dir=options["quarantine_dir"],
                    quarantine_age_hours=options["quarantine_age_hours"],
                    max_files=options["max_files"],
                    allow_large_batch=bool(options["allow_large_batch"]),
                )
            else:
                report = run_quarantine_cleanup(
                    apply=apply_flag,
                    require_quarantine=quarantine_mode,
                    quarantine_dir=options["quarantine_dir"],
                    min_age_hours=options["min_age_hours"],
                    max_files=options["max_files"],
                    allow_large_batch=bool(options["allow_large_batch"]),
                )
        except MediaCleanupError as exc:
            raise CommandError(str(exc)) from exc

        if options["as_json"]:
            self.stdout.write(json.dumps(report.to_dict(), indent=2, sort_keys=True))
            return

        mode_label = "APPLY" if report.apply else "DRY-RUN"
        self.stdout.write(
            f"[cleanup_abandoned_media:{report.action}:{mode_label}] "
            f"scanned={report.scanned_files} referenced={report.referenced_files} "
            f"grace_protected={report.grace_protected_files} eligible={report.eligible_count} "
            f"moved={report.moved_count} deleted={report.deleted_count}"
        )
        if report.quarantine_root:
            self.stdout.write(f"quarantine_root={report.quarantine_root}")
        if report.manifest_path:
            self.stdout.write(f"manifest={report.manifest_path}")
        for skipped in report.skipped_referenced:
            self.stderr.write(f"SKIPPED_REFERENCED: {skipped}")
        for warning in report.warnings:
            self.stderr.write(f"WARNING: {warning}")
