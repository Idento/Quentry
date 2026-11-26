// Un seul numéro de version : package.json, écran, README (français et anglais).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf-8');

test('version 2.0.0 partout', () => {
    const v = JSON.parse(read('package.json')).version;
    assert.strictEqual(v, '2.0.0');
    assert.ok(read('renderer/index.html').includes(`v${v}`));
    assert.ok(read('README.md').includes(`Quentry-Recovery-${v}.exe`));
});

test('la page autorise seulement les images de la page et data: (jamais de script)', () => {
    const html = read('renderer/index.html');
    const csp = /Content-Security-Policy"\s+content="([^"]+)"/.exec(html)[1];
    assert.ok(csp.includes("img-src 'self' data:"));
    assert.ok(csp.includes("script-src 'self'"));
    assert.ok(!/unsafe-eval|script-src[^;]*unsafe-inline|http:|https:/.test(csp));
});

test('README : pas de date de sortie inventée, 600 000 itérations', () => {
    for (const f of ['README.md', '../tools/README.md']) {
        assert.ok(!/d[ée]cembre 2026|December 2026/i.test(read(f)), f);
        assert.ok(/600[ , .]?000/.test(read(f)), f);
        assert.ok(!/310[ ,.]?000/.test(read(f)), f);
    }
});
