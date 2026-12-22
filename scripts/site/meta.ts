// Link-preview tags for the GitHub Pages build (S6; SYSTEM §3-1 link-preview row; RISKS K13).
//
// The published address comes from the build variable VITE_SITE_URL (a repository variable in the Pages
// workflow). With it, og:url and og:image are absolute: crawlers are not known to resolve relative addresses,
// and the build's base is './'. Without it the build still succeeds: title, description and type are written,
// and og:url, og:image (with its size) and the large Twitter card are left out rather than written empty or
// relative. og:url never carries ?repo= — every share link gets the same card (GitHub Pages serves one index.html).
import type { HtmlTagDescriptor, Plugin } from 'vite';
import { screenCopy } from '../../src/design/copy';

/** The one preview image, a static PNG in public/ made by `npm run preview-image`. */
export const PREVIEW_IMAGE = { file: 'og-image.png', width: 1200, height: 630 } as const;

/**
 * VITE_SITE_URL as the app address: trimmed, query and hash dropped, path ending in `/`.
 * Null when unset or blank. Throws on anything that is not an absolute http(s) address, so a typo fails the
 * build instead of shipping broken tags.
 */
export function siteAddress(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`VITE_SITE_URL must be an absolute address such as https://<owner>.github.io/<repo>/, got "${value}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`VITE_SITE_URL must use http or https, got "${value}"`);
  url.search = '';
  url.hash = '';
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

/** Head tags for `site` (from siteAddress). Title and description are the English screen copy. */
export function metaTags(site: string | null): HtmlTagDescriptor[] {
  const copy = screenCopy.en;
  const tag = (key: 'name' | 'property', id: string, content: string | number): HtmlTagDescriptor => ({
    tag: 'meta',
    attrs: { [key]: id, content: String(content) },
    injectTo: 'head',
  });
  // The first screen's intro is three paragraphs (S25); the description joins them.
  const intro = copy.intro.join(' ');
  const tags = [
    tag('name', 'description', intro),
    tag('property', 'og:type', 'website'),
    tag('property', 'og:site_name', copy.brand),
    tag('property', 'og:title', copy.headline),
    tag('property', 'og:description', intro),
  ];
  if (site) {
    tags.push(
      tag('property', 'og:url', site),
      tag('property', 'og:image', new URL(PREVIEW_IMAGE.file, site).href),
      tag('property', 'og:image:width', PREVIEW_IMAGE.width),
      tag('property', 'og:image:height', PREVIEW_IMAGE.height),
      tag('name', 'twitter:card', 'summary_large_image'),
    );
  }
  return tags;
}

/** Vite plugin: writes the preview tags into index.html from VITE_SITE_URL (env files or the environment). */
export function siteMeta(): Plugin {
  let site: string | null = null;
  return {
    name: 'metrository-site-meta',
    configResolved(config) {
      site = siteAddress(config.env.VITE_SITE_URL as string | undefined);
    },
    transformIndexHtml: () => metaTags(site),
  };
}
