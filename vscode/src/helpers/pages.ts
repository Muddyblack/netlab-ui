import { createHash } from 'node:crypto';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * The page's address under its own loopback name (`<key hash>.localhost`).
 *
 * Every netlab-ui page keeps a few event streams open, and Chromium allows six
 * connections per host: the sidebar and one lab use them all up, and the next
 * tab never loads. With a name of its own, each page has its own six. Chromium
 * resolves `*.localhost` itself. Forwarded non-loopback addresses (a tunnel or
 * a browser-based VS Code) are left alone.
 */
export function ownHost(address: string, key: string): string {
  const url = new URL(address);
  if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname)) return url.href;
  url.hostname = `p${createHash('sha256').update(key).digest('hex').slice(0, 12)}.localhost`;
  return url.href;
}

/** Undo `ownHost` for an address that leaves VS Code: other programs may not resolve the name. */
export function sharedHost(address: string): string {
  const url = new URL(address);
  if (url.hostname.endsWith('.localhost')) url.hostname = '127.0.0.1';
  return url.href;
}
