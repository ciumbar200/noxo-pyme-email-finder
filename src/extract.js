import { XMLParser } from 'fast-xml-parser';

import {
    canonicalUrl,
    ensureUrl,
    normalizeWhitespace,
    rootDomainFromUrl,
    uniqueStrings,
} from './utils.js';

const EMAIL_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const OBFUSCATED_EMAIL_REGEX = /\b([A-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)| arroba | at )\s*([A-Z0-9.-]+)\s*(?:\[dot\]|\(dot\)| punto | dot )\s*([A-Z]{2,})\b/gi;
const OBFUSCATED_EMAIL_DOMAIN_REGEX = /\b([A-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)| arroba | at )\s*([A-Z0-9.-]+\.[A-Z]{2,})\b/gi;

const PRIORITY_HINTS = [
    { regex: /contact|contacto/i, score: 50, pageType: 'contact' },
    { regex: /aviso-legal|legal|privacy|privacidad|politica/i, score: 40, pageType: 'legal' },
    { regex: /about|nosotros|empresa|equipo/i, score: 30, pageType: 'about' },
    { regex: /servicios|faq|soporte|support/i, score: 15, pageType: 'other' },
];

export function extractEmailsFromHtml({ $, html }) {
    const emails = new Set();
    const text = normalizeWhitespace($.root().text());

    for (const match of html.matchAll(EMAIL_REGEX)) {
        const normalized = normalizeEmail(match[0]);
        if (normalized) emails.add(normalized);
    }

    for (const match of text.matchAll(EMAIL_REGEX)) {
        const normalized = normalizeEmail(match[0]);
        if (normalized) emails.add(normalized);
    }

    for (const match of text.matchAll(OBFUSCATED_EMAIL_REGEX)) {
        const normalized = normalizeEmail(`${match[1]}@${match[2]}.${match[3]}`);
        if (normalized) emails.add(normalized);
    }

    for (const match of text.matchAll(OBFUSCATED_EMAIL_DOMAIN_REGEX)) {
        const normalized = normalizeEmail(`${match[1]}@${match[2]}`);
        if (normalized) emails.add(normalized);
    }

    $('a[href^="mailto:"]').each((_, element) => {
        const href = $(element).attr('href') ?? '';
        const candidate = href.replace(/^mailto:/i, '').split('?')[0];
        const normalized = normalizeEmail(candidate);
        if (normalized) emails.add(normalized);
    });

    $('[data-cfemail]').each((_, element) => {
        const encoded = $(element).attr('data-cfemail');
        const decoded = decodeCloudflareEmail(encoded);
        const normalized = normalizeEmail(decoded);
        if (normalized) emails.add(normalized);
    });

    return [...emails];
}

export function normalizeEmail(candidate) {
    const cleaned = String(candidate ?? '')
        .trim()
        .replace(/^mailto:/i, '')
        .replace(/[),;:]+$/g, '')
        .toLowerCase();

    if (!cleaned) return null;
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleaned)) return null;
    return cleaned;
}

export function getEmailCategory(email, presetConfig) {
    const normalized = normalizeEmail(email);
    if (!normalized) return 'invalid';

    const [localPart, domain] = normalized.split('@');
    if (presetConfig.freeMailDomains.has(domain)) return 'free';

    const localNormalized = localPart.toLowerCase();
    if (presetConfig.roleLocalParts.some((role) => localNormalized === role || localNormalized.startsWith(`${role}.`) || localNormalized.includes(role))) {
        return 'role';
    }

    return 'personal';
}

export function extractCandidateLinks({ $, pageUrl }) {
    const sourceUrl = ensureUrl(pageUrl);
    if (!sourceUrl) return [];
    const host = new URL(sourceUrl).hostname;

    const candidates = [];

    $('a[href]').each((_, element) => {
        const href = $(element).attr('href');
        const text = normalizeWhitespace($(element).text());
        if (!href || /^mailto:|^tel:|^javascript:/i.test(href)) return;

        let absoluteUrl;
        try {
            absoluteUrl = new URL(href, sourceUrl).href;
        } catch {
            return;
        }

        const parsed = new URL(absoluteUrl);
        if (parsed.hostname !== host) return;

        const canonical = canonicalUrl(absoluteUrl);
        if (!canonical) return;

        const scoreInfo = getLinkPriorityScore(`${parsed.pathname} ${text}`);
        if (scoreInfo.score <= 0) return;

        candidates.push({
            url: canonical,
            score: scoreInfo.score,
            pageType: scoreInfo.pageType,
        });
    });

    const deduped = new Map();

    for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
        if (!deduped.has(candidate.url)) deduped.set(candidate.url, candidate);
    }

    return [...deduped.values()];
}

export function extractCompanyName({ $, pageUrl }) {
    const metaSiteName =
        $('meta[property="og:site_name"]').attr('content') ||
        $('meta[name="application-name"]').attr('content');
    if (metaSiteName) return normalizeWhitespace(metaSiteName);

    const h1 = normalizeWhitespace($('h1').first().text());
    if (h1 && h1.length < 80) return h1;

    const title = normalizeWhitespace($('title').text());
    if (title) {
        const split = title.split(/\s[\|\-·]\s/)[0];
        if (split) return split;
    }

    return rootDomainFromUrl(pageUrl);
}

export function extractContactPoints({ $, pageUrl }) {
    const phones = new Set();
    const whatsappLinks = new Set();

    $('a[href^="tel:"]').each((_, element) => {
        const href = $(element).attr('href') ?? '';
        const phone = href.replace(/^tel:/i, '').replace(/[^\d+]/g, '');
        if (phone) phones.add(phone);
    });

    $('a[href*="wa.me"], a[href*="whatsapp"]').each((_, element) => {
        const href = $(element).attr('href');
        const absolute = ensureUrl(href ? new URL(href, pageUrl).href : '');
        if (absolute) whatsappLinks.add(absolute);
    });

    return {
        phones: [...phones],
        whatsappLinks: [...whatsappLinks],
    };
}

export function extractSiteSignals({ $, pageUrl, presetConfig }) {
    const text = normalizeWhitespace($.root().text()).toLowerCase();
    const urlText = String(pageUrl ?? '').toLowerCase();

    const matchedSectors = presetConfig.sectors
        .filter((sector) => sector.keywords.some((keyword) => text.includes(keyword) || urlText.includes(keyword)))
        .map((sector) => sector.id);

    const automationSignals = presetConfig.automationSignals.filter(
        (signal) => text.includes(signal) || urlText.includes(signal),
    );

    return {
        matchedSectorIds: uniqueStrings(matchedSectors),
        automationSignals: uniqueStrings(automationSignals),
        pageType: detectPageType(pageUrl),
    };
}

export function detectPageType(pageUrl) {
    const path = String(pageUrl ?? '').toLowerCase();
    const match = PRIORITY_HINTS.find((hint) => hint.regex.test(path));
    return match?.pageType ?? 'other';
}

export async function discoverSitemapCandidates(baseUrl) {
    const sitemapUrl = new URL('/sitemap.xml', baseUrl).href;
    const urls = await fetchSitemapUrls(sitemapUrl);
    const prioritized = urls
        .map((url) => ({
            url: canonicalUrl(url),
            ...getLinkPriorityScore(url),
        }))
        .filter((entry) => entry.url && entry.score > 0)
        .sort((a, b) => b.score - a.score);

    const deduped = new Map();
    for (const item of prioritized) {
        if (!deduped.has(item.url)) deduped.set(item.url, item);
    }

    return [...deduped.values()];
}

async function fetchSitemapUrls(url, depth = 0) {
    if (depth > 1) return [];

    const response = await fetch(url, {
        headers: {
            'user-agent': 'Mozilla/5.0 (compatible; NoxoPymeEmailFinder/0.1; +https://apify.com)',
        },
    });

    if (!response.ok) return [];

    const xml = await response.text();
    const parser = new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: '',
    });
    const parsed = parser.parse(xml);

    if (parsed.urlset?.url) {
        const urlEntries = Array.isArray(parsed.urlset.url) ? parsed.urlset.url : [parsed.urlset.url];
        return urlEntries
            .map((entry) => entry.loc)
            .filter(Boolean);
    }

    if (parsed.sitemapindex?.sitemap) {
        const sitemapEntries = Array.isArray(parsed.sitemapindex.sitemap)
            ? parsed.sitemapindex.sitemap
            : [parsed.sitemapindex.sitemap];

        const nested = [];
        for (const entry of sitemapEntries.slice(0, 2)) {
            if (!entry.loc) continue;
            nested.push(...(await fetchSitemapUrls(entry.loc, depth + 1)));
        }

        return nested;
    }

    return [];
}

function decodeCloudflareEmail(encoded) {
    if (!encoded || encoded.length < 2) return null;

    try {
        const key = parseInt(encoded.slice(0, 2), 16);
        let decoded = '';

        for (let index = 2; index < encoded.length; index += 2) {
            const byte = parseInt(encoded.slice(index, index + 2), 16) ^ key;
            decoded += String.fromCharCode(byte);
        }

        return decoded;
    } catch {
        return null;
    }
}

function getLinkPriorityScore(text) {
    for (const hint of PRIORITY_HINTS) {
        if (hint.regex.test(text)) {
            return {
                score: hint.score,
                pageType: hint.pageType,
            };
        }
    }

    return {
        score: 0,
        pageType: 'other',
    };
}
