import { BACKGROUND } from '../render_shared/manifest.ts';

/**
 * A `data:` URI the player's downloader will take the fast path on.
 *
 * ⚠️ Base64 for the text assets too, not only for the PNGs. The downloader
 * decides a value is a data URI rather than an alias by asking whether it
 * contains a `.` — and a percent-encoded skeleton JSON is full of them, so the
 * un-encoded form would be handed to `XMLHttpRequest` as a URL instead. Base64's
 * alphabet has no `.` in it, so this always lands on the branch that decodes.
 */
export function dataUri(mime: string, body: string | Uint8Array): string {
  const base64 = (typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body)).toString('base64');
  return `data:${mime};base64,${base64}`;
}

/** `#rrggbb` for the player's background, so a preview and `rigc render` agree. */
export function backgroundHex(): string {
  return `#${BACKGROUND.slice(0, 3)
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** The five characters that can end an element or an attribute early. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * JSON for embedding inside a `<script>` element.
 *
 * The escape is on `<` alone and it is enough: an HTML parser ends a script at
 * `</script`, and it cannot see one if no `<` survives. `<` is the same
 * string to a JSON reader, so nothing about the value changes. Page names come
 * out of a file somebody else wrote, which is exactly why this is not optional.
 */
export function embeddedJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
