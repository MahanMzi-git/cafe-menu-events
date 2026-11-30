import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('utility-first styling boundary', () => {
  it('keeps component and page layout out of the global stylesheet', () => {
    // Vitest stubs CSS imports, so inspect the authored source directly.
    const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

    expect(css).toContain('@import "tailwindcss" source(none)');
    expect(css).toContain('@theme');
    expect(css).toContain('@layer base');
    expect(css).not.toMatch(/@apply\b|@layer\s+components\b/);
    expect(css).not.toMatch(/(?:^|[}\n])\s*\.[\w-]/);
    expect(css).not.toMatch(/(?:^|[;{])\s*(?:display|position|grid-template[\w-]*|flex[\w-]*|gap|padding[\w-]*|margin[\w-]*)\s*:/);
  });
});
