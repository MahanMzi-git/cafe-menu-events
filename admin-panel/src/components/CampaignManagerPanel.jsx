import { useMemo, useState } from 'react';
import Modal from './Modal.jsx';
import PersianDatePicker from './PersianDatePicker.jsx';
import SelectMenu from './SelectMenu.jsx';
import { formatTomanEN } from '../services/content.js';

const SCOPE_OPTIONS = [
  { value: 'purchase', label: 'کل خرید' },
  { value: 'product', label: 'محصولات منتخب' },
  { value: 'category', label: 'دسته‌بندی‌های منتخب' },
  { value: 'seasonal', label: 'فصلی' },
  { value: 'occasion', label: 'مناسبتی' },
  { value: 'bundle', label: 'بسته' },
];

const DISCOUNT_TYPE_OPTIONS = [
  { value: 'percentage', label: 'درصدی (%)' },
  { value: 'fixed_toman', label: 'مبلغ ثابت (تومان)' },
];

const STATUS_BADGES = {
  active: { label: 'فعال', cls: 'status-paid' },
  inactive: { label: 'غیرفعال / پیش‌نویس', cls: '' },
  scheduled: { label: 'زمان‌بندی‌شده', cls: 'status-partially_paid' },
  expired: { label: 'منقضی', cls: 'status-refunded' },
};

function toLocalDatetimeInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toIsoOrNull(localStr) {
  if (!localStr || !localStr.trim()) return null;
  const d = new Date(localStr);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function emptyDraft() {
  return {
    id: null,
    wasActive: false,
    name: '',
    description: '',
    scope: 'purchase',
    discount_type: 'percentage',
    percentage: '15',
    fixed_amount_toman: '0',
    stackable: false,
    starts_at: '',
    ends_at: '',
    included_items: [],
    included_categories: [],
    excluded_items: [],
    excluded_categories: [],
  };
}

export default function CampaignManagerPanel({
  campaigns = [],
  menu = [],
  categories = [],
  isManager,
  liveMode,
  apiClient,
  onReload,
  onNotify,
}) {
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [previewState, setPreviewState] = useState(null); // { campaignId, data, loading, activating, error }

  const numericMenu = useMemo(
    () => (menu || []).filter((m) => Number.isFinite(Number(m.id))),
    [menu]
  );
  const numericCategories = useMemo(
    () => (categories || []).filter((c) => Number.isFinite(Number(c.id))),
    [categories]
  );

  function toggleId(field, rawId) {
    const id = Number(rawId);
    setDraft((prev) => {
      const cur = prev[field] || [];
      return {
        ...prev,
        [field]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
      };
    });
  }

  function startEdit(c) {
    setFormErr('');
    setDraft({
      id: c.id,
      wasActive: Boolean(c.is_active),
      name: c.name || '',
      description: c.description || '',
      scope: c.scope || 'purchase',
      discount_type: c.discount_type || 'percentage',
      percentage: String(c.percentage ?? 0),
      fixed_amount_toman: String(c.fixed_amount_toman ?? 0),
      stackable: Boolean(c.stackable),
      starts_at: toLocalDatetimeInput(c.starts_at),
      ends_at: toLocalDatetimeInput(c.ends_at),
      included_items: Array.isArray(c.included_items) ? c.included_items : (c.menu_item ? [c.menu_item] : []),
      included_categories: Array.isArray(c.included_categories) ? c.included_categories : (c.category ? [c.category] : []),
      excluded_items: Array.isArray(c.excluded_items) ? c.excluded_items : [],
      excluded_categories: Array.isArray(c.excluded_categories) ? c.excluded_categories : [],
    });
  }

  function buildPayload(isActiveFlag) {
    const payload = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      scope: draft.scope,
      discount_type: draft.discount_type,
      percentage: draft.discount_type === 'percentage' ? Number.parseInt(draft.percentage, 10) || 0 : 0,
      fixed_amount_toman: draft.discount_type === 'fixed_toman' ? Number.parseInt(draft.fixed_amount_toman, 10) || 0 : 0,
      stackable: Boolean(draft.stackable),
      starts_at: toIsoOrNull(draft.starts_at),
      ends_at: toIsoOrNull(draft.ends_at),
      included_items: draft.included_items,
      included_categories: draft.included_categories,
      excluded_items: draft.excluded_items,
      excluded_categories: draft.excluded_categories,
    };
    if (isActiveFlag !== undefined) {
      payload.is_active = isActiveFlag;
    }
    return payload;
  }

  async function handleSaveDraft(e) {
    e.preventDefault();
    if (!apiClient || !isManager) return;
    setFormErr('');
    if (!draft.name.trim()) {
      setFormErr('نام کمپین الزامی است.');
      return;
    }
    setSaving(true);
    try {
      if (draft.id) {
        const res = await apiClient.updateDiscountCampaign(draft.id, buildPayload(undefined));
        if (res?.deactivated_for_repreview) {
          onNotify?.('تغییرات ذخیره شد و کمپین برای پیش‌نمایش مجدد به پیش‌نویس (غیرفعال) تبدیل شد.');
        } else {
          onNotify?.('کمپین با موفقیت ویرایش شد.');
        }
      } else {
        // New campaigns always start as inactive draft until previewed and explicitly activated
        await apiClient.createDiscountCampaign(buildPayload(false));
        onNotify?.('کمپین به‌صورت پیش‌نویس ذخیره شد. پیش از فعال‌سازی پیش‌نمایش را بررسی کنید.');
      }
      setDraft(emptyDraft());
      await onReload?.();
    } catch (err) {
      setFormErr(err?.message || 'ذخیره کمپین با خطا مواجه شد.');
    } finally {
      setSaving(false);
    }
  }

  async function openPreviewForCampaign(c) {
    if (!apiClient || !isManager) return;
    setPreviewState({ campaignId: c.id, data: null, loading: true, activating: false, error: '' });
    try {
      const res = await apiClient.previewDiscountCampaign({ campaign_id: c.id });
      setPreviewState({ campaignId: c.id, data: res?.preview || null, loading: false, activating: false, error: '' });
    } catch (err) {
      setPreviewState({
        campaignId: c.id,
        data: null,
        loading: false,
        activating: false,
        error: err?.message || 'دریافت پیش‌نمایش کمپین با خطا مواجه شد.',
      });
    }
  }

  async function handleConfirmActivate() {
    if (!previewState?.campaignId || !apiClient || !isManager) return;
    const previewToken = previewState?.data?.preview_token || '';
    setPreviewState((prev) => ({ ...prev, activating: true, error: '' }));
    try {
      await apiClient.updateDiscountCampaign(previewState.campaignId, {
        is_active: true,
        preview_token: previewToken,
      });
      onNotify?.('کمپین پس از بررسی پیش‌نمایش فعال شد.');
      setPreviewState(null);
      await onReload?.();
    } catch (err) {
      setPreviewState((prev) => ({
        ...prev,
        activating: false,
        error: err?.message || 'فعال‌سازی کمپین با خطا مواجه شد.',
      }));
    }
  }

  async function handleDeactivate(c) {
    if (!apiClient || !isManager) return;
    try {
      await apiClient.updateDiscountCampaign(c.id, { is_active: false });
      onNotify?.(`کمپین «${c.name}» غیرفعال شد.`);
      await onReload?.();
    } catch (err) {
      setFormErr(err?.message || 'غیرفعال‌سازی کمپین با خطا مواجه شد.');
    }
  }

  return (
    <div className="sales-campaigns-layout">
      {liveMode && isManager ? (
        <section className="sales-panel" aria-label="فرم مدیریت کمپین تخفیف">
          <div className="sales-panel-head">
            <h3>{draft.id ? `ویرایش کمپین #${draft.id}` : 'ایجاد کمپین تخفیف جدید (پیش‌نویس)'}</h3>
            {draft.id && (
              <button type="button" className="secondary-button" onClick={() => setDraft(emptyDraft())}>
                انصراف از ویرایش
              </button>
            )}
          </div>
          <form onSubmit={handleSaveDraft} className="sales-campaign-form" data-testid="campaign-form">
            {draft.id && draft.wasActive && (
              <div className="sales-preview-warnings" role="note" data-testid="campaign-active-edit-warning">
                این کمپین در حال حاضر فعال است. ذخیرهٔ تغییرات، آن را به پیش‌نویس (غیرفعال) تبدیل می‌کند و برای فعال‌سازی مجدد نیاز به پیش‌نمایش تازه خواهد بود.
              </div>
            )}
            <div className="sales-form-grid">
              <div className="sales-field">
                <label htmlFor="camp-name">نام کمپین *</label>
                <input
                  id="camp-name"
                  data-testid="campaign-name-input"
                  value={draft.name}
                  onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                  placeholder="مثلاً: تخفیف عصرانه قهوه"
                  required
                />
              </div>
              <div className="sales-field">
                <label>محدوده اعمال</label>
                <SelectMenu
                  ariaLabel="محدوده اعمال کمپین"
                  value={draft.scope}
                  onChange={(v) => setDraft((p) => ({ ...p, scope: v }))}
                  options={SCOPE_OPTIONS}
                />
              </div>
            </div>

            <div className="sales-field">
              <label htmlFor="camp-desc">توضیحات کمپین</label>
              <input
                id="camp-desc"
                data-testid="campaign-desc-input"
                value={draft.description}
                onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                placeholder="شرح کوتاه شرایط کمپین برای پیش‌نمایش و گزارش…"
              />
            </div>

            <div className="sales-form-grid">
              <div className="sales-field">
                <label>نوع تخفیف</label>
                <SelectMenu
                  ariaLabel="نوع تخفیف کمپین"
                  value={draft.discount_type}
                  onChange={(v) => setDraft((p) => ({ ...p, discount_type: v }))}
                  options={DISCOUNT_TYPE_OPTIONS}
                />
              </div>
              {draft.discount_type === 'percentage' ? (
                <div className="sales-field">
                  <label htmlFor="camp-pct">درصد تخفیف (1 تا 100)</label>
                  <input
                    id="camp-pct"
                    data-testid="campaign-percentage-input"
                    type="number"
                    min={1}
                    max={100}
                    dir="ltr"
                    value={draft.percentage}
                    onChange={(e) => setDraft((p) => ({ ...p, percentage: e.target.value }))}
                  />
                </div>
              ) : (
                <div className="sales-field">
                  <label htmlFor="camp-fixed">مبلغ ثابت تخفیف (تومان)</label>
                  <input
                    id="camp-fixed"
                    data-testid="campaign-fixed-input"
                    type="number"
                    min={1}
                    dir="ltr"
                    value={draft.fixed_amount_toman}
                    onChange={(e) => setDraft((p) => ({ ...p, fixed_amount_toman: e.target.value }))}
                  />
                </div>
              )}
            </div>

            <div className="sales-form-grid">
              <div className="sales-field">
                <label htmlFor="camp-start">تاریخ و ساعت شروع (اختیاری)</label>
                <PersianDatePicker
                  id="camp-start"
                  withTime
                  value={draft.starts_at}
                  onChange={(val) => setDraft((p) => ({ ...p, starts_at: val }))}
                  placeholder="انتخاب تاریخ و ساعت شروع"
                  ariaLabel="تاریخ و ساعت شروع کمپین"
                  testId="campaign-start-input"
                />
              </div>
              <div className="sales-field">
                <label htmlFor="camp-end">تاریخ و ساعت پایان (اختیاری)</label>
                <PersianDatePicker
                  id="camp-end"
                  withTime
                  value={draft.ends_at}
                  onChange={(val) => setDraft((p) => ({ ...p, ends_at: val }))}
                  placeholder="انتخاب تاریخ و ساعت پایان"
                  ariaLabel="تاریخ و ساعت پایان کمپین"
                  testId="campaign-end-input"
                />
              </div>
            </div>

            <label className="sales-checkbox-row">
              <input
                type="checkbox"
                checked={draft.stackable}
                onChange={(e) => setDraft((p) => ({ ...p, stackable: e.target.checked }))}
                data-testid="campaign-stackable-checkbox"
              />
              <span>مجاز به ترکیب با سایر تخفیف‌ها (به‌صورت پیش‌فرض غیرقابل تجمیع)</span>
            </label>

            {numericCategories.length > 0 && (
              <div className="sales-chip-selector">
                <small>دسته‌بندی‌های مشمول (اختیاری)</small>
                <div className="sales-chip-list">
                  {numericCategories.map((cat) => (
                    <button
                      key={`inc-cat-${cat.id}`}
                      type="button"
                      className={`sales-chip ${draft.included_categories.includes(Number(cat.id)) ? 'selected' : ''}`}
                      onClick={() => toggleId('included_categories', cat.id)}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {numericMenu.length > 0 && (
              <div className="sales-chip-selector">
                <small>محصولات مستثنی (این محصولات شامل تخفیف کمپین نمی‌شوند)</small>
                <div className="sales-chip-list">
                  {numericMenu.slice(0, 18).map((item) => (
                    <button
                      key={`exc-item-${item.id}`}
                      type="button"
                      className={`sales-chip exclude ${draft.excluded_items.includes(Number(item.id)) ? 'selected' : ''}`}
                      onClick={() => toggleId('excluded_items', item.id)}
                      data-testid={`campaign-exclude-item-${item.id}`}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {formErr && <p className="form-error" role="alert" data-testid="campaign-form-error">{formErr}</p>}

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="submit" className="primary-button" disabled={saving} data-testid="campaign-save-btn">
                {saving ? 'در حال ذخیره…' : (draft.id ? 'ذخیره تغییرات کمپین' : 'ذخیره پیش‌نویس کمپین')}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <div className="sales-panel">
          <p className="empty-inline">مدیریت، پیش‌نمایش و فعال‌سازی کمپین‌های تخفیف فقط در اختیار مدیر فروش است.</p>
        </div>
      )}

      {/* Existing campaigns list */}
      <section className="sales-panel" aria-label="فهرست کمپین‌های تخفیف">
        <div className="sales-panel-head">
          <h3>کمپین‌های ثبت‌شده ({formatTomanEN(campaigns.length)})</h3>
        </div>
        {campaigns.length === 0 ? (
          <p className="empty-inline">هنوز کمپین تخفیفی ثبت نشده است.</p>
        ) : (
          <div className="sales-campaign-list" data-testid="campaign-list">
            {campaigns.map((c) => {
              const badge = STATUS_BADGES[c.status_code] || STATUS_BADGES.inactive;
              return (
                <article key={c.id} className="sales-crm-card" data-testid={`campaign-card-${c.id}`}>
                  <div className="sales-purchase-head">
                    <div>
                      <strong>{c.name}</strong>
                      {c.description && <div style={{ fontSize: '0.8rem', color: '#6b6358' }}>{c.description}</div>}
                    </div>
                    <span className={`sales-badge ${badge.cls}`} data-testid={`campaign-status-${c.id}`}>
                      {badge.label}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: '#464037', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <span>
                      تخفیف:{' '}
                      <strong>
                        {c.discount_type === 'fixed_toman'
                          ? `${formatTomanEN(c.fixed_amount_toman)} تومان`
                          : `${formatTomanEN(c.percentage)}%`}
                      </strong>
                    </span>
                    <span>· {c.stackable ? 'قابل ترکیب' : 'غیرقابل تجمیع'}</span>
                  </div>
                  {isManager && liveMode && (
                    <div className="sales-card-footer" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => startEdit(c)}
                        data-testid={`campaign-edit-btn-${c.id}`}
                      >
                        ویرایش
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => openPreviewForCampaign(c)}
                        data-testid={`campaign-preview-btn-${c.id}`}
                      >
                        {c.is_active ? 'پیش‌نمایش محاسبه' : 'پیش‌نمایش و فعال‌سازی'}
                      </button>
                      {c.is_active && (
                        <button
                          type="button"
                          className="danger-button"
                          onClick={() => handleDeactivate(c)}
                          data-testid={`campaign-deactivate-btn-${c.id}`}
                        >
                          غیرفعال‌سازی
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Mandatory Preview Modal before activation */}
      {previewState && (
        <Modal title="پیش‌نمایش رسمی کمپین تخفیف" onClose={() => setPreviewState(null)}>
          <div className="sales-modal-body" data-testid="campaign-preview-panel">
            {previewState.loading ? (
              <p className="empty-inline">در حال محاسبه پیش‌نمایش توسط موتور قیمت‌گذاری سرور…</p>
            ) : previewState.error && !previewState.data ? (
              <p className="form-error" role="alert">{previewState.error}</p>
            ) : previewState.data ? (
              <>
                <div className="sales-details-grid">
                  <div><small>نام کمپین</small><strong>{previewState.data.campaign.name}</strong></div>
                  <div>
                    <small>مقدار تخفیف</small>
                    <strong>
                      {previewState.data.campaign.discount_type === 'fixed_toman'
                        ? `${formatTomanEN(previewState.data.campaign.fixed_amount_toman)} تومان`
                        : `${formatTomanEN(previewState.data.campaign.percentage)}%`}
                    </strong>
                  </div>
                  <div><small>سیاست ترکیب</small><strong>{previewState.data.campaign.stackable ? 'قابل ترکیب' : 'غیرقابل تجمیع'}</strong></div>
                  <div><small>محصولات مشمول / غیرمشمول</small><strong dir="ltr">{previewState.data.eligible_count} / {previewState.data.ineligible_count}</strong></div>
                </div>

                {previewState.data.campaign.description && (
                  <div className="sales-audit-entry">{previewState.data.campaign.description}</div>
                )}

                {previewState.data.blocking_errors?.length > 0 && (
                  <div className="sales-preview-errors" role="alert" data-testid="campaign-preview-blocking">
                    {previewState.data.blocking_errors.map((err, i) => <div key={i}>• {err}</div>)}
                  </div>
                )}

                {previewState.data.validation_warnings?.length > 0 && (
                  <div className="sales-preview-warnings">
                    {previewState.data.validation_warnings.map((w, i) => <div key={i}>• {w}</div>)}
                  </div>
                )}

                {previewState.data.sample_calculation && (
                  <div className="sales-payment-box" style={{ margin: 0 }} data-testid="campaign-preview-sample">
                    <strong>نمونه محاسبه واقعی فاکتور (موتور سرور)</strong>
                    <div style={{ display: 'grid', gap: '0.25rem', fontSize: '0.86rem' }}>
                      <div>جمع پایه نمونه: <strong className="ltr-num">{formatTomanEN(previewState.data.sample_calculation.subtotal_toman)}</strong> تومان</div>
                      <div>تخفیف کمپین: <strong className="ltr-num">{formatTomanEN(previewState.data.sample_calculation.total_discount_toman)}</strong> تومان</div>
                      <div>مبلغ نهایی قابل پرداخت: <strong className="ltr-num">{formatTomanEN(previewState.data.sample_calculation.final_payable_toman)}</strong> تومان</div>
                    </div>
                  </div>
                )}

                {previewState.data.ineligible_items?.length > 0 && (
                  <div>
                    <strong>محصولات غیرمشمول / مستثنی ({formatTomanEN(previewState.data.ineligible_count)})</strong>
                    <div style={{ display: 'grid', gap: '0.25rem', marginTop: '0.35rem', fontSize: '0.82rem' }}>
                      {previewState.data.ineligible_items.slice(0, 6).map((it) => (
                        <div key={it.id} className="sales-audit-entry">
                          {it.name} — <span style={{ color: '#9c2f2f' }}>{it.reason_label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {previewState.error && <p className="form-error" role="alert">{previewState.error}</p>}

                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <button type="button" className="secondary-button" onClick={() => setPreviewState(null)}>
                    بستن پیش‌نمایش
                  </button>
                  {!previewState.data.campaign.is_active && previewState.data.can_activate && (
                    <button
                      type="button"
                      className="primary-button"
                      disabled={previewState.activating}
                      onClick={handleConfirmActivate}
                      data-testid="campaign-confirm-activate-btn"
                    >
                      {previewState.activating ? 'در حال فعال‌سازی…' : 'تایید و فعال‌سازی کمپین'}
                    </button>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </Modal>
      )}
    </div>
  );
}
