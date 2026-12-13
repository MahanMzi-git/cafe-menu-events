import type { ResourceStatus } from '../lib/catalog';

export function ApiStateNotice({
  status,
  error,
  onRetry,
  loadingLabel,
  tone = 'light',
}: {
  status: ResourceStatus;
  error: string | null;
  onRetry: () => void;
  loadingLabel: string;
  tone?: 'light' | 'dark';
}) {
  if (status === 'ready') return null;

  const textClass = tone === 'dark' ? 'text-ivory' : 'text-tea';
  if (status === 'loading') {
    return (
      <p className={`api-loading py-8 text-center text-[1.15rem] ${textClass}`} role="status" aria-live="polite">
        {loadingLabel}
      </p>
    );
  }

  return (
    <div className={`api-error empty-state px-4 py-12 text-center ${textClass}`} role="alert">
      <p className="mb-4 text-[1.15rem]">{error || 'دریافت اطلاعات از سرور ناموفق بود.'}</p>
      <button
        className="button outline inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-current bg-transparent px-[1.1rem] py-[.55rem] text-inherit no-underline transition-[background-color,color,border-color] duration-200 ease-[ease] motion-reduce:transition-none"
        type="button"
        onClick={onRetry}
      >
        تلاش مجدد
      </button>
    </div>
  );
}
