import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
// @ts-expect-error Admin panel JSX component
import Content from '../admin-panel/src/pages/Content.jsx';
// @ts-expect-error Admin panel JSX component
import { formatMediaUploadError } from '../admin-panel/src/components/MediaLibraryPanel.jsx';

describe('AUD-P2-01: Persian media upload error mapping', () => {
  it('maps every backend error code and HTTP status to clean Persian without leaking English', () => {
    const cases: Array<[unknown, string]> = [
      [{ data: { code: 'EMPTY_VIDEO_FILE' }, status: 400 }, 'خالی'],
      [{ data: { code: 'INVALID_VIDEO_SIGNATURE' }, status: 400 }, 'مطابقت ندارد'],
      [{ data: { code: 'EXTENSION_MISMATCH' }, status: 400 }, 'پسوند'],
      [{ data: { code: 'UNSUPPORTED_VIDEO_FORMAT' }, status: 400 }, 'پشتیبانی نمی‌شود'],
      [{ data: { code: 'VIDEO_TOO_LARGE' }, status: 413 }, '۲۵ مگابایت'],
      [{ status: 403, message: 'Forbidden' }, 'نشست'],
      [{ status: 413, message: 'Payload too large' }, 'محدودیت مجاز'],
      [{ status: 500, message: 'Internal Server Error' }, 'خطای داخلی سرور'],
      [{ status: 0, code: 'NETWORK_ERROR', message: 'Failed to fetch' }, 'ارتباط با سرور'],
      [{ status: 400, message: 'Unexpected weird raw english error' }, 'اعتبارسنجی'],
    ];

    for (const [err, expectedSubstr] of cases) {
      const msg = formatMediaUploadError(err, 'video');
      expect(msg).toContain(expectedSubstr);
      // Must not leak raw English backend phrases
      expect(msg).not.toMatch(/File signature|Uploaded video|Internal Server Error|Failed to fetch/i);
    }
  });
});

describe('AUD-P1-01 & AUD-P2-03: CMS dirty-state tracking, beforeunload, and preview failure fallback', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('tracks dirty state across edits, clears on restore/save, preserves dirty on failed save, and manages beforeunload', async () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const onDirtyChange = vi.fn();
    let shouldFailSave = true;

    const apiClient = {
      saveEditorialBlock: vi.fn(async () => {
        if (shouldFailSave) throw new Error('Save failed');
        return { ok: true };
      }),
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const setInputValue = (el: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };

    await act(async () => {
      root.render(
        <Content
          items={[]}
          apiClient={apiClient}
          liveMode
          onDirtyChange={onDirtyChange}
          previewTimeoutMs={50000}
        />
      );
    });

    const titleInput = container.querySelector('[data-testid="cms-input-home-hero-title"]') as HTMLInputElement;
    const taglineInput = container.querySelector('[data-testid="cms-input-home-hero-tagline"]') as HTMLInputElement;
    const origTitle = titleInput.value;

    // 1. Editing marks dirty & registers beforeunload
    await act(async () => {
      setInputValue(titleInput, 'تیتر جدید تست');
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(container.querySelector('[data-testid="cms-unsaved-badge"]')).toBeTruthy();
    expect(addSpy.mock.calls.some(([ev]) => ev === 'beforeunload')).toBe(true);

    // 2. Restoring original value clears dirty state
    await act(async () => {
      setInputValue(titleInput, origTitle);
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(container.querySelector('[data-testid="cms-unsaved-badge"]')).toBeNull();
    expect(removeSpy.mock.calls.some(([ev]) => ev === 'beforeunload')).toBe(true);

    // 3. Edit multiple fields -> failed draft save preserves dirty state
    await act(async () => {
      setInputValue(titleInput, 'تیتر ۱');
      setInputValue(taglineInput, 'زیرتیتر ۲');
    });
    const draftBtn = container.querySelector('[data-testid="cms-save-draft-btn"]') as HTMLButtonElement;
    await act(async () => {
      draftBtn.click();
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(container.querySelector('[data-testid="cms-save-error"]')).toBeTruthy();

    // 4. Successful draft save clears dirty state
    shouldFailSave = false;
    await act(async () => {
      draftBtn.click();
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(container.querySelector('[data-testid="cms-unsaved-badge"]')).toBeNull();

    // 5. Edit again and publish -> clears dirty state
    await act(async () => {
      setInputValue(titleInput, 'تیتر نهایی منتشرشده');
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    const publishBtn = container.querySelector('[data-testid="cms-publish-btn"]') as HTMLButtonElement;
    await act(async () => {
      publishBtn.click();
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    await act(async () => {
      root.unmount();
    });
    container.remove();
    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it('shows Persian fallback when preview handshake times out, preserves unsaved edits on retry, and recovers on READY', async () => {
    vi.useFakeTimers();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const setInputValue = (el: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };

    await act(async () => {
      root.render(<Content items={[]} liveMode={false} previewTimeoutMs={1000} />);
    });

    // Starts in loading state
    expect(container.querySelector('[data-testid="cms-preview-loading"]')).toBeTruthy();

    // User makes unsaved edit while preview is loading
    const titleInput = container.querySelector('[data-testid="cms-input-home-hero-title"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(titleInput, 'متن ذخیره‌نشده هنگام قطعی پیش‌نمایش');
    });

    // Advance timer past timeout -> Persian fallback appears
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    const fallback = container.querySelector('[data-testid="cms-preview-fallback"]');
    expect(fallback).toBeTruthy();
    expect(fallback?.textContent).toContain('پیش‌نمایش سایت در حال حاضر در دسترس نیست.');

    // Clicking retry reloads iframe and preserves unsaved edit!
    const retryBtn = container.querySelector('[data-testid="cms-preview-retry-btn"]') as HTMLButtonElement;
    await act(async () => {
      retryBtn.click();
    });
    expect(container.querySelector('[data-testid="cms-preview-loading"]')).toBeTruthy();
    expect(titleInput.value).toBe('متن ذخیره‌نشده هنگام قطعی پیش‌نمایش');

    // Receiving SINADIA_CMS_PREVIEW_READY recovers immediately
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'SINADIA_CMS_PREVIEW_READY' } }));
    });
    expect(container.querySelector('[data-testid="cms-preview-fallback"]')).toBeNull();
    expect(container.querySelector('[data-testid="cms-preview-loading"]')).toBeNull();

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
