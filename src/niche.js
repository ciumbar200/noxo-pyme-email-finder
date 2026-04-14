import { slugify, toStringArray, uniqueStrings } from './utils.js';

export const DEFAULT_PRESET = 'noxo-pymes-es';

export const NOXO_PRESET = {
    id: DEFAULT_PRESET,
    roleLocalParts: [
        'admin',
        'administracion',
        'atencion',
        'citas',
        'comercial',
        'compras',
        'contact',
        'contacto',
        'equipo',
        'facturacion',
        'hello',
        'hola',
        'info',
        'pedidos',
        'presupuestos',
        'recepcion',
        'rrhh',
        'sales',
        'soporte',
        'support',
        'ventas',
    ],
    freeMailDomains: new Set([
        'gmail.com',
        'googlemail.com',
        'hotmail.com',
        'hotmail.es',
        'icloud.com',
        'email.com',
        'live.com',
        'mail.com',
        'outlook.com',
        'proton.me',
        'protonmail.com',
        'gmx.com',
        'gmx.es',
        'aol.com',
        'yahoo.com',
        'yahoo.es',
    ]),
    blockedHosts: new Set([
        'bing.com',
        'facebook.com',
        'instagram.com',
        'linkedin.com',
        'x.com',
        'twitter.com',
        'google.com',
        'youtube.com',
        'tiktok.com',
        'yahoo.com',
        'pinterest.com',
        'tripadvisor.com',
        'milanuncios.com',
        'idealista.com',
        'habitaclia.com',
        'paginasamarillas.es',
        'infobel.com',
        'informa.es',
        'empresite.eleconomista.es',
        'axesor.es',
        'kompass.com',
        'crunchbase.com',
        'europages.es',
    ]),
    automationSignals: [
        'crm',
        'cita',
        'citas',
        'cliente',
        'clientes',
        'correo',
        'email',
        'emails',
        'factura',
        'facturas',
        'formulario',
        'incidencia',
        'incidencias',
        'pedido',
        'pedidos',
        'presupuesto',
        'presupuestos',
        'reporting',
        'stock',
        'whatsapp',
    ],
    sectors: [
        {
            id: 'despachos-asesorias',
            label: 'Despachos y asesorias',
            queryTerm: 'asesoria laboral fiscal contable despacho',
            keywords: ['asesoria', 'asesor', 'fiscal', 'laboral', 'contable', 'despacho', 'gestoria'],
        },
        {
            id: 'clinicas-salud',
            label: 'Clinicas y centros de salud',
            queryTerm: 'clinica centro medico fisioterapia dental',
            keywords: ['clinica', 'medico', 'salud', 'fisioterapia', 'dental', 'odontologia', 'paciente'],
        },
        {
            id: 'servicios-profesionales',
            label: 'Servicios profesionales',
            queryTerm: 'consultoria servicios profesionales empresa',
            keywords: ['consultoria', 'consultor', 'servicios profesionales', 'ingenieria', 'abogado', 'arquitecto'],
        },
        {
            id: 'inmobiliaria',
            label: 'Inmobiliaria',
            queryTerm: 'inmobiliaria agencia inmobiliaria',
            keywords: ['inmobiliaria', 'inmueble', 'alquiler', 'venta de pisos', 'propiedad'],
        },
        {
            id: 'retail-ecommerce',
            label: 'Retail y e-commerce',
            queryTerm: 'tienda online ecommerce retail materiales',
            keywords: ['tienda', 'ecommerce', 'e-commerce', 'retail', 'stock', 'catalogo', 'pedido'],
        },
        {
            id: 'industria-ligera',
            label: 'Industria ligera',
            queryTerm: 'fabricacion industrial empresa maquinaria',
            keywords: ['industrial', 'fabricacion', 'maquinaria', 'produccion', 'almacen', 'logistica'],
        },
        {
            id: 'rrhh-formacion',
            label: 'RRHH y formacion',
            queryTerm: 'recursos humanos formacion centro de formacion',
            keywords: ['recursos humanos', 'rrhh', 'seleccion', 'onboarding', 'formacion', 'alumno'],
        },
    ],
    defaultLocations: ['Madrid', 'Valencia', 'Murcia', 'Barcelona', 'Sevilla', 'Malaga'],
};

export function getPresetConfig(preset) {
    if (!preset || preset === DEFAULT_PRESET) return NOXO_PRESET;
    if (preset === 'none') return NOXO_PRESET;
    throw new Error(`Preset no soportado: ${preset}`);
}

export function resolveSectors(presetConfig, sectors = []) {
    const normalizedInput = toStringArray(sectors).map(slugify);
    if (!normalizedInput.length) return presetConfig.sectors;

    return presetConfig.sectors.filter((sector) => {
        const candidates = [
            sector.id,
            slugify(sector.label),
            ...sector.keywords.map(slugify),
        ];

        return normalizedInput.some((item) => candidates.includes(item));
    });
}

export function buildQueries({
    presetConfig,
    searchQueries = [],
    sectors = [],
    locations = [],
    maxSearchQueries = 9,
}) {
    const manualQueries = uniqueStrings(toStringArray(searchQueries));
    if (manualQueries.length) return manualQueries.slice(0, maxSearchQueries);

    const selectedSectors = resolveSectors(presetConfig, sectors);
    const selectedLocations = uniqueStrings(toStringArray(locations)).length
        ? uniqueStrings(toStringArray(locations))
        : presetConfig.defaultLocations.slice(0, 3);

    const queries = [];

    for (const sector of selectedSectors) {
        for (const location of selectedLocations) {
            queries.push(`${sector.queryTerm} ${location} contacto`);
        }
    }

    for (const sector of selectedSectors.slice(0, 3)) {
        queries.push(`${sector.queryTerm} email empresa`);
    }

    return uniqueStrings(queries).slice(0, maxSearchQueries);
}
