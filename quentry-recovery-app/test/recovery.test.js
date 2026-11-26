// Tests de la récupération complète (node --test), sans Electron.
// Fichiers d'essai fabriqués par le vrai code de l'appli : tools/fixtures/ (jest, __tests__/recoveryFixtures.test.ts).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { decryptBackup, modesToTry } = require('../decrypt-core');
const { writeRecoveryFolder, htmlToText, formatLocal } = require('../export');

const FIX = path.join(__dirname, '..', '..', 'tools', 'fixtures');
const PHRASE_TAPEE = '  Clairon  RECYCLER taureau voile officier buvette ';
const expected = JSON.parse(fs.readFileSync(path.join(FIX, 'v21x-expected.json'), 'utf-8'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'quentry-rec-'));
const read = (...p) => fs.readFileSync(path.join(...p), 'utf-8');

function open(file, secret) {
    return decryptBackup(fs.readFileSync(path.join(FIX, file), 'utf-8'), secret);
}

test('v21x-phrase.qb : ouverte avec la phrase tapée (majuscule, espaces en trop), tout est compté', () => {
    const r = open('v21x-phrase.qb', PHRASE_TAPEE);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.data.entries.length, 3);
    assert.strictEqual(r.data.photos.length, 3);
    assert.strictEqual(r.data.templates.length, 1);
    assert.strictEqual(r.data.trash.length, 1);
    assert.strictEqual(r.data.metadata.version, '2.3');
});

test('dossier complet : photos .jpg identiques au base64, liens, texte, corbeille, modèle, index', () => {
    const out = tmp();
    const summary = writeRecoveryFolder(open('v21x-phrase.qb', PHRASE_TAPEE).data, out);
    assert.deepStrictEqual([summary.entries, summary.photos, summary.templates, summary.trash], [3, 3, 1, 1]);
    for (const p of expected.photos) {
        assert.ok(fs.readFileSync(path.join(out, 'photos', p.id + '.jpg')).equals(Buffer.from(p.b64, 'base64')), p.id);
    }
    const files = fs.readdirSync(out);
    const html = files.filter((n) => n.endsWith('.html') && n !== 'index.html');
    const txt = files.filter((n) => n.endsWith('.txt'));
    assert.strictEqual(html.length, 3);
    assert.strictEqual(txt.length, 3);
    const find = (names, needle) => names.map((n) => read(out, n)).find((t) => t.includes(needle));
    assert.match(find(html, 'Balade'), /<img src="photos\/p1abc2def3\.jpg"/);
    assert.ok(!find(html, 'Balade').includes('qp:'));
    assert.match(find(html, 'Deux photos'), /photos\/p3mno6pqr7\.jpg/);
    const courses = find(txt, 'Courses');
    assert.ok(courses.includes('[x] Pain') && courses.includes('[ ] Lait') && courses.includes('Pommes & poires') && courses.includes('- Noix'));
    const balade = find(txt, 'Balade');
    assert.ok(balade.includes('[photo : photos/p1abc2def3.jpg]') && !balade.includes('<'));
    assert.ok(balade.includes('Favorite: yes'));
    const trashHtml = fs.readdirSync(path.join(out, 'corbeille')).filter((n) => n.endsWith('.html'));
    assert.match(read(out, 'corbeille', trashHtml[0]), /<img src="\.\.\/photos\/p1abc2def3\.jpg"/);
    const trashTxt = fs.readdirSync(path.join(out, 'corbeille')).filter((n) => n.endsWith('.txt'));
    assert.ok(read(out, 'corbeille', trashTxt[0]).includes('Deleted: ' + formatLocal('2026-11-20T09:00:00.000Z')));
    assert.deepStrictEqual(fs.readdirSync(path.join(out, 'templates')), ['compte-rendu.html']);
    const index = read(out, 'index.html');
    for (const n of html) assert.ok(index.includes(`href="${n}"`));
    assert.ok(index.includes(`href="corbeille/${trashHtml[0]}"`) && index.includes('href="templates/compte-rendu.html"'));
});

test('v200-pin2580.qb : ancien PIN, 2 notes + 1 modèle, pas de photo', () => {
    const r = open('v200-pin2580.qb', '2580');
    assert.strictEqual(r.ok, true);
    const out = tmp();
    const s = writeRecoveryFolder(r.data, out);
    assert.deepStrictEqual([s.entries, s.templates, s.photos, s.trash], [2, 1, 0, 0]);
    assert.ok(!fs.existsSync(path.join(out, 'photos')));
    assert.strictEqual(fs.readdirSync(out).filter((n) => n.endsWith('.txt')).length, 2);
});

test('mauvaise phrase : échec rapide, message clair, ancien format seulement pour v 2.x', () => {
    const t0 = Date.now();
    const r = open('v21x-phrase.qb', 'une mauvaise phrase de six mots');
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /pas la bonne phrase/);
    assert.match(r.error, /réessayez/);
    assert.match(r.error, /PIN/);
    assert.ok(Date.now() - t0 < 5000);
    assert.deepStrictEqual(modesToTry('3.0'), [false]);
    assert.deepStrictEqual(modesToTry('2.0'), [true, false]);
});

test('htmlToText : paragraphes, listes, cases', () => {
    const html = '<h1>Titre</h1><p>Un &amp; deux</p><ol><li><p>a</p></li><li><p>b</p></li></ol>'
        + '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>fait</p></li></ul><p>a<br>b</p>';
    assert.deepStrictEqual(htmlToText(html).split('\n'), ['Titre', '', 'Un & deux', '', '1. a', '2. b', '', '[x] fait', '', 'a', 'b']);
});

test('sortie identique à celle du script Python (mêmes fichiers, mêmes octets)', (t) => {
    const py = spawnSync('python', ['-I', '-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf-8' });
    if (py.status !== 0 || py.stdout.trim() !== '3') return t.skip('python absent');
    const script = path.join(__dirname, '..', '..', 'tools', 'quentry_recovery.py');
    const driver = 'import sys; sys.path.insert(0, sys.argv[1]); import quentry_recovery as q; q.recover(sys.argv[2], sys.argv[3], sys.argv[4])';
    for (const [file, secret] of [['v21x-phrase.qb', PHRASE_TAPEE], ['v200-pin2580.qb', '2580']]) {
        const outPy = path.join(tmp(), 'py');
        const outJs = path.join(tmp(), 'js');
        const run = spawnSync('python', ['-c', driver, path.dirname(script), path.join(FIX, file), secret, outPy], { encoding: 'utf-8' });
        assert.strictEqual(run.status, 0, run.stderr);
        writeRecoveryFolder(open(file, secret).data, outJs);
        const list = (d, sub = '') => fs.readdirSync(path.join(d, sub), { withFileTypes: true })
            .flatMap((e) => (e.isDirectory() ? list(d, path.join(sub, e.name)) : [path.join(sub, e.name)])).sort();
        assert.deepStrictEqual(list(outJs), list(outPy), file);
        for (const f of list(outJs)) {
            assert.ok(fs.readFileSync(path.join(outJs, f)).equals(fs.readFileSync(path.join(outPy, f))), `${file} : ${f}`);
        }
    }
});

// Entités de tiret dans une note : décodées en vrais caractères (codes écrits en \u dans export.js).
test('entités &ndash; et &mdash; décodées', () => {
    const { htmlToText } = require('../export.js');
    const s = htmlToText('<p>a &ndash; b &mdash; c</p>');
    assert.ok(s.includes('a \u2013 b \u2014 c'), JSON.stringify(s));
});
