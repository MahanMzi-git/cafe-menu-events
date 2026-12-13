function configuredApiOrigin(apiBaseOverride?: string): string | null {
  const raw = (apiBaseOverride ?? import.meta.env.VITE_API_BASE_URL ?? '').trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/**
 * Resolves static assets against Vite's deployment base while keeping
 * absolute HTTP(S) URLs and future Django `/media/...` URLs intact.
 */
export function assetUrl(path: string, apiBaseOverride?: string): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  if (path.startsWith('/media/')) {
    const origin = configuredApiOrigin(apiBaseOverride);
    return origin ? `${origin}${path}` : path;
  }
  const relativePath = path.replace(/^\/+/, '');
  const base = import.meta.env.BASE_URL;
  return `${base}${relativePath}`;
}
