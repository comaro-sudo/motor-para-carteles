/** Platform helpers for keyboard shortcut labels (`⌘` on macOS, `Ctrl+` on Windows/Linux). */
export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

/** Formats a primary shortcut label, e.g. `modKey('S')` → `⌘S` on macOS or `Ctrl+S` elsewhere. */
export function modKey(key: string): string {
  return IS_MAC ? `⌘${key}` : `Ctrl+${key}`;
}
