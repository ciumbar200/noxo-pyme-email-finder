import { promises as dns } from 'node:dns';

export function isValidEmailSyntax(email) {
    return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(email ?? '').trim());
}

export async function getMxInfo(domain, cache) {
    const normalized = String(domain ?? '').trim().toLowerCase();
    if (!normalized) {
        return {
            hasMx: false,
            exchanges: [],
            error: 'empty-domain',
        };
    }

    if (cache.has(normalized)) return cache.get(normalized);

    let result;
    try {
        const records = await dns.resolveMx(normalized);
        result = {
            hasMx: Array.isArray(records) && records.length > 0,
            exchanges: (records ?? []).map((record) => record.exchange).slice(0, 5),
            error: null,
        };
    } catch (error) {
        result = {
            hasMx: false,
            exchanges: [],
            error: error.code ?? error.message,
        };
    }

    cache.set(normalized, result);
    return result;
}

