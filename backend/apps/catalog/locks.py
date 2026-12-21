"""Shared PostgreSQL transaction-scoped catalog consistency locking (F-15).

Global Lock Order (MUST be obeyed everywhere to prevent deadlocks):
1. acquire_catalog_consistency_lock()   [pg_advisory_xact_lock(CATALOG_CONSISTENCY_LOCK_KEY)]
2. Catalog scope advisory locks         [position:menu_category / position:menu_item]
3. Row-level locks                      [DiscountCampaign / MenuCategory / MenuItem select_for_update()]

Because pg_advisory_xact_lock is transaction-scoped, PostgreSQL releases it
automatically when the enclosing transaction.atomic() commits or rolls back.
"""

from __future__ import annotations

import hashlib

from django.db import connection

CATALOG_CONSISTENCY_LOCK_KEY = int.from_bytes(
    hashlib.sha256(b"sinadia:catalog:consistency:v1").digest()[:8],
    "big",
    signed=True,
)


def acquire_catalog_consistency_lock() -> None:
    """Acquire the shared transaction-scoped PostgreSQL advisory lock for catalog consistency."""
    if connection.vendor != "postgresql":
        return
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [CATALOG_CONSISTENCY_LOCK_KEY])
