/**
 * Serializes JSON-LD structured data safely for `<script type="application/ld+json">`.
 * Escapes `<`, `>`, and `&` as Unicode sequences so user-controlled strings
 * cannot break out of the `<script>` tag and cause stored XSS.
 */
export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}
