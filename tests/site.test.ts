// S6: GitHub Pages build — base path, link-preview tags from VITE_SITE_URL, the 1200x630 preview image and the
// Actions workflow (PRD R28; SYSTEM §3-1 GitHub Pages and link-preview rows; RISKS K11, K13).
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { imageCopy, screenCopy } from '../src/design/copy';
import { tokens } from '../src/design/tokens';
import { PREVIEW_IMAGE, metaTags, siteAddress } from '../scripts/site/meta';
import { previewSvg } from '../scripts/site/preview';
import viteConfig from '../vite.config';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
const PLACEHOLDER = 'https://example.github.io/metrository/';

/** `property` or `name` → `content` of every meta tag in an HTML string. */
function metaMap(html: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of html.matchAll(/<meta\s+([^>]*?)\/?>/g)) {
    const attrs = Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
    const key = attrs.property ?? attrs.name;
    if (key && attrs.content !== undefined) out.set(key, attrs.content);
  }
  return out;
}

const tagMap = (site: string | null) =>
  new Map(metaTags(site).map((t) => [String(t.attrs?.property ?? t.attrs?.name), String(t.attrs?.content)]));

describe('siteAddress (VITE_SITE_URL)', () => {
  it('is null when the variable is unset or blank', () => {
    expect(siteAddress(undefined)).toBeNull();
    expect(siteAddress('')).toBeNull();
    expect(siteAddress('   ')).toBeNull();
  });

  it('keeps the address and ends the path with a slash', () => {
    expect(siteAddress(PLACEHOLDER)).toBe(PLACEHOLDER);
    expect(siteAddress('https://example.github.io/metrository')).toBe(PLACEHOLDER);
    expect(siteAddress('  https://example.github.io/metrository/  ')).toBe(PLACEHOLDER);
  });

  it('drops a query and a hash, so og:url never carries ?repo= (K13)', () => {
    expect(siteAddress('https://example.github.io/metrository/?repo=a/b#x')).toBe(PLACEHOLDER);
  });

  it('fails the build on an address that is not absolute http(s)', () => {
    expect(() => siteAddress('example.github.io/metrository')).toThrow(/VITE_SITE_URL/);
    expect(() => siteAddress('ftp://example.com/')).toThrow(/VITE_SITE_URL/);
  });
});

describe('metaTags', () => {
  it('writes og:url and an absolute og:image with its size when the site is known', () => {
    const m = tagMap(PLACEHOLDER);
    expect(m.get('og:url')).toBe(PLACEHOLDER);
    expect(m.get('og:image')).toBe(`${PLACEHOLDER}${PREVIEW_IMAGE.file}`);
    expect(m.get('og:image:width')).toBe('1200');
    expect(m.get('og:image:height')).toBe('630');
    expect(m.get('twitter:card')).toBe('summary_large_image');
  });

  it('leaves og:url, og:image and the large card out when the site is unknown', () => {
    const m = tagMap(null);
    for (const k of ['og:url', 'og:image', 'og:image:width', 'og:image:height', 'twitter:card']) expect(m.has(k)).toBe(false);
  });

  it('takes title and description from the English copy, with no Hangul', () => {
    for (const site of [PLACEHOLDER, null]) {
      const m = tagMap(site);
      expect(m.get('og:site_name')).toBe(screenCopy.en.brand);
      expect(m.get('og:title')).toBe(screenCopy.en.headline);
      expect(m.get('og:description')).toBe(screenCopy.en.intro.join(' '));
      expect(m.get('description')).toBe(screenCopy.en.intro.join(' '));
      expect(m.get('og:type')).toBe('website');
      for (const v of m.values()) expect(v).not.toMatch(HANGUL);
    }
  });
});

describe('vite config', () => {
  it('builds with a relative base so the site runs under any Pages path (K11)', () => {
    expect((viteConfig as { base?: string }).base).toBe('./');
  });
});

describe('built index.html', () => {
  async function buildHtml(site: string | undefined): Promise<string> {
    return (await buildSite(site)).html;
  }

  async function buildSite(site: string | undefined): Promise<{ html: string; outDir: string }> {
    const outDir = mkdtempSync(join(tmpdir(), 'metrository-site-'));
    const before = process.env.VITE_SITE_URL;
    if (site === undefined) delete process.env.VITE_SITE_URL;
    else process.env.VITE_SITE_URL = site;
    try {
      await build({ root: ROOT, logLevel: 'silent', build: { outDir, emptyOutDir: true } });
    } finally {
      if (before === undefined) delete process.env.VITE_SITE_URL;
      else process.env.VITE_SITE_URL = before;
    }
    return { html: readFileSync(join(outDir, 'index.html'), 'utf8'), outDir };
  }

  it('with VITE_SITE_URL: absolute og:url and og:image, relative asset paths', async () => {
    const html = await buildHtml('https://example.github.io/metrository');
    const m = metaMap(html);
    expect(m.get('og:url')).toBe(PLACEHOLDER);
    expect(m.get('og:image')).toBe(`${PLACEHOLDER}og-image.png`);
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((r) => r[1]).filter((r) => !r.startsWith('data:'));
    expect(refs.length).toBeGreaterThan(0);
    // Diff DF34: the two icons come from public/ and sit next to index.html; everything else is under assets/.
    for (const r of refs) expect(r).toMatch(/^\.\/(assets\/|favicon\.svg$|apple-touch-icon\.png$)/);
  });

  it('links the favicon and the home-screen icon relative to the Pages path, and copies both (diff DF34)', async () => {
    const { html, outDir } = await buildSite('https://example.github.io/metrository');
    const link = (rel: string) => html.match(new RegExp(`<link rel="${rel}"[^>]*href="([^"]+)"`))?.[1];
    expect(link('icon')).toBe('./favicon.svg');
    expect(html).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\.\/favicon\.svg"/);
    expect(link('apple-touch-icon')).toBe('./apple-touch-icon.png');
    expect(html).not.toContain('data:image/svg+xml');
    for (const f of ['favicon.svg', 'apple-touch-icon.png']) expect(existsSync(join(outDir, f)), f).toBe(true);
    const svg = readFileSync(join(outDir, 'favicon.svg'), 'utf8');
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 256 256"/);
    // iOS masks the corners itself: a 180x180 PNG of colour type 2 (truecolour, no alpha), so every pixel is opaque.
    const png = readFileSync(join(outDir, 'apple-touch-icon.png'));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]]).toEqual([180, 180, 8, 2]);
  });

  it('without VITE_SITE_URL: the build succeeds and has no og:url or og:image', async () => {
    const m = metaMap(await buildHtml(undefined));
    expect(m.has('og:url')).toBe(false);
    expect(m.has('og:image')).toBe(false);
    expect(m.get('og:title')).toBe(screenCopy.en.headline);
  });
});

describe('preview image', () => {
  it('is a 1200x630 PNG in public/', () => {
    const png = readFileSync(join(ROOT, 'public', PREVIEW_IMAGE.file));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it('source SVG: 1200x630, English image copy only, colours from tokens outside the brand mark', () => {
    const svg = previewSvg({});
    expect(svg).toMatch(/viewBox="0 0 1200 630"/);
    const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((t) => t[1]);
    expect(texts).toContain(imageCopy.brand);
    expect(texts).toContain(imageCopy.slogan);
    expect(texts.join('')).not.toMatch(HANGUL);
    const allowed = new Set(
      [tokens.palette.map.night, tokens.palette.nightLines].flatMap((v) => Object.values(v)).map((c) => String(c).toUpperCase()),
    );
    for (const c of svg.match(/#[0-9a-fA-F]{6}\b/g) ?? []) expect(allowed.has(c.toUpperCase())).toBe(true);
  });
});

describe('Pages workflow', () => {
  const yml = readFileSync(join(ROOT, '.github/workflows/pages.yml'), 'utf8');

  it('installs with npm ci, runs the fast suite, builds, then deploys with the official Pages actions', () => {
    const order = ['npm ci', 'npm test', 'npm run build', 'actions/upload-pages-artifact@', 'actions/deploy-pages@'];
    const at = order.map((s) => yml.indexOf(s));
    for (const i of at) expect(i).toBeGreaterThan(-1);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(yml).toMatch(/actions\/configure-pages@/);
    expect(yml).toMatch(/path:\s*\.?\/?dist\b/);
  });

  it('passes VITE_SITE_URL from a repository variable to the build', () => {
    expect(yml).toMatch(/VITE_SITE_URL:\s*\$\{\{\s*vars\.VITE_SITE_URL\s*\}\}/);
  });

  it('has the Pages permissions and names no owner or address', () => {
    expect(yml).toMatch(/pages:\s*write/);
    expect(yml).toMatch(/id-token:\s*write/);
    expect(yml).not.toMatch(/github\.io|https?:\/\//);
  });
});
