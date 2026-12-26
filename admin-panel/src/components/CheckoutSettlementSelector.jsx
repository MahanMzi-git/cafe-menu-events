import Icon from './Icon.jsx';
import SelectMenu from './SelectMenu.jsx';
import { formatPriceEN, formatTomanEN } from '../services/content.js';

export const SETTLEMENT_MODES = [
  { value: 'pos_terminal', label: 'کارت‌خوان', badge: 'تسویه کامل با کارت‌خوان' },
  { value: 'cash', label: 'نقدی', badge: 'تسویه کامل نقدی' },
  { value: 'card_to_card', label: 'کارت‌به‌کارت', badge: 'تسویه کامل کارت‌به‌کارت' },
  { value: 'custom', label: 'جزئی / ترکیبی', badge: 'پرداخت جزئی یا ترکیبی' },
  { value: 'unpaid', label: 'ثبت بدون پرداخت', badge: 'فاکتور پرداخت‌نشده (بدهکار)' },
];

export function getSettlementSummaryText(settlementMode, { hasCampaign, finalPayable, enteredPaymentTotal }) {
  if (settlementMode === 'unpaid') {
    return 'روش تسویه انتخابی: ثبت بدون پرداخت (فاکتور با وضعیت پرداخت‌نشده ثبت می‌شود).';
  }
  if (settlementMode === 'custom') {
    if (enteredPaymentTotal > 0) {
      return hasCampaign
        ? `پرداخت جزئی/ترکیبی واردشده: ${formatTomanEN(enteredPaymentTotal)} تومان (مبلغ نهایی با کمپین توسط سرور محاسبه می‌شود).`
        : `پرداخت جزئی/ترکیبی واردشده: ${formatTomanEN(enteredPaymentTotal)} تومان · مانده تقریبی: ${formatTomanEN(Math.max(0, finalPayable - enteredPaymentTotal))} تومان`;
    }
    return 'حالت پرداخت جزئی / ترکیبی فعال است؛ لطفاً حداقل یک مبلغ پرداختی وارد کنید.';
  }
  const found = SETTLEMENT_MODES.find((m) => m.value === settlementMode);
  const label = found ? found.badge : 'تسویه کامل';
  return hasCampaign
    ? `روش تسویه انتخابی: ${label} — مبلغ نهایی پس از اعمال کمپین توسط سرور تسویه می‌شود.`
    : `روش تسویه انتخابی: ${label} (${formatTomanEN(finalPayable)} تومان).`;
}

export default function CheckoutSettlementSelector({
  settlementMode,
  onSelectMode,
  paymentRows,
  onChangePaymentRows,
  onAddPaymentRow,
  paymentOptions,
  pricingFinalPayable,
  hasCampaign,
}) {
  const isCustomMode = settlementMode === 'custom';
  const isUnpaidMode = settlementMode === 'unpaid';

  function handleSelectMode(nextMode) {
    onSelectMode(nextMode);
    if (nextMode === 'pos_terminal' || nextMode === 'cash' || nextMode === 'card_to_card') {
      onChangePaymentRows([{ id: 'p1', method: nextMode, amount: '' }]);
    }
  }

  return (
    <div className="sales-payment-box" data-testid="sales-payment-section">
      <div className="sales-customer-top" style={{ marginBottom: '0.55rem' }}>
        <strong>نحوه پرداخت و تسویه</strong>
        <button
          type="button"
          className="secondary-button"
          onClick={() => {
            if (!isCustomMode) onSelectMode('custom');
            onAddPaymentRow();
          }}
          data-testid="sales-add-payment-row"
          style={{ minHeight: '44px', padding: '0 0.85rem', fontSize: '0.84rem' }}
        >
          + پرداخت ترکیبی
        </button>
      </div>

      <div
        role="radiogroup"
        aria-label="انتخاب روش تسویه فاکتور"
        data-testid="sales-settlement-mode-group"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(112px, 1fr))',
          gap: '0.45rem',
          marginBottom: '0.65rem',
        }}
      >
        {SETTLEMENT_MODES.map((opt) => {
          const active = settlementMode === opt.value;
          const isUnpaidOpt = opt.value === 'unpaid';
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`sales-settlement-mode-${opt.value}`}
              onClick={() => handleSelectMode(opt.value)}
              className={active ? 'primary-button' : 'secondary-button'}
              style={{
                minHeight: '44px',
                padding: '0.35rem 0.55rem',
                fontSize: '0.82rem',
                justifyContent: 'center',
                borderColor: active && isUnpaidOpt ? '#8b3023' : undefined,
                background: active && isUnpaidOpt ? '#8b3023' : undefined,
                color: active && isUnpaidOpt ? '#fff' : undefined,
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {isUnpaidMode && (
        <p
          className="form-note"
          role="status"
          data-testid="sales-unpaid-notice"
          style={{
            margin: '0 0 0.5rem',
            padding: '0.55rem 0.75rem',
            borderRadius: '10px',
            background: 'rgba(139, 48, 35, 0.08)',
            border: '1px solid rgba(139, 48, 35, 0.25)',
            color: '#6e2318',
            fontSize: '0.84rem',
          }}
        >
          فاکتور به‌صورت صریح بدون ثبت پرداخت (پرداخت‌نشده) ثبت می‌شود و بعداً قابل تسویه است.
        </p>
      )}

      {!isUnpaidMode && (
        <>
          {paymentRows.map((row, idx) => (
            <div key={row.id} className="sales-payment-row">
              <SelectMenu
                ariaLabel={`روش پرداخت ${idx + 1}`}
                value={isCustomMode ? row.method : settlementMode}
                onChange={(val) => {
                  if (!isCustomMode) {
                    onSelectMode(val);
                  }
                  onChangePaymentRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, method: val } : r)));
                }}
                options={paymentOptions}
              />
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                aria-label={`مبلغ پرداخت ${idx + 1} (تومان)`}
                placeholder={
                  isCustomMode
                    ? 'مبلغ پرداختی به تومان (الزامی)'
                    : hasCampaign
                      ? 'تسویه کامل صریح (محاسبه با سرور)'
                      : `تسویه کامل صریح (${formatTomanEN(pricingFinalPayable)} تومان)`
                }
                value={row.amount}
                onChange={(e) => {
                  const formatted = formatPriceEN(e.target.value);
                  if (!isCustomMode && formatted.trim() !== '') {
                    onSelectMode('custom');
                  }
                  onChangePaymentRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, amount: formatted } : r)));
                }}
                data-testid={`sales-payment-amount-${idx}`}
              />
              {paymentRows.length > 1 && (
                <button
                  type="button"
                  className="icon-button danger-text"
                  aria-label="حذف ردیف پرداخت"
                  onClick={() =>
                    onChangePaymentRows((prev) => {
                      const next = prev.filter((r) => r.id !== row.id);
                      return next.length ? next : [{ id: 'p1', method: 'pos_terminal', amount: '' }];
                    })
                  }
                >
                  <Icon name="trash" size={16} />
                </button>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
