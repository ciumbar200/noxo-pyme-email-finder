import { Actor } from 'apify';
import { CheerioCrawler, log } from 'crawlee';

import { discoverSeeds } from './discovery.js';
import {
    detectPageType,
    discoverSitemapCandidates,
    extractCandidateLinks,
    extractCompanyName,
    extractContactPoints,
    extractEmailsFromHtml,
    extractSiteSignals,
    getEmailCategory,
} from './extract.js';
import { buildQueries, getPresetConfig } from './niche.js';
import { buildConfidenceReason, buildLeadScore } from './scoring.js';
import { getMxInfo, isValidEmailSyntax } from './validation.js';
import {
    canonicalUrl,
    ensureUrl,
    normalizeWhitespace,
    rootDomainFromUrl,
    toOriginUrl,
    toStringArray,
    uniqueStrings,
} from './utils.js';

const DEFAULT_INPUT = {
    preset: 'noxo-pymes-es',
    searchQueries: [],
    sectors: ['despachos y asesorias', 'clinicas y centros de salud', 'servicios profesionales'],
    locations: ['Madrid', 'Valencia', 'Murcia'],
    startUrls: [],
    companyDomains: [],
    searchRegion: 'es-es',
    maxSearchQueries: 9,
    maxResultsPerQuery: 8,
    maxDomains: 30,
    maxPagesPerDomain: 4,
    maxEmailsPerDomain: 3,
    maxConcurrency: 10,
    includeGenericFreeMail: false,
    preferRoleEmails: true,
    validateMx: true,
    useSitemaps: true,
};

const FALLBACK_PATHS = [
    '/contacto',
    '/contact',
    '/nosotros',
    '/empresa',
    '/equipo',
    '/aviso-legal',
    '/legal',
];

await Actor.init();

async function main() {
    const input = normalizeInput((await Actor.getInput()) ?? {});
    const presetConfig = getPresetConfig(input.preset);
    const queries = buildQueries({
        presetConfig,
        searchQueries: input.searchQueries,
        sectors: input.sectors,
        locations: input.locations,
        maxSearchQueries: input.maxSearchQueries,
    });
    log.info(`Queries activas: ${queries.length}`);

    const directSeeds = buildDirectSeeds(input);
    const discoveredSeeds = await discoverSeeds({
        queries,
        region: input.searchRegion,
        maxResultsPerQuery: input.maxResultsPerQuery,
        maxDomains: input.maxDomains,
        presetConfig,
        log,
    });

    const combinedSeeds = mergeSeeds({
        directSeeds,
        discoveredSeeds,
        maxDomains: input.maxDomains,
    });

    if (!combinedSeeds.length) {
        log.warning('No hay seeds validos. Revisa el input.');
        await Actor.setValue('REPORT', {
            ok: false,
            reason: 'no-seeds',
            input,
        });
        return;
    }

    log.info(`Seeds preparados: ${combinedSeeds.length} dominios`);

    const requestQueue = await Actor.openRequestQueue();
    const domainState = new Map();
    const mxCache = new Map();

    for (const seed of combinedSeeds) {
        const state = getOrCreateDomainState(domainState, seed.domain);
        state.discoveryQueries = uniqueStrings([...state.discoveryQueries, seed.query].filter(Boolean));
        state.queued.add(seed.url);

        await requestQueue.addRequest({
            url: seed.url,
            uniqueKey: seed.url,
            userData: {
                domain: seed.domain,
                pageType: 'home',
                discoveryQuery: seed.query ?? null,
                depth: 0,
            },
        });
    }

    const crawler = new CheerioCrawler({
        requestQueue,
        maxConcurrency: input.maxConcurrency,
        maxRequestsPerCrawl: input.maxDomains * input.maxPagesPerDomain,
        maxRequestRetries: 1,
        useSessionPool: false,
        requestHandlerTimeoutSecs: 45,
        async requestHandler({ request, $, body, log: crawlLog }) {
            const currentUrl = canonicalUrl(request.loadedUrl ?? request.url);
            const domain = request.userData.domain ?? rootDomainFromUrl(currentUrl);
            const state = getOrCreateDomainState(domainState, domain);

            state.queued.delete(currentUrl);
            state.visited.add(currentUrl);

            if (!state.companyName) {
                state.companyName = extractCompanyName({ $, pageUrl: currentUrl });
            }

            const html = String(body ?? '');
            const pageType = request.userData.pageType ?? detectPageType(currentUrl);
            const discoveryQuery = request.userData.discoveryQuery ?? null;
            const siteSignals = extractSiteSignals({ $, pageUrl: currentUrl, presetConfig });
            const contactPoints = extractContactPoints({ $, pageUrl: currentUrl });

            state.discoveryQueries = uniqueStrings([...state.discoveryQueries, discoveryQuery].filter(Boolean));
            state.matchedSectorIds = uniqueStrings([...state.matchedSectorIds, ...siteSignals.matchedSectorIds]);
            state.automationSignals = uniqueStrings([...state.automationSignals, ...siteSignals.automationSignals]);
            state.phones = uniqueStrings([...state.phones, ...contactPoints.phones]);
            state.whatsappLinks = uniqueStrings([...state.whatsappLinks, ...contactPoints.whatsappLinks]);

            const emails = extractEmailsFromHtml({ $, html });
            for (const email of emails) {
                if (!isValidEmailSyntax(email)) continue;

                const emailCategory = getEmailCategory(email, presetConfig);
                if (!input.includeGenericFreeMail && emailCategory === 'free') continue;

                const emailDomain = email.split('@')[1];
                const mxInfo = input.validateMx
                    ? await getMxInfo(emailDomain, mxCache)
                    : { hasMx: null, exchanges: [], error: null };

                if (input.validateMx && mxInfo.hasMx === false) continue;

                const leadScore = buildLeadScore({
                    emailCategory,
                    hasMx: mxInfo.hasMx,
                    pageType,
                    matchedSectorIds: state.matchedSectorIds,
                    automationSignals: state.automationSignals,
                    discoveryQuery,
                });

                upsertEmail(state, email, {
                    companyName: state.companyName,
                    domain,
                    email,
                    emailCategory,
                    hasMx: mxInfo.hasMx,
                    mxHosts: mxInfo.exchanges,
                    mxError: mxInfo.error,
                    sourceUrls: [currentUrl],
                    pageTypes: [pageType],
                    matchedSectorIds: state.matchedSectorIds,
                    automationSignals: state.automationSignals,
                    discoveryQueries: state.discoveryQueries,
                    phones: state.phones,
                    whatsappLinks: state.whatsappLinks,
                    leadScore: leadScore.score,
                    leadBand: leadScore.band,
                    confidenceReason: buildConfidenceReason({
                        emailCategory,
                        hasMx: mxInfo.hasMx,
                        pageType,
                        matchedSectorIds: state.matchedSectorIds,
                        automationSignals: state.automationSignals,
                    }),
                });
            }

            if (shouldStopForDomain(state, input)) return;

            const remainingSlots = input.maxPagesPerDomain - (state.visited.size + state.queued.size);
            if (remainingSlots <= 0) return;

            const candidates = extractCandidateLinks({ $, pageUrl: currentUrl })
                .filter((candidate) => !state.visited.has(candidate.url) && !state.queued.has(candidate.url))
                .slice(0, remainingSlots);

            if (!candidates.length && request.userData.depth === 0) {
                const fallbackCandidates = buildFallbackCandidates(currentUrl)
                    .filter((url) => !state.visited.has(url) && !state.queued.has(url))
                    .map((url) => ({
                        url,
                        pageType: detectPageType(url),
                    }))
                    .slice(0, remainingSlots);

                candidates.push(...fallbackCandidates);
            }

            if (!candidates.length && input.useSitemaps && request.userData.depth === 0 && !state.usedSitemap) {
                state.usedSitemap = true;
                try {
                    const sitemapCandidates = await discoverSitemapCandidates(currentUrl);
                    for (const candidate of sitemapCandidates) {
                        if (candidates.length >= remainingSlots) break;
                        if (state.visited.has(candidate.url) || state.queued.has(candidate.url)) continue;
                        candidates.push(candidate);
                    }
                } catch (error) {
                    crawlLog.debug(`Sin sitemap util para ${domain}: ${error.message}`);
                }
            }

            for (const candidate of candidates.slice(0, remainingSlots)) {
                state.queued.add(candidate.url);
                await requestQueue.addRequest({
                    url: candidate.url,
                    uniqueKey: candidate.url,
                    userData: {
                        domain,
                        pageType: candidate.pageType ?? detectPageType(candidate.url),
                        discoveryQuery,
                        depth: (request.userData.depth ?? 0) + 1,
                    },
                });
            }
        },
        async failedRequestHandler({ request, error }) {
            log.warning(`Fallo en ${request.url}: ${error.message}`);
        },
    });

    await crawler.run();

    const outputRows = [];
    for (const state of domainState.values()) {
        const emails = [...state.emails.values()]
            .sort((left, right) => right.leadScore - left.leadScore)
            .slice(0, input.maxEmailsPerDomain);

        for (const lead of emails) {
            outputRows.push({
                companyName: lead.companyName ?? state.companyName ?? state.domain,
                domain: lead.domain,
                email: lead.email,
                emailCategory: lead.emailCategory,
                hasMx: lead.hasMx,
                mxHosts: lead.mxHosts,
                matchedSectorIds: uniqueStrings(lead.matchedSectorIds),
                automationSignals: uniqueStrings(lead.automationSignals),
                discoveryQueries: uniqueStrings(lead.discoveryQueries),
                leadScore: lead.leadScore,
                leadBand: lead.leadBand,
                confidenceReason: lead.confidenceReason,
                sourceUrls: uniqueStrings(lead.sourceUrls),
                pageTypes: uniqueStrings(lead.pageTypes),
                phones: uniqueStrings(lead.phones),
                whatsappLinks: uniqueStrings(lead.whatsappLinks),
            });
        }
    }

    if (outputRows.length) {
        await Actor.pushData(outputRows);
    }

    const report = {
        ok: true,
        queries,
        seeds: combinedSeeds.length,
        domainsVisited: [...domainState.values()].filter((state) => state.visited.size > 0).length,
        emailsFound: outputRows.length,
        domainsWithEmails: [...domainState.values()].filter((state) => state.emails.size > 0).length,
        config: input,
    };

    await Actor.setValue('REPORT', report);
    await Actor.setValue('DISCOVERY', discoveredSeeds);

    log.info(`Run completado. Emails encontrados: ${outputRows.length}`);
}

try {
    await main();
} finally {
    await Actor.exit();
}

function normalizeInput(rawInput) {
    const input = { ...DEFAULT_INPUT, ...(rawInput ?? {}) };

    return {
        ...input,
        searchQueries: toStringArray(input.searchQueries),
        sectors: toStringArray(input.sectors),
        locations: toStringArray(input.locations),
        startUrls: toStringArray(input.startUrls),
        companyDomains: toStringArray(input.companyDomains),
        maxSearchQueries: Number(input.maxSearchQueries ?? DEFAULT_INPUT.maxSearchQueries),
        maxResultsPerQuery: Number(input.maxResultsPerQuery ?? DEFAULT_INPUT.maxResultsPerQuery),
        maxDomains: Number(input.maxDomains ?? DEFAULT_INPUT.maxDomains),
        maxPagesPerDomain: Number(input.maxPagesPerDomain ?? DEFAULT_INPUT.maxPagesPerDomain),
        maxEmailsPerDomain: Number(input.maxEmailsPerDomain ?? DEFAULT_INPUT.maxEmailsPerDomain),
        maxConcurrency: Number(input.maxConcurrency ?? DEFAULT_INPUT.maxConcurrency),
        includeGenericFreeMail: Boolean(input.includeGenericFreeMail),
        preferRoleEmails: input.preferRoleEmails !== false,
        validateMx: input.validateMx !== false,
        useSitemaps: input.useSitemaps !== false,
    };
}

function buildDirectSeeds(input) {
    const seeds = [];

    for (const url of input.startUrls) {
        const normalized = canonicalUrl(url);
        const domain = rootDomainFromUrl(normalized);
        if (!normalized || !domain) continue;
        seeds.push({
            domain,
            query: null,
            url: normalized,
        });
    }

    for (const domainInput of input.companyDomains) {
        const normalized = toOriginUrl(domainInput);
        const domain = rootDomainFromUrl(normalized);
        if (!normalized || !domain) continue;
        seeds.push({
            domain,
            query: null,
            url: normalized,
        });
    }

    return seeds;
}

function mergeSeeds({ directSeeds, discoveredSeeds, maxDomains }) {
    const merged = new Map();

    for (const seed of [...directSeeds, ...discoveredSeeds]) {
        if (!seed?.domain || !seed?.url) continue;
        if (!merged.has(seed.domain)) merged.set(seed.domain, seed);
    }

    return [...merged.values()].slice(0, maxDomains);
}

function getOrCreateDomainState(domainState, domain) {
    if (!domainState.has(domain)) {
        domainState.set(domain, {
            domain,
            companyName: null,
            emails: new Map(),
            visited: new Set(),
            queued: new Set(),
            matchedSectorIds: [],
            automationSignals: [],
            discoveryQueries: [],
            phones: [],
            whatsappLinks: [],
            usedSitemap: false,
        });
    }

    return domainState.get(domain);
}

function shouldStopForDomain(state, input) {
    if (!state.emails.size) return false;
    if (state.emails.size >= input.maxEmailsPerDomain) return true;

    if (input.preferRoleEmails) {
        const hasRole = [...state.emails.values()].some((email) => email.emailCategory === 'role');
        if (hasRole && state.emails.size >= 2) return true;
    }

    return false;
}

function buildFallbackCandidates(pageUrl) {
    const base = ensureUrl(pageUrl);
    if (!base) return [];
    return FALLBACK_PATHS.map((path) => new URL(path, base).href);
}

function upsertEmail(state, email, nextValue) {
    if (!state.emails.has(email)) {
        state.emails.set(email, nextValue);
        return;
    }

    const current = state.emails.get(email);
    current.sourceUrls = uniqueStrings([...current.sourceUrls, ...nextValue.sourceUrls]);
    current.pageTypes = uniqueStrings([...current.pageTypes, ...nextValue.pageTypes]);
    current.discoveryQueries = uniqueStrings([...current.discoveryQueries, ...nextValue.discoveryQueries]);
    current.matchedSectorIds = uniqueStrings([...current.matchedSectorIds, ...nextValue.matchedSectorIds]);
    current.automationSignals = uniqueStrings([...current.automationSignals, ...nextValue.automationSignals]);
    current.phones = uniqueStrings([...current.phones, ...nextValue.phones]);
    current.whatsappLinks = uniqueStrings([...current.whatsappLinks, ...nextValue.whatsappLinks]);

    if (nextValue.leadScore > current.leadScore) {
        current.leadScore = nextValue.leadScore;
        current.leadBand = nextValue.leadBand;
        current.confidenceReason = nextValue.confidenceReason;
        current.hasMx = nextValue.hasMx;
        current.mxHosts = nextValue.mxHosts;
        current.mxError = nextValue.mxError;
        current.pageTypes = uniqueStrings([...current.pageTypes, ...nextValue.pageTypes]);
    }
}
