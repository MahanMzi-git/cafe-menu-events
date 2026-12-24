import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useCatalog } from '../lib/catalog';
import { PAGE_SEO, resolveAssetUrl, resolveCanonicalUrl, resolvePageSeoKey } from '../lib/seo';

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function RouteSeo() {
  const location = useLocation();
  const { site } = useCatalog();
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const key = resolvePageSeoKey(location.pathname);
    const meta = PAGE_SEO[key];
    const blocks = site.data?.editorialBlocks;
    const title = key === 'home' && blocks?.['home-seo-title']?.text ? blocks['home-seo-title'].text : meta.title;
    const description =
      key === 'home' && blocks?.['home-seo-description']?.text ? blocks['home-seo-description'].text : meta.description;

    document.title = title;
    upsertMeta('name', 'description', description);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:type', meta.ogType);
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', description);

    const canonical = resolveCanonicalUrl(meta.canonicalPath);
    const ogImage = resolveAssetUrl(meta.ogImage);
    upsertMeta('property', 'og:url', canonical);
    upsertMeta('property', 'og:image', ogImage);
    upsertMeta('name', 'twitter:image', ogImage);
    upsertCanonical(canonical);
    setAnnouncement(meta.announceLabel);
  }, [location.pathname, site.data]);

  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announcement}
    </div>
  );
}
