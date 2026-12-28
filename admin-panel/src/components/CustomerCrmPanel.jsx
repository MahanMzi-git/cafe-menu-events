import FilterBar from '../components/FilterBar.jsx';
import { useEffect, useState } from 'react';
import Pagination from './Pagination.jsx';
import { formatTomanEN } from '../services/content.js';

function formatDateFa(isoStr) {
  if (!isoStr) return 'بدون خرید موفق';
  try {
    return new Date(isoStr).toLocaleDateString('fa-IR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return isoStr.slice(0, 10);
  }
}

export default function CustomerCrmPanel({
  crmData,
  loyaltySettings,
  isManager,
  liveMode,
  crmFilter,
  crmQuery,
  crmPage,
  crmLoading,
  crmError,
  onFilterChange,
  onQueryChange,
  onPageChange,
  onSaveSettings,
  onOpenHistory,
}) {
  const configuredDays = Number(
    crmData?.summary?.inactive_threshold_days ?? loyaltySettings?.inactive_customer_days ?? 60
  );
  const configuredLoyalty = Number(loyaltySettings?.threshold_purchases ?? 5);

  const [daysInput, setDaysInput] = useState(String(configuredDays));
  const [loyaltyInput, setLoyaltyInput] = useState(String(configuredLoyalty));
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const [saveOk, setSaveOk] = useState('');

  useEffect(() => {
    setDaysInput(String(configuredDays));
  }, [configuredDays]);

  useEffect(() => {
    setLoyaltyInput(String(configuredLoyalty));
  }, [configuredLoyalty]);

  async function handleSaveThreshold(e) {
    e.preventDefault();
    setSaveErr('');
    setSaveOk('');
    const parsedDays = Number.parseInt(daysInput, 10);
    const parsedLoyalty = Number.parseInt(loyaltyInput, 10);
    if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
      setSaveErr('آستانه غیرفعال بودن مشتری باید عددی بین 1 تا 3650 روز باشد.');
      return;
    }
    if (!Number.isFinite(parsedLoyalty) || parsedLoyalty < 1 || parsedLoyalty > 100) {
      setSaveErr('آستانه امتیاز وفاداری باید عددی بین 1 تا 100 باشد.');
      return;
    }
    setSaving(true);
    try {
      await onSaveSettings({
        inactive_customer_days: parsedDays,
        threshold_purchases: parsedLoyalty,
      });
      setSaveOk(`تنظیمات با موفقیت ذخیره شد (آستانه غیرفعالی: ${parsedDays} روز).`);
    } catch (err) {
      setSaveErr(err?.message || 'ذخیره تنظیمات با خطا مواجه شد.');
    } finally {
      setSaving(false);
    }
  }

  const summary = crmData?.summary;
  const pagination = crmData?.pagination || {
    page: crmPage,
    page_size: 20,
    total_filtered: (crmData?.customers || []).length,
    total_pages: 1,
  };
  const customers = crmData?.customers || [];

  return (
    <div className="sales-crm-container">
      {summary && (
        <div className="sales-kpi-strip cols-4" data-testid="crm-summary-kpis">
          <div className="sales-kpi-card">
            <small>کل مشتریان</small>
            <strong className="ltr-num" data-testid="crm-kpi-total">{formatTomanEN(summary.total_customers)}</strong>
          </div>
          <div className="sales-kpi-card">
            <small>مشتریان جدید</small>
            <strong className="ltr-num" data-testid="crm-kpi-new">{formatTomanEN(summary.new_customers)}</strong>
          </div>
          <div className="sales-kpi-card">
            <small>مشتریان بازگشتی</small>
            <strong className="ltr-num" data-testid="crm-kpi-returning">{formatTomanEN(summary.returning_customers)}</strong>
          </div>
          <button
            type="button"
            className={`sales-kpi-card sales-kpi-button ${crmFilter === 'inactive' ? 'is-selected' : ''}`}
            aria-pressed={crmFilter === 'inactive'}
            onClick={() => onFilterChange(crmFilter === 'inactive' ? 'all' : 'inactive')}
            data-testid="crm-kpi-inactive-btn"
          >
            <small>مشتریان غیرفعال (آستانه {formatTomanEN(configuredDays)} روز)</small>
            <strong className="ltr-num" data-testid="crm-kpi-inactive">{formatTomanEN(summary.inactive_customers)}</strong>
          </button>
        </div>
      )}

      {/* Manager-only inactivity threshold & loyalty settings */}
      {liveMode && isManager && (
        <section className="sales-panel sales-settings-bar" aria-label="تنظیمات آستانه مشتریان غیرفعال و وفاداری">
          <div className="sales-panel-head">
            <h3>تنظیمات آستانه مشتریان غیرفعال و وفاداری (مدیر)</h3>
            <span className="sales-badge" data-testid="crm-configured-threshold-badge">
              آستانه فعلی: <span className="ltr-num">{formatTomanEN(configuredDays)}</span> روز
            </span>
          </div>
          <form onSubmit={handleSaveThreshold} className="sales-settings-form" data-testid="crm-threshold-form">
            <div className="sales-field">
              <label htmlFor="crm-inactive-days">آستانه غیرفعالی مشتری (روز بدون خرید موفق)</label>
              <input
                id="crm-inactive-days"
                data-testid="crm-inactive-days-input"
                type="number"
                min={1}
                max={3650}
                dir="ltr"
                value={daysInput}
                onChange={(e) => setDaysInput(e.target.value)}
                disabled={saving}
              />
            </div>
            <div className="sales-field">
              <label htmlFor="crm-loyalty-threshold">تعداد خرید موفق برای دریافت جایزه وفاداری</label>
              <input
                id="crm-loyalty-threshold"
                data-testid="crm-loyalty-threshold-input"
                type="number"
                min={1}
                max={100}
                dir="ltr"
                value={loyaltyInput}
                onChange={(e) => setLoyaltyInput(e.target.value)}
                disabled={saving}
              />
            </div>
            <div className="sales-settings-submit">
              <button type="submit" className="primary-button" disabled={saving} data-testid="crm-save-threshold-btn">
                {saving ? 'در حال ذخیره…' : 'ذخیره تنظیمات'}
              </button>
            </div>
          </form>
          {saveErr && <p className="form-error" role="alert" data-testid="crm-threshold-error">{saveErr}</p>}
          {saveOk && <p className="sales-inline-success" role="status" data-testid="crm-threshold-success">{saveOk}</p>}
        </section>
      )}

      {/* Filter & search bar */}
      <FilterBar name="فیلتر مشتریان" query={crmQuery} onQuery={onQueryChange}
        items={[{ label: 'وضعیت', value: { inactive: 'غیرفعال', returning: 'بازگشتی' }[crmFilter], remove: () => onFilterChange('all') }]}
        onReset={() => onFilterChange('all')} search={<div className="sales-crm-search">
          <input
            type="search"
            placeholder="جستجو با نام یا شماره تلفن…"
            aria-label="جستجو در مشتریان"
            value={crmQuery}
            onChange={(e) => onQueryChange(e.target.value)}
            data-testid="crm-search-input"
          />
        </div>
        }>
        <div className="sales-filter-pills" role="group" aria-label="فیلتر وضعیت مشتریان">
          <button
            type="button"
            className={`sales-pill-btn ${crmFilter === 'all' ? 'active' : ''}`}
            onClick={() => onFilterChange('all')}
            aria-pressed={crmFilter === 'all'}
            data-testid="crm-filter-all"
          >
            همه مشتریان
          </button>
          <button
            type="button"
            className={`sales-pill-btn ${crmFilter === 'inactive' ? 'active' : ''}`}
            onClick={() => onFilterChange('inactive')}
            aria-pressed={crmFilter === 'inactive'}
            data-testid="crm-filter-inactive"
          >
            مشتریان غیرفعال ({formatTomanEN(summary?.inactive_customers ?? 0)})
          </button>
          <button
            type="button"
            className={`sales-pill-btn ${crmFilter === 'returning' ? 'active' : ''}`}
            onClick={() => onFilterChange('returning')}
            aria-pressed={crmFilter === 'returning'}
            data-testid="crm-filter-returning"
          >
            مشتریان بازگشتی ({formatTomanEN(summary?.returning_customers ?? 0)})
          </button>
        </div>
      </FilterBar>

      {crmError && (
        <div className="sales-panel" role="alert" data-testid="crm-error-banner">
          <p className="form-error">{crmError}</p>
        </div>
      )}

      {crmLoading ? (
        <div className="sales-panel"><p className="empty-inline">در حال بارگذاری اطلاعات مشتریان…</p></div>
      ) : customers.length === 0 ? (
        <div className="sales-panel" data-testid="crm-empty-state">
          <p className="empty-inline">
            {crmFilter === 'inactive'
              ? `در حال حاضر هیچ مشتری غیرفعالی با آستانه ${formatTomanEN(configuredDays)} روز ثبت نشده است.`
              : 'مشتری مطابق با این فیلتر یافت نشد.'}
          </p>
        </div>
      ) : (
        <>
          <div className="sales-crm-grid" data-testid="sales-crm-list">
            {customers.map((c) => {
              const m = c.metrics || {};
              const threshold = m.loyalty_threshold || configuredLoyalty;
              const pct = Math.min(
                100,
                Math.round(
                  (((m.loyalty_stamps || 0) % threshold) || (m.loyalty_stamps > 0 ? threshold : 0)) / threshold * 100
                )
              );
              return (
                <article key={c.id} className={`sales-crm-card ${m.is_inactive ? 'is-inactive' : ''}`} data-testid={`crm-customer-${c.id}`}>
                  <div className="sales-purchase-head">
                    <div>
                      <strong>{c.name || 'بدون نام'}</strong>
                      {c.phone && <div dir="ltr" style={{ fontSize: '0.82rem', color: '#6b6358' }}>{c.phone}</div>}
                    </div>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {m.is_inactive && (
                        <span className="sales-badge status-refunded" data-testid={`crm-inactive-badge-${c.id}`}>
                          غیرفعال
                        </span>
                      )}
                      <span className={`sales-badge ${m.is_returning ? 'status-paid' : ''}`}>
                        {formatTomanEN(m.successful_purchase_count || 0)} خرید
                      </span>
                    </div>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: '#464037' }}>
                    مجموع خرید: <strong><span className="ltr-num">{formatTomanEN(m.total_spent_toman || 0)}</span> تومان</strong>
                    {' · '}میانگین: <span className="ltr-num">{formatTomanEN(m.average_purchase_toman || 0)}</span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#6b6358' }}>
                    آخرین خرید موفق: <strong>{formatDateFa(m.last_visit_at)}</strong>
                  </div>
                  {m.is_inactive && (
                    <div className="sales-inactive-reason" data-testid={`crm-inactive-reason-${c.id}`}>
                      {m.inactivity_reason || `بیش از ${formatTomanEN(configuredDays)} روز از آخرین خرید موفق گذشته است.`}
                    </div>
                  )}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '0.25rem' }}>
                      <span>امتیاز وفاداری</span>
                      <span dir="ltr">{m.loyalty_stamps || 0} / {threshold}</span>
                    </div>
                    <div className="sales-loyalty-bar"><div className="sales-loyalty-fill" style={{ width: `${pct}%` }} /></div>
                  </div>
                  {c.note && <div className="sales-customer-note">{c.note}</div>}
                  <div className="sales-card-footer">
                    <small style={{ color: '#6b6358' }}>
                      {m.rewards_earned ? `${formatTomanEN(m.rewards_earned)} جایزه فعال` : 'در مسیر جایزه'}
                    </small>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => onOpenHistory(c)}
                      data-testid={`crm-history-btn-${c.id}`}
                    >
                      تاریخچه خرید
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {pagination.total_filtered > pagination.page_size && (
            <Pagination
              page={pagination.page}
              totalItems={pagination.total_filtered}
              pageSize={pagination.page_size}
              onPageChange={onPageChange}
              label="صفحه‌بندی فهرست مشتریان"
            />
          )}
        </>
      )}
    </div>
  );
}
