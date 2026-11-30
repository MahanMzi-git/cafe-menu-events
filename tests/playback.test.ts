import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from '../src/pages/HomePage';

describe('hero playback preferences and lifecycle', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let motion: MediaQueryList;
  let visible: boolean;
  let hidden: boolean;
  let notifyIntersection: (entries: Partial<IntersectionObserverEntry>[]) => void;
  const play = vi.fn<() => Promise<void>>();
  const pause = vi.fn();

  async function settle(action: () => void = () => {}) {
    await act(async () => { action(); });
  }

  function setMotion(reduced: boolean) {
    Object.defineProperty(motion, 'matches', { configurable: true, value: reduced });
    motion.dispatchEvent(new Event('change'));
  }

  async function mount(reduced = false) {
    setMotion(reduced);
    await settle(() => root.render(createElement(MemoryRouter, { initialEntries: ['/index.html#hero'] }, createElement(HomePage))));
  }

  beforeEach(() => {
    visible = true;
    hidden = false;
    play.mockReset().mockResolvedValue();
    pause.mockReset();
    motion = Object.assign(new EventTarget(), { matches: false, media: '(prefers-reduced-motion: reduce)' }) as MediaQueryList;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => motion);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: typeof notifyIntersection) { notifyIntersection = callback; }
      observe() {} disconnect() {}
    });
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
    vi.spyOn(HTMLMediaElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      top: visible ? 0 : -200, bottom: visible ? 200 : -1
    }) as DOMRect);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await settle(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('starts reduced motion paused and preserves deliberate manual playback', async () => {
    await mount(true);
    expect(play).not.toHaveBeenCalled();
    expect(container.querySelector('video')?.autoplay).toBe(false);
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === 'پخش ویدئو');
    expect(button).toBeDefined();
    await settle(() => button!.click());
    expect(play).toHaveBeenCalledOnce();
  });

  it('pauses on a live motion change and resumes only when visible', async () => {
    await mount();
    play.mockClear();
    await settle(() => setMotion(true));
    expect(pause).toHaveBeenCalled();
    visible = false;
    await settle(() => setMotion(false));
    expect(play).not.toHaveBeenCalled();
    visible = true;
    await settle(() => notifyIntersection([{ isIntersecting: true }]));
    expect(play).toHaveBeenCalledOnce();
  });

  it('does not start playback in a hidden tab and pauses on unmount', async () => {
    hidden = true;
    await mount();
    expect(play).not.toHaveBeenCalled();
    hidden = false;
    await settle(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(play).toHaveBeenCalledOnce();
    pause.mockClear();
    await settle(() => root.unmount());
    root = createRoot(container);
    expect(pause).toHaveBeenCalled();
  });

  it('clears the blocked-playback action after successful viewport re-entry', async () => {
    play.mockRejectedValueOnce(new Error('Autoplay blocked'));
    await mount();
    expect(container.querySelector('.video-play')).not.toBeNull();
    await settle(() => notifyIntersection([{ isIntersecting: true }]));
    expect(container.querySelector('.video-play')).toBeNull();
  });

  it('keeps playback paused when a pending play resolves after reduced motion is enabled', async () => {
    let finishPlay!: () => void;
    play.mockImplementationOnce(() => new Promise<void>((resolve) => { finishPlay = resolve; }));
    await mount();
    await settle(() => setMotion(true));
    pause.mockClear();
    await settle(() => finishPlay());
    expect(pause).toHaveBeenCalledOnce();
    expect(container.querySelector('.video-play')).not.toBeNull();
  });
});
