/**
 * Resolves static assets shipped alongside the viewer bundle (`board.webp`,
 * `locales/<lang>.json`, etc.) relative to the `<script>` tag that loaded the
 * IIFE bundle, falling back to `window.location.href` during local dev.
 */
const capturedScriptBaseUrl =
  typeof document !== 'undefined'
    ? (document.currentScript as HTMLScriptElement | null)?.src || ''
    : '';

export function resolveViewerAssetUrl(relativePath: string): string {
  const cleanPath = relativePath.replace(/^\.?\//, '');
  if (capturedScriptBaseUrl) {
    try {
      return new URL(cleanPath, capturedScriptBaseUrl).href;
    } catch {
      // Fall through to window.location
    }
  }
  if (typeof window !== 'undefined' && window.location?.href) {
    try {
      return new URL(cleanPath, window.location.href).href;
    } catch {
      // Fall through to relative path
    }
  }
  return `./${cleanPath}`;
}
