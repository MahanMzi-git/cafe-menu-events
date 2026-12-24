import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { routes } from '../app/routes';
import { useCatalog } from '../lib/catalog';

const pageTitles: Record<string, string> = {
  [routes.landing]: 'خانه سینادیا، سینا و نادیا',
  [routes.landingAlias]: 'خانه سینادیا، سینا و نادیا',
  [routes.home]: 'صفحه اصلی | خانه سینادیا',
  [routes.menu]: 'منو | خانه سینادیا',
  [routes.events]: 'رویدادها | خانه سینادیا',
  [routes.eventsAlias]: 'رویدادها | خانه سینادیا',
  [routes.shop]: 'گالری زیورآلات | سینادیا'
};

const HOME_SECTION_HASHES = new Set(['#hero', '#menu', '#jewelry', '#events', '#story', '#reserve']);

/** Apply static-page scroll semantics after React has rendered the destination. */
export function RouteScroll() {
  const location = useLocation();
  const navigate = useNavigate();
  const { menu, events, gallery } = useCatalog();
  const previousPath = useRef<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const section = params.get('homeSection');
    const isLandingPath = location.pathname === routes.landing || location.pathname === routes.landingAlias;
    const isHomePath = location.pathname === routes.home;

    if ((isLandingPath || isHomePath) && (section === 'menu' || section === 'events')) {
      params.delete('homeSection');
      navigate({ pathname: routes.home, search: params.toString(), hash: location.hash || `#${section}` }, { replace: true });
      return;
    }

    if (isLandingPath && (params.has('event') || HOME_SECTION_HASHES.has(location.hash))) {
      navigate({ pathname: routes.home, search: params.toString(), hash: location.hash }, { replace: true });
      return;
    }

    document.title = pageTitles[location.pathname] ?? 'صفحه پیدا نشد | خانه سینادیا';
    const pathChanged = previousPath.current !== location.pathname;
    previousPath.current = location.pathname;
    // Event category fragments are filter state, not in-page scroll destinations.
    const isEventCategory = (location.pathname === routes.events || location.pathname === routes.eventsAlias)
      && ['#all', '#kids', '#arts', '#music'].includes(location.hash);
    if (!pathChanged && isEventCategory) return;
    let pendingFrame = 0;
    const prefersReducedMotion = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Gallery content and event selection synchronize from the URL in effects.
    // A second frame lets that render finish before looking up the destination.
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = requestAnimationFrame(() => {
        let id = location.hash.slice(1);
        try { id = decodeURIComponent(id); } catch { /* Keep malformed fragments literal. */ }
        const target = id ? document.getElementById(id) : null;
        if (target) {
          const behavior: ScrollBehavior = (!pathChanged && !prefersReducedMotion) ? 'smooth' : 'instant';
          target.scrollIntoView({ block: 'start', behavior });
        } else if (pathChanged) {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        }
      });
    });
    return () => cancelAnimationFrame(pendingFrame);
  }, [location.key, location.pathname, location.hash, location.search, navigate, menu.status, events.status, gallery.status]);

  useEffect(() => {
    const onSamePageHashClick = (event: MouseEvent) => {
      const link = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
      if (!link) return;
      const rawHash = link.getAttribute('href') || '';
      const id = rawHash.slice(1);
      if (!id) return;
      const target = document.getElementById(id);
      if (!target) return;
      event.preventDefault();
      const prefersReducedMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ block: 'start', behavior: prefersReducedMotion ? 'instant' : 'smooth' });
      if (window.location.hash !== rawHash) {
        window.history.pushState(null, '', rawHash);
      }
    };
    document.addEventListener('click', onSamePageHashClick);
    return () => document.removeEventListener('click', onSamePageHashClick);
  }, []);

  return null;
}
