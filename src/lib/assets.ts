/** Resolves a public asset against Vite's configured deployment base. */
export function assetUrl(path: string): string {
  const relativePath = path.replace(/^\/+/, "");
  const base = import.meta.env.BASE_URL;
  return `${base}${relativePath}`;
}
