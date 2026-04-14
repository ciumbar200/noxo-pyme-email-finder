# Noxo PyME Email Finder

Actor de Apify/Crawlee pensado para el nicho que refleja [Noxo IA Empresas](https://www.noxoiaempresas.com/): micro y pymes espanolas que quieren ahorrar tiempo, automatizar tareas repetitivas y mantener control sobre sus datos. La idea no es hacer scraping masivo ni caro, sino encontrar **emails publicos y utiles** de empresas con encaje real.

## Lo que detecta del nicho

La web y sus articulos giran sobre cinco patrones muy claros:

- Pymes espanolas con carga administrativa y mucho trabajo manual.
- Sectores con friccion operativa: despachos, asesorias, clinicas, retail, servicios profesionales, RRHH e industria ligera.
- Casos de uso repetidos: gestion de emails, presupuestos, facturas, citas, seguimiento comercial, reporting e incidencias.
- Sensibilidad alta a privacidad, RGPD y control del dato.
- Necesidad de empezar pequeno, medir rapido y controlar costes.

Con ese encaje, el actor puntua mejor a empresas que:

- Usan emails corporativos publicos.
- Tienen senales de operativa manual o multicanal en la web.
- Estan dentro de los sectores y localidades que mas sentido tienen para este tipo de propuesta.

## Que hace

1. Descubre empresas con un modo barato basado en HTML search, usando Bing como fuente principal y DuckDuckGo como fallback.
2. Deduplica dominios y filtra directorios, redes sociales y agregadores.
3. Hace un crawl corto por dominio: home + contacto/legal/about + sitemap solo si hace falta.
4. Extrae emails publicos desde `mailto:`, HTML visible, texto ofuscado y Cloudflare email obfuscation.
5. Valida sintaxis y MX para quedarse con emails mas solidos.
6. Puntua el lead segun rol del email, sector detectado, tipo de pagina y senales del nicho.

## Por que gasta poco credito en Apify

- Usa `CheerioCrawler`, no navegador.
- Limita paginas por dominio.
- No depende de proxy para el modo base.
- Corta el crawl cuando ya encontro suficientes emails buenos.
- Solo consulta `sitemap.xml` cuando la home no ofrece rutas claras.
- Cachea validaciones MX por dominio.

## Que significa "email valido"

En este repo, "valido" significa:

- El email aparece publicado de forma publica.
- La sintaxis es correcta.
- El dominio del email tiene MX si `validateMx=true`.

No significa garantia del 100% de entrega ni consentimiento comercial. Si lo usas para outreach, hazlo con base legitima, segmentacion razonable y cumplimiento RGPD.

## Estructura

- `.actor/actor.json`: manifest del actor.
- `.actor/input_schema.json`: schema de input para Apify Console.
- `src/main.js`: orquestacion del actor.
- `src/discovery.js`: discovery barato de dominios.
- `src/extract.js`: extraccion de emails, company name y paginas candidatas.
- `src/niche.js`: preset del nicho y generador de queries.
- `src/scoring.js`: scoring del lead.
- `src/validation.js`: validacion MX.
- `examples/input.sample.json`: ejemplo listo para correr.

## Instalacion local

```bash
npm install
CRAWLEE_STORAGE_DIR=./storage npm start
```

Si no hay input cargado en `storage/key_value_stores/default/INPUT.json`, el actor usa un preset pequeno del nicho para demo.

## Ejemplo de input

```json
{
  "preset": "noxo-pymes-es",
  "sectors": [
    "despachos y asesorias",
    "clinicas y centros de salud"
  ],
  "locations": [
    "Murcia",
    "Valencia"
  ],
  "maxDomains": 20,
  "maxPagesPerDomain": 4,
  "maxEmailsPerDomain": 2,
  "preferRoleEmails": true,
  "validateMx": true
}
```

## Salida

Cada item del dataset representa un email encontrado, con campos pensados para priorizar outreach:

- `companyName`
- `domain`
- `email`
- `emailCategory`
- `hasMx`
- `leadScore`
- `leadBand`
- `matchedSectorIds`
- `automationSignals`
- `discoveryQueries`
- `sourceUrls`
- `confidenceReason`

Ademas, el actor guarda en key-value store:

- `REPORT`: resumen del run.
- `DISCOVERY`: dominios descubiertos y query origen.

## Consejo operativo

La forma mas barata de usarlo no es lanzar 100 queries. Es esta:

1. Empieza por 1 sector y 1 provincia.
2. Limita `maxDomains` a 10-20.
3. Mantiene `maxPagesPerDomain` en 3-4.
4. Filtra a cuentas de rol (`preferRoleEmails=true`).
5. Usa luego enriquecimiento manual o CRM solo con los dominios que ya han salido buenos.
