import test from 'node:test';
import assert from 'node:assert/strict';
import * as cheerio from 'cheerio';

import { extractCandidateLinks, extractEmailsFromHtml, getEmailCategory } from '../src/extract.js';
import { NOXO_PRESET } from '../src/niche.js';

test('extractEmailsFromHtml captura mailto, texto visible y obfuscacion simple', () => {
    const html = `
        <html>
            <body>
                <a href="mailto:comercial@empresa.es">Email</a>
                <p>Tambien puedes escribir a hola [at] empresa.es</p>
            </body>
        </html>
    `;
    const $ = cheerio.load(html);
    const emails = extractEmailsFromHtml({ $, html });

    assert.deepEqual(emails.sort(), ['comercial@empresa.es', 'hola@empresa.es']);
});

test('extractCandidateLinks prioriza contacto y legal dentro del mismo dominio', () => {
    const html = `
        <html>
            <body>
                <a href="/blog">Blog</a>
                <a href="/contacto">Contacto</a>
                <a href="/aviso-legal">Aviso legal</a>
            </body>
        </html>
    `;
    const $ = cheerio.load(html);
    const links = extractCandidateLinks({ $, pageUrl: 'https://empresa.es/' });

    assert.equal(links[0].url, 'https://empresa.es/contacto');
    assert.equal(links[1].url, 'https://empresa.es/aviso-legal');
});

test('getEmailCategory distingue rol, personal y free mail', () => {
    assert.equal(getEmailCategory('ventas@empresa.es', NOXO_PRESET), 'role');
    assert.equal(getEmailCategory('maria@empresa.es', NOXO_PRESET), 'personal');
    assert.equal(getEmailCategory('empresa@gmail.com', NOXO_PRESET), 'free');
});
