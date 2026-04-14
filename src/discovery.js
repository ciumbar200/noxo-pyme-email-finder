import * as cheerio from 'cheerio';

import { canonicalUrl, ensureUrl, rootDomainFromUrl, toOriginUrl } from './utils.js';

const SEARCH_HEADERS = {
    'accept-language': 'es-ES,es;q=0.9,en;q=0.8',
    'user-agent': 'Mozilla/5.0 (compatible; NoxoPymeEmailFinder/0.1; +https://apify.com)',
};

const BLOCKED_EXTENSIONS = /\.(pdf|jpg|jpeg|png|gif|webp|svg|zip|rar|docx?|xlsx?|pptx?)$/i;

export async function discoverSeeds({
    queries,
    region,
    maxResultsPerQuery,
    maxDomains,
    presetConfig,
    log,
}) {
    const discovered = [];

    for (const query of queries) {
        try {
            let resultUrls = await searchBing({
                query,
                region,
                maxResultsPerQuery,
            });

            if (!resultUrls.length) {
                resultUrls = await searchDuckDuckGo({
                    query,
                    region,
                    maxResultsPerQuery,
                });
            }

            for (const resultUrl of resultUrls) {
                if (!isLikelyBusinessSite(resultUrl, presetConfig)) continue;
                const domain = rootDomainFromUrl(resultUrl);
                const originUrl = toOriginUrl(resultUrl);
                if (!domain || !originUrl) continue;

                discovered.push({
                    domain,
                    query,
                    url: originUrl,
                });
            }
        } catch (error) {
            log.warning(`No se pudo resolver la query "${query}": ${error.message}`);
        }
    }

    const deduped = new Map();
    for (const item of discovered) {
        if (!deduped.has(item.domain)) {
            deduped.set(item.domain, item);
            continue;
        }

        const current = deduped.get(item.domain);
        current.query = current.query || item.query;
    }

    return [...deduped.values()].slice(0, maxDomains);
}

async function searchBing({ query, region, maxResultsPerQuery }) {
    const [countryCode = 'es', languageCode = 'es'] = String(region ?? 'es-es').split('-');
    const params = new URLSearchParams({
        q: query,
        cc: countryCode.toUpperCase(),
        setlang: `${languageCode}-${countryCode.toUpperCase()}`,
    });

    const response = await fetch(`https://www.bing.com/search?${params.toString()}`, {
        headers: SEARCH_HEADERS,
    });

    if (!response.ok) {
        throw new Error(`Bing HTTP ${response.status}`);
    }

    const html = await response.text();
    const $ = cheerio.load(html);
    const urls = [];

    $('li.b_algo h2 a').each((_, element) => {
        const href = $(element).attr('href');
        const normalized = decodeBingUrl(href);
        if (normalized) urls.push(normalized);
    });

    return urls.slice(0, maxResultsPerQuery);
}

async function searchDuckDuckGo({ query, region, maxResultsPerQuery }) {
    const params = new URLSearchParams({
        q: query,
        kl: region,
    });

    const response = await fetch(`https://html.duckduckgo.com/html/?${params.toString()}`, {
        headers: SEARCH_HEADERS,
    });

    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }

    const html = await response.text();
    const $ = cheerio.load(html);
    const urls = [];

    $('a.result__a').each((_, element) => {
        const href = $(element).attr('href');
        const decoded = decodeDuckDuckGoUrl(href);
        if (decoded) urls.push(decoded);
    });

    return urls.slice(0, maxResultsPerQuery);
}

function decodeDuckDuckGoUrl(href) {
    const normalized = ensureUrl(href ? new URL(href, 'https://duckduckgo.com').href : '');
    if (!normalized) return null;

    const parsed = new URL(normalized);
    const uddg = parsed.searchParams.get('uddg');
    if (!uddg) return canonicalUrl(parsed.href);

    try {
        return canonicalUrl(decodeURIComponent(uddg));
    } catch {
        return canonicalUrl(uddg);
    }
}

function decodeBingUrl(href) {
    const normalized = ensureUrl(href);
    if (!normalized) return null;

    const parsed = new URL(normalized);
    const maybeEncoded = parsed.searchParams.get('u') || parsed.searchParams.get('url') || parsed.searchParams.get('ru');

    if (!maybeEncoded) return canonicalUrl(parsed.href);

    const decoded = decodeBingTarget(maybeEncoded);
    return canonicalUrl(decoded ?? parsed.href);
}

function decodeBingTarget(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return null;

    if (/^https?:/i.test(raw)) return raw;

    const payload = raw.replace(/^a1/i, '').replace(/-/g, '+').replace(/_/g, '/');

    try {
        const padded = payload.padEnd(payload.length + ((4 - (payload.length % 4 || 4)) % 4), '=');
        const decoded = Buffer.from(padded, 'base64').toString('utf8');
        return /^https?:/i.test(decoded) ? decoded : null;
    } catch {
        return null;
    }
}

export function isLikelyBusinessSite(url, presetConfig) {
    const href = ensureUrl(url);
    if (!href) return false;

    const parsed = new URL(href);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();

    if (presetConfig.blockedHosts.has(host)) return false;
    if ([...presetConfig.blockedHosts].some((blocked) => host.endsWith(`.${blocked}`))) return false;
    if (host.includes('duckduckgo.com')) return false;
    if (BLOCKED_EXTENSIONS.test(parsed.pathname)) return false;

    return true;
}
