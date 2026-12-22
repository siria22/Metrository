// S32 sharing from the download dialog (SYSTEM §4-11, PRD R31, AC7-2, AC7-3; OPEN D6, YT-21; RISKS K5).
// - X and Facebook: the documented public share addresses, opened in a new tab. X takes `text`, `url` and `hashtags`,
//   Facebook takes `u` only. Both carry the share link and nothing else: no token, no other state.
// - Device share sheet: `navigator.share` with the poster PNG made ahead (M7 `pngFile`) and kept in the dialog state,
//   so the click calls the sheet without waiting (Web Share with files needs the user gesture). When the browser
//   refuses files (`canShare`), the sheet gets the link alone; without `navigator.share` the button is not drawn.
// - A private repository has no share link (`shareLink` is null): none of this is drawn or built for it.
import type { ScreenCopy } from '../design/copy';
import type { Store } from './actions';
import type { AppState, DialogState, MapView } from './state';

export const X_INTENT = 'https://x.com/intent/tweet';
export const FACEBOOK_SHARER = 'https://www.facebook.com/sharer/sharer.php';
/** The one hashtag of the X post (OPEN D6). */
export const SHARE_HASHTAG = 'Metrository';

/** The X post address: the share text in the screen language, the share link and the hashtag (OPEN D6). */
export function xShareUrl(link: string, text: string): string {
  return `${X_INTENT}?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}&hashtags=${SHARE_HASHTAG}`;
}

/** The Facebook share address: the share link alone, Facebook drops any text given with it (RISKS K5). */
export function facebookShareUrl(link: string): string {
  return `${FACEBOOK_SHARER}?u=${encodeURIComponent(link)}`;
}

/** The text of the X post and the share sheet: `owner/repo` in the screen language's sentence (OPEN D6). */
export function shareText(view: MapView, c: ScreenCopy): string {
  return c.download.shareText(`${view.owner}/${view.name}`);
}

/** SYSTEM §1 SharePayload: what the share sheet sends. `file` is the poster PNG, only with the poster on. */
export interface SharePayload {
  link: string;
  text: string;
  file: File | null;
}

/**
 * The payload of the dialog's current image `art`, or null for a private repository (no link). The file is the one
 * made for this very image; the map alone carries none.
 */
export function sharePayload(view: MapView, dialog: DialogState, link: string | null, art: string, c: ScreenCopy): SharePayload | null {
  if (link === null || view.isPrivate) return null;
  const made = dialog.shareFile;
  const file = dialog.poster && made && made.art === art && !made.busy ? made.file : null;
  return { link, text: shareText(view, c), file };
}

/**
 * 「다른 앱으로 공유」 can be pressed: the map alone needs no file, the poster waits until its PNG is made (or could not
 * be, then the sheet gets the link alone) (SYSTEM §4-11 「파일이 준비되기 전에는 버튼을 잠근다」).
 */
export function deviceShareReady(dialog: DialogState, art: string): boolean {
  if (!dialog.poster) return true;
  const made = dialog.shareFile;
  return !!made && made.art === art && !made.busy;
}

/**
 * The poster image to make the share PNG of now, or null (OPEN YT-21): the dialog is open on a public map with the
 * poster on, the last commit date has been read (it is on the poster), and no PNG is made or being made for this
 * image. `artOf` gives the dialog's current SVG; it is asked only when the rest holds.
 */
export function shareFileWanted(s: AppState, link: string | null, artOf: () => string): string | null {
  const d = s.dialog;
  if (!s.view || !d || link === null || s.view.isPrivate || !d.poster || d.lastCommit === undefined) return null;
  const art = artOf();
  return d.shareFile?.art === art ? null : art;
}

/** The PNG of `art` is being made. It lands only on the same map with the dialog open. */
export function shareFileStarted(s: AppState, view: MapView, art: string): AppState {
  return s.view === view && s.dialog ? { ...s, dialog: { ...s.dialog, shareFile: { art, busy: true, file: null } } } : s;
}

/** The PNG of `art` is made (or null when it failed). An answer for another image or a closed dialog is dropped. */
export function shareFileMade(s: AppState, view: MapView, art: string, file: File | null): AppState {
  return s.view === view && s.dialog?.shareFile?.art === art ? { ...s, dialog: { ...s.dialog, shareFile: { art, busy: false, file } } } : s;
}

/**
 * Makes the share PNG of `art` ahead of the click (M7 `pngFile` in `make`). A failure leaves no file, so the sheet
 * shares the link alone. Returns what was thrown, or null.
 */
export async function prepareShareFile(store: Store, view: MapView, art: string, make: (svg: string) => Promise<File>): Promise<unknown> {
  store.set(shareFileStarted(store.get(), view, art));
  let file: File | null = null;
  let error: unknown = null;
  try {
    file = await make(art);
  } catch (e) {
    error = e;
  }
  store.set(shareFileMade(store.get(), view, art, file));
  return error;
}

/** The part of `navigator` the share sheet uses; tests pass fakes. */
export interface ShareNavigator {
  share?(data: ShareData): Promise<void>;
  canShare?(data?: ShareData): boolean;
}

/** What the sheet gets: title, text and link, with the poster PNG only when the browser takes that file. */
export function shareData(p: SharePayload, title: string, nav: ShareNavigator): ShareData {
  const data: ShareData = { title, text: p.text, url: p.link };
  if (p.file && nav.canShare?.({ files: [p.file] })) data.files = [p.file];
  return data;
}

/**
 * Opens the device share sheet at once, inside the click: nothing is awaited before `share`, so the user activation
 * is still there (RISKS K5). A cancelled or refused sheet ends quietly. Null when the browser has no share sheet.
 */
export function shareToDevice(nav: ShareNavigator, p: SharePayload, title: string): Promise<void> | null {
  if (typeof nav.share !== 'function') return null;
  return nav.share(shareData(p, title, nav)).catch(() => undefined);
}
