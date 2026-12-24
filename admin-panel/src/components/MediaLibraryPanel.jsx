import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { asset } from '../services/content.js';

const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const MEDIA_ERROR_CODE_MAP = {
  EMPTY_VIDEO_FILE: 'فایل ویدئویی خالی است.',
  INVALID_VIDEO_SIGNATURE: 'محتوای فایل با فرمت ویدئویی مجاز (MP4 یا WebM) مطابقت ندارد.',
  EXTENSION_MISMATCH: 'محتوای فایل با پسوند اعلام‌شده مطابقت ندارد.',
  UNSUPPORTED_VIDEO_FORMAT: 'فرمت ویدئو پشتیبانی نمی‌شود. فقط فایل‌های MP4 و WebM مجاز هستند.',
  VIDEO_TOO_LARGE: 'حجم فایل ویدئویی از محدودیت مجاز (۲۵ مگابایت) بیشتر است.',
  IMAGE_TOO_LARGE: 'حجم تصویر از محدودیت مجاز (۲ مگابایت) بیشتر است.',
  INVALID_FILENAME: 'نام فایل انتخاب‌شده معتبر نیست.',
  UNREADABLE_VIDEO_FILE: 'خواندن فایل ویدئویی ممکن نشد. لطفاً فایل دیگری امتحان کنید.',
  MISSING_VIDEO_FILE: 'هیچ فایلی برای بارگذاری ارسال نشده است.',
  MEDIA_STORAGE_ERROR: 'ذخیره فایل در سرور ناموفق بود. لطفاً دوباره تلاش کنید.',
};

export function formatMediaUploadError(err, kind = 'video') {
  if (!err) {
    return kind === 'video' ? 'بارگذاری ویدئو ناموفق بود. دوباره تلاش کنید.' : 'بارگذاری تصویر ناموفق بود. دوباره تلاش کنید.';
  }
  const serverCode = err?.data?.code || err?.code;
  if (serverCode && MEDIA_ERROR_CODE_MAP[serverCode]) {
    return MEDIA_ERROR_CODE_MAP[serverCode];
  }
  const status = err?.status;
  if (status === 0 || serverCode === 'NETWORK_ERROR') {
    return 'ارتباط با سرور برقرار نشد. دوباره تلاش کنید.';
  }
  if (status === 401 || status === 403) {
    return 'نشست شما منقضی شده است یا دسترسی مجاز نیست. صفحه را تازه‌سازی کنید و دوباره وارد شوید.';
  }
  if (status === 413 || serverCode === 'PAYLOAD_TOO_LARGE') {
    return kind === 'video'
      ? 'حجم فایل ویدئویی از محدودیت مجاز (۲۵ مگابایت) بیشتر است.'
      : 'حجم تصویر از محدودیت مجاز (۲ مگابایت) بیشتر است.';
  }
  if (status === 429 || serverCode === 'THROTTLED') {
    return 'تعداد درخواست‌های بارگذاری بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.';
  }
  if (typeof status === 'number' && status >= 500) {
    return 'خطای داخلی سرور هنگام ذخیره فایل رخ داد. لطفاً کمی بعد دوباره تلاش کنید.';
  }
  // Fallback for structured message matching only if code was absent
  const raw = String(err?.message || '').toLowerCase();
  if (raw.includes('empty')) return MEDIA_ERROR_CODE_MAP.EMPTY_VIDEO_FILE;
  if (raw.includes('signature') || raw.includes('does not match')) return MEDIA_ERROR_CODE_MAP.INVALID_VIDEO_SIGNATURE;
  if (raw.includes('unsupported') || raw.includes('only mp4')) return MEDIA_ERROR_CODE_MAP.UNSUPPORTED_VIDEO_FORMAT;
  if (raw.includes('exceed') || raw.includes('too large')) {
    return kind === 'video' ? MEDIA_ERROR_CODE_MAP.VIDEO_TOO_LARGE : MEDIA_ERROR_CODE_MAP.IMAGE_TOO_LARGE;
  }
  return kind === 'video'
    ? 'بارگذاری ویدئو به دلیل خطای اعتبارسنجی ناموفق بود.'
    : 'بارگذاری تصویر به دلیل خطای اعتبارسنجی ناموفق بود.';
}

function formatBytes(bytes) {
  if (bytes == null || !Number.isFinite(Number(bytes))) return 'فایل داخلی سایت';
  const num = Number(bytes);
  if (num < 1024) return `${num} بایت`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} کیلوبایت`;
  return `${(num / (1024 * 1024)).toFixed(2)} مگابایت`;
}

function formatDateFa(iso) {
  if (!iso) return 'پیش‌فرض';
  try {
    return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function resolveMediaSrc(url) {
  if (!url) return '';
  if (url.startsWith('/assets/cafe/media/')) {
    if (typeof window !== 'undefined' && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') && window.location.port === '5178') {
      return `${window.location.protocol}//${window.location.hostname}:5173${url}`;
    }
    return url;
  }
  if (url.startsWith('/assets/')) return asset(url);
  return url;
}

const DEMO_ASSETS = [
  {
    id: 'builtin:cinadia-hero.mp4',
    url: '/assets/cafe/media/cinadia-hero.mp4',
    filename: 'cinadia-hero.mp4',
    storage_path: '',
    media_type: 'video',
    size_bytes: null,
    uploaded_at: null,
    source: 'builtin',
    deletable: false,
    label: 'ویدیوی پیش‌فرض هیرو (دارای واترمارک MINIMAX)',
    usages: [{ location: 'صفحه اصلی · ویدیوی هیرو', key: 'home-hero-video' }],
  },
  {
    id: 'builtin:landingpage-video.mp4',
    url: '/assets/cafe/media/landingpage-video.mp4',
    filename: 'landingpage-video.mp4',
    storage_path: '',
    media_type: 'video',
    size_bytes: null,
    uploaded_at: null,
    source: 'builtin',
    deletable: false,
    label: 'ویدیوی پیش‌فرض داستان ما',
    usages: [{ location: 'صفحه اصلی · ویدیوی داستان ما', key: 'home-story-video' }],
  },
  {
    id: 'builtin:cinadia-poster.webp',
    url: '/assets/cafe/media/cinadia-poster.webp',
    filename: 'cinadia-poster.webp',
    storage_path: '',
    media_type: 'image',
    size_bytes: null,
    uploaded_at: null,
    source: 'builtin',
    deletable: false,
    label: 'پوستر پیش‌فرض هیرو',
    usages: [{ location: 'صفحه اصلی · پوستر هیرو', key: 'home-hero-poster' }],
  },
  {
    id: 'builtin:cinadia-story-poster.webp',
    url: '/assets/cafe/media/cinadia-story-poster.webp',
    filename: 'cinadia-story-poster.webp',
    storage_path: '',
    media_type: 'image',
    size_bytes: null,
    uploaded_at: null,
    source: 'builtin',
    deletable: false,
    label: 'پوستر پیش‌فرض داستان ما',
    usages: [{ location: 'صفحه اصلی · پوستر داستان ما', key: 'home-story-poster' }],
  },
];

export default function MediaLibraryPanel({
  apiClient,
  liveMode,
  filterType = 'all',
  selectModeTarget = null, // { key, label, mediaType } when opened as a picker
  onAssignAsset,
  onNotify,
}) {
  const [assets, setAssets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeFilter, setActiveFilter] = useState(selectModeTarget?.mediaType || filterType);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [previewAsset, setPreviewAsset] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null); // { asset, usages }
  const [deleting, setDeleting] = useState(false);
  const [failedVideoIds, setFailedVideoIds] = useState(() => new Set());

  const videoInputRef = useRef(null);
  const imageInputRef = useRef(null);

  const loadLibrary = useCallback(async () => {
    if (!liveMode || !apiClient) {
      setAssets(DEMO_ASSETS);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiClient.listMediaLibrary();
      setAssets(Array.isArray(res?.assets) ? res.assets : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'بارگذاری کتابخانه رسانه ناموفق بود.');
    } finally {
      setLoading(false);
    }
  }, [apiClient, liveMode]);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  useEffect(() => {
    if (selectModeTarget?.mediaType) {
      setActiveFilter(selectModeTarget.mediaType);
    }
  }, [selectModeTarget]);

  async function handleVideoUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');

    if (!/\.(mp4|m4v|webm)$/i.test(file.name)) {
      setUploadError('فرمت ویدیو پشتیبانی نمی‌شود. فقط فایل‌های MP4 و WebM مجاز هستند.');
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setUploadError('حجم ویدیو نباید بیش از ۲۵ مگابایت باشد.');
      return;
    }

    if (!liveMode || !apiClient) {
      setUploadError('بارگذاری ویدیو فقط در حالت اتصال زنده به سرور فعال است.');
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await apiClient.uploadVideo(file, {
        onProgress: (pct) => setUploadProgress(pct),
      });
      await loadLibrary();
      onNotify?.('ویدیو با موفقیت بارگذاری شد.');
      if (selectModeTarget && uploaded?.url && onAssignAsset) {
        onAssignAsset(selectModeTarget.key, uploaded.url);
      }
    } catch (err) {
      setUploadError(formatMediaUploadError(err, 'video'));
    } finally {
      setUploading(false);
    }
  }

  async function handleImageUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');

    if (!/\.(jpe?g|png|webp)$/i.test(file.name)) {
      setUploadError('فرمت تصویر پشتیبانی نمی‌شود. فقط JPG، PNG و WebP مجاز هستند.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError('حجم تصویر پوستر نباید بیش از ۲ مگابایت باشد.');
      return;
    }

    if (!liveMode || !apiClient) {
      setUploadError('بارگذاری تصویر فقط در حالت اتصال زنده به سرور فعال است.');
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await apiClient.uploadMedia(file, {
        onProgress: (pct) => setUploadProgress(pct),
      });
      await loadLibrary();
      onNotify?.('تصویر با موفقیت بارگذاری شد.');
      if (selectModeTarget && uploaded?.url && onAssignAsset) {
        onAssignAsset(selectModeTarget.key, uploaded.url);
      }
    } catch (err) {
      setUploadError(formatMediaUploadError(err, 'image'));
    } finally {
      setUploading(false);
    }
  }

  async function requestDelete(item, force = false) {
    if (!liveMode || !apiClient || !item.storage_path) return;
    setDeleting(true);
    try {
      await apiClient.deleteMediaAsset(item.storage_path, { force });
      setDeleteConfirm(null);
      await loadLibrary();
      onNotify?.('فایل از کتابخانه رسانه حذف شد.');
    } catch (err) {
      if (err?.status === 409 && err?.data?.in_use) {
        setDeleteConfirm({ asset: item, usages: err.data.usages || [] });
      } else {
        setUploadError(err instanceof Error ? err.message : 'حذف فایل ناموفق بود.');
      }
    } finally {
      setDeleting(false);
    }
  }

  const visibleAssets = assets.filter((a) => activeFilter === 'all' || a.media_type === activeFilter);

  return (
    <div className="media-library-panel" data-testid="media-library-panel">
      <div className="media-lib-header">
        <div className="sn-tabs" role="tablist" aria-label="فیلتر کتابخانه رسانه">
          {[
            { id: 'all', label: 'همه رسانه‌ها' },
            { id: 'video', label: 'ویدیوها' },
            { id: 'image', label: 'تصاویر و پوسترها' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeFilter === tab.id}
              className={`sn-tab ${activeFilter === tab.id ? 'is-active' : ''}`}
              onClick={() => setActiveFilter(tab.id)}
              data-testid={`media-filter-${tab.id}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="media-lib-uploads">
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,.mp4,.webm"
            className="sr-only"
            onChange={handleVideoUpload}
            data-testid="media-video-file-input"
          />
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            className="sr-only"
            onChange={handleImageUpload}
            data-testid="media-image-file-input"
          />
          <button
            type="button"
            className="sn-btn sn-btn-primary"
            disabled={uploading}
            onClick={() => videoInputRef.current?.click()}
            data-testid="media-upload-video-btn"
          >
            <Icon name="plus" size={16} />
            <span>بارگذاری ویدیو (MP4/WebM)</span>
          </button>
          <button
            type="button"
            className="sn-btn sn-btn-secondary"
            disabled={uploading}
            onClick={() => imageInputRef.current?.click()}
            data-testid="media-upload-image-btn"
          >
            <Icon name="image" size={16} />
            <span>بارگذاری پوستر / تصویر</span>
          </button>
        </div>
      </div>

      {uploading && (
        <div className="cms-status-bar" role="status" aria-live="polite" style={{ marginBottom: 12 }}>
          <span>در حال بارگذاری فایل… {uploadProgress}%</span>
          <progress value={uploadProgress} max="100" />
        </div>
      )}

      {uploadError && (
        <p className="field-error" role="alert" data-testid="media-upload-error" style={{ marginBottom: 12 }}>
          {uploadError}
        </p>
      )}

      {error && (
        <p className="field-error" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}

      {loading ? (
        <p role="status">در حال بارگذاری کتابخانه رسانه…</p>
      ) : (
        <div className="media-lib-grid">
          {visibleAssets.map((item) => {
            const isVideo = item.media_type === 'video';
            const src = resolveMediaSrc(item.url);
            return (
              <article className="media-asset-card" key={item.id} data-testid={`media-asset-${item.filename}`}>
                <div className="media-asset-preview">
                  {isVideo ? (
                    failedVideoIds.has(item.id) ? (
                      <div className="media-video-error" role="status">
                        <Icon name="alert" size={20} />
                        <span>پیش‌نمایش این ویدیو در مرورگر قابل پخش نیست (فرمت یا فایل ناقص است).</span>
                      </div>
                    ) : (
                      <video
                        src={src}
                        muted
                        playsInline
                        preload="metadata"
                        onError={() =>
                          setFailedVideoIds((prev) => {
                            const next = new Set(prev);
                            next.add(item.id);
                            return next;
                          })
                        }
                      />
                    )
                  ) : (
                    <img src={src} alt={item.label || item.filename} loading="lazy" />
                  )}
                  <span className="media-asset-type-pill">
                    {isVideo ? 'ویدیو' : 'تصویر'} · {item.source === 'builtin' ? 'پیش‌فرض' : 'آپلودشده'}
                  </span>
                </div>

                <div className="media-asset-body">
                  <div className="media-asset-name" title={item.filename}>
                    {item.label || item.filename}
                  </div>
                  <div className="media-asset-meta">
                    <span>{formatBytes(item.size_bytes)}</span>
                    <span>·</span>
                    <span>{formatDateFa(item.uploaded_at)}</span>
                  </div>

                  {Array.isArray(item.usages) && item.usages.length > 0 && (
                    <div className="media-asset-usages">
                      {item.usages.map((u, idx) => (
                        <span key={`${u.key}-${idx}`} className="sn-badge sn-badge-success">
                          {u.location}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="media-asset-actions">
                    <button
                      type="button"
                      className="cms-preview-pill"
                      onClick={() => setPreviewAsset(item)}
                    >
                      پیش‌نمایش
                    </button>

                    {selectModeTarget ? (
                      <button
                        type="button"
                        className="cms-preview-pill is-active"
                        onClick={() => onAssignAsset?.(selectModeTarget.key, item.url)}
                        data-testid={`media-select-${item.filename}`}
                      >
                        انتخاب برای {selectModeTarget.label}
                      </button>
                    ) : isVideo ? (
                      <>
                        <button
                          type="button"
                          className="cms-preview-pill is-active"
                          onClick={() => onAssignAsset?.('home-hero-video', item.url)}
                          data-testid={`media-assign-hero-${item.filename}`}
                        >
                          ویدیوی هیرو
                        </button>
                        <button
                          type="button"
                          className="cms-preview-pill"
                          onClick={() => onAssignAsset?.('home-story-video', item.url)}
                        >
                          ویدیوی داستان
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="cms-preview-pill is-active"
                          onClick={() => onAssignAsset?.('home-hero-poster', item.url)}
                        >
                          پوستر هیرو
                        </button>
                        <button
                          type="button"
                          className="cms-preview-pill"
                          onClick={() => onAssignAsset?.('home-story-poster', item.url)}
                        >
                          پوستر داستان
                        </button>
                      </>
                    )}

                    {item.deletable && (
                      <button
                        type="button"
                        className="cms-preview-pill"
                        style={{ color: '#9c2c24' }}
                        disabled={deleting}
                        onClick={() => requestDelete(item, false)}
                        data-testid={`media-delete-${item.filename}`}
                      >
                        حذف
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {previewAsset && (
        <Modal title={`پیش‌نمایش: ${previewAsset.label || previewAsset.filename}`} onClose={() => setPreviewAsset(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {previewAsset.media_type === 'video' ? (
              <video
                src={resolveMediaSrc(previewAsset.url)}
                controls
                playsInline
                style={{ width: '100%', maxHeight: '60vh', borderRadius: 10, background: '#111' }}
              />
            ) : (
              <img
                src={resolveMediaSrc(previewAsset.url)}
                alt={previewAsset.filename}
                style={{ width: '100%', maxHeight: '60vh', objectFit: 'contain', borderRadius: 10 }}
              />
            )}
            <code dir="ltr" style={{ fontSize: '0.82rem', wordBreak: 'break-all' }}>
              {previewAsset.url}
            </code>
          </div>
        </Modal>
      )}

      {deleteConfirm && (
        <Modal title="تأیید حذف فایل در حال استفاده" small onClose={() => setDeleteConfirm(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p role="alert">
              این فایل هم‌اکنون در بخش‌های زیر از وب‌سایت استفاده می‌شود. در صورت حذف، نمایش آن بخش دچار نقص خواهد شد:
            </p>
            <ul>
              {deleteConfirm.usages.map((u, idx) => (
                <li key={idx}>{u.location}</li>
              ))}
            </ul>
            <div className="form-actions">
              <button
                type="button"
                className="primary-button"
                style={{ background: '#9c2c24' }}
                disabled={deleting}
                onClick={() => requestDelete(deleteConfirm.asset, true)}
                data-testid="media-confirm-force-delete"
              >
                {deleting ? 'در حال حذف…' : 'بله، حذف شود'}
              </button>
              <button type="button" className="secondary-button" onClick={() => setDeleteConfirm(null)}>
                انصراف
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
