import { clamp } from './utils.js';

export function buildLeadScore({
    emailCategory,
    hasMx,
    pageType,
    matchedSectorIds,
    automationSignals,
    discoveryQuery,
}) {
    let score = 0;

    if (emailCategory === 'role') score += 35;
    if (emailCategory === 'personal') score += 20;
    if (emailCategory === 'free') score -= 30;

    if (hasMx === true) score += 25;
    if (hasMx === false) score -= 15;

    if (pageType === 'contact') score += 20;
    if (pageType === 'legal') score += 15;
    if (pageType === 'about') score += 8;

    score += Math.min(20, matchedSectorIds.length * 10);
    score += Math.min(10, automationSignals.length * 2);

    if (discoveryQuery) score += 5;

    const finalScore = clamp(score, 0, 100);
    return {
        score: finalScore,
        band: finalScore >= 75 ? 'high' : finalScore >= 50 ? 'medium' : 'low',
    };
}

export function buildConfidenceReason({
    emailCategory,
    hasMx,
    pageType,
    matchedSectorIds,
    automationSignals,
}) {
    const parts = [];

    if (emailCategory === 'role') parts.push('email corporativo de rol');
    if (emailCategory === 'personal') parts.push('email corporativo personal');
    if (hasMx === true) parts.push('dominio con MX');
    if (pageType === 'contact') parts.push('encontrado en pagina de contacto');
    if (pageType === 'legal') parts.push('encontrado en pagina legal');
    if (matchedSectorIds.length) parts.push(`sector detectado: ${matchedSectorIds.join(', ')}`);
    if (automationSignals.length) parts.push(`senales operativas: ${automationSignals.slice(0, 4).join(', ')}`);

    return parts.join(' | ');
}

