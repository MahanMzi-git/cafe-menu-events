# Sinadia POS — Fail-Closed Idempotency Contract (`SYS-P3-03`)

Sinadia protects financial write endpoints against accidental double-submission (network retries, double-clicks, mobile hiccups) using a **fail-closed SHA-256 payload-hash idempotency contract**.

## Covered Endpoints
1. `POST /api/v1/manage/sales/purchases/` (`Purchase.idempotency_key`, unique across purchases)
2. `POST /api/v1/manage/sales/purchases/<id>/payments/` (`PurchasePayment.idempotency_key`, unique per `(purchase, idempotency_key)`)

## Key Supply
Clients may supply the key via either:
- HTTP header `Idempotency-Key` (preferred), or
- Request body field `idempotency_key` (max 128 chars).

## Canonical Payload Fingerprint
Before persisting, the server computes a deterministic SHA-256 hash of the canonical request fields (`compute_purchase_payload_hash` / `compute_payment_payload_hash` in `backend/apps/sales/services.py`):
- **Purchase:** `customer_id`, `customer_name`, `customer_phone`, `note`, `purchase_discount_percent`, `campaign_id`, `settlement_mode`, `allow_unavailable_override`, `items`, `payments`.
- **Payment:** `method`, `amount_toman`, `note`.

## Replay & Conflict Semantics (Fail-Closed)
1. **First request with key `K`:** Persists record + `idempotency_payload_hash` inside `transaction.atomic()`, returning `201 Created` with `{"purchase": ..., "idempotent_replay": false}`.
2. **Duplicate request with key `K` and IDENTICAL payload hash:** Returns `200 OK` with the original persisted resource and `{"purchase": ..., "idempotent_replay": true}`. No duplicate purchase or payment row is created.
3. **Reuse of key `K` with DIFFERENT payload hash:** Fails closed with `409 Conflict` (`"کلید یکتای ارسال قبلاً برای درخواست متفاوتی استفاده شده است."`). No mutation occurs.
4. **Concurrent race on key `K`:** Enforced by PostgreSQL `UniqueConstraint` (`sales_payment_idempotency_uniq` and `Purchase.idempotency_key` unique index); `IntegrityError` is caught and resolved identically (200 replay if hash matches, 409 if hash differs).

## Frontend Draft Key Lifecycle
`SalesRegister.jsx` generates a fresh `draftKey` (`makeIdemKey('buy')`) per checkout draft and rotates it only after a purchase succeeds, ensuring safe retry of an interrupted submission without double-charging.
