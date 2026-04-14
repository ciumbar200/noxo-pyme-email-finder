export function toStringArray(value) {
    if (!Array.isArray(value)) return [];
    return value
        .map((item) => String(item ?? '').trim())
        .filter(Boolean);
}

export function uniqueStrings(values) {
    return [...new Set(values)];
}

export function normalizeWhitespace(text) {
    return String(text ?? '').replace(/\s+/g, ' ').trim();
}

export function ensureUrl(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    try {
        return new URL(raw).href;
    } catch {
        try {
            return new URL(`https://${raw}`).href;
        } catch {
            return null;
        }
    }
}

export function toOriginUrl(value) {
    const href = ensureUrl(value);
    if (!href) return null;
    const url = new URL(href);
    url.hash = '';
    url.search = '';
    url.pathname = '/';
    return url.href;
}

export function canonicalUrl(value) {
    const href = ensureUrl(value);
    if (!href) return null;
    const url = new URL(href);
    url.hash = '';
    if (!url.pathname) url.pathname = '/';
    return url.href;
}

export function rootDomainFromUrl(value) {
    const href = ensureUrl(value);
    if (!href) return null;
    return new URL(href).hostname.replace(/^www\./i, '').toLowerCase();
}

export function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

export function pickTop(items, limit) {
    return items.slice(0, Math.max(limit, 0));
}

export function slugify(text) {
    return String(text ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
}

