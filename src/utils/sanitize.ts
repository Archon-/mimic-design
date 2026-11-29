/**
 * Sanitisers for strings that originate from untrusted website content.
 *
 * Artifacts are read by AI agents. Anything a website controls (titles, font family names,
 * custom property names) is reduced to a safe character set and a short length so it cannot
 * carry meaningful instructions or break out of the formats it is embedded in.
 */

const CONTROL_CHARS = new RegExp(
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  '[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069]',
  'g',
);

/** Strip control/bidi characters, collapse whitespace and cap the length. */
export function sanitizeText(value: string, maxLength = 120): string {
  const cleaned = value.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}

const CUSTOM_PROPERTY = /^--[A-Za-z0-9_-]{1,80}$/;

/** Return the custom property name if it is safe, otherwise `null`. */
export function sanitizeCustomPropertyName(name: string): string | null {
  return CUSTOM_PROPERTY.test(name) ? name : null;
}

/** Font family names: letters, digits, space and `-_.'`; quotes removed; max 64 chars. */
export function sanitizeFontFamily(name: string): string | null {
  const unquoted = name.trim().replace(/^["']|["']$/g, '');
  const cleaned = unquoted.replace(/[^\p{L}\p{N} _.'-]/gu, '').trim();
  if (cleaned === '' || cleaned.length > 64) return null;
  return cleaned;
}

/** A slug safe for file names and token names: `[a-z0-9-]`, no leading/trailing hyphen. */
export function slugify(value: string, maxLength = 48): string {
  const slug = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return slug === '' ? 'item' : slug;
}

/** CSS values copied into artifacts: no `url(...)` payloads, no control characters, capped. */
export function sanitizeCssValue(value: string, maxLength = 300): string {
  const noUrls = value.replace(/url\((?:[^()]|\([^()]*\))*\)/gi, 'url(…)');
  return sanitizeText(noUrls, maxLength);
}
