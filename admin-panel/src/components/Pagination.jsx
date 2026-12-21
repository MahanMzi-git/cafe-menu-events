import { formatTomanEN } from '../services/content.js';

export default function Pagination({ page, totalItems, pageSize, onPageChange, label = 'صفحه‌بندی' }) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalPages <= 1) return null;

  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  const pages = [];
  for (let p = 1; p <= totalPages; p += 1) {
    if (p === 1 || p === totalPages || Math.abs(p - safePage) <= 1) {
      pages.push(p);
    } else if (pages[pages.length - 1] !== '...') {
      pages.push('...');
    }
  }

  return (
    <nav className="pos-pagination" aria-label={label}>
      <span className="pos-pagination-info">
        نمایش <bdi>{formatTomanEN(start)}–{formatTomanEN(end)}</bdi> از <bdi>{formatTomanEN(totalItems)}</bdi>
      </span>
      <div className="pos-pagination-controls">
        <button
          type="button"
          className="pos-page-btn"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
        >
          قبلی
        </button>
        {pages.map((entry, idx) =>
          entry === '...' ? (
            <span key={`gap-${idx}`} className="pos-page-gap" aria-hidden="true">…</span>
          ) : (
            <button
              key={entry}
              type="button"
              className={`pos-page-btn ${entry === safePage ? 'active' : ''}`}
              aria-current={entry === safePage ? 'page' : undefined}
              onClick={() => onPageChange(entry)}
            >
              <bdi>{entry}</bdi>
            </button>
          )
        )}
        <button
          type="button"
          className="pos-page-btn"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
        >
          بعدی
        </button>
      </div>
    </nav>
  );
}
