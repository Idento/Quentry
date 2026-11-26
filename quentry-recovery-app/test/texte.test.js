// Textes de l'écran (renderer/texte.js) : accords, nom du carnet, aperçu d'une note, résumés.
// Défauts vus à l'essai réel de l'exe du 26/11/2026 : « 1 modèles », « PRIVE » sans accent, titre collé au texte
// dans la liste (« Weekend by the seaLow tide »).
const test = require('node:test');
const assert = require('node:assert');
const T = require('../renderer/texte.js');

test('accord du nombre', () => {
    assert.strictEqual(T.compte(1, 'modèle', 'modèles'), '1 modèle');
    assert.strictEqual(T.compte(4, 'note', 'notes'), '4 notes');
    assert.strictEqual(T.compte(0, 'photo', 'photos'), '0 photo');
});

test('nom du carnet avec son accent', () => {
    assert.strictEqual(T.carnet('prive'), 'privé');
    assert.strictEqual(T.carnet('pro'), 'pro');
    assert.strictEqual(T.carnet(undefined), 'privé');
});

test('aperçu : titre et texte séparés, coupé proprement', () => {
    assert.strictEqual(T.apercu('Doctor\'s appointment\nThursday 3 December, 9:30.'), 'Doctor\'s appointment · Thursday 3 December, 9:30.');
    assert.strictEqual(T.apercu('\n\nSeul titre\n'), 'Seul titre');
    const long = T.apercu('Weekend by the sea\nLow tide at 9, we walked all the way to the arch. Sunset from the beach.');
    assert.ok(long.length <= 61, long);
    assert.ok(long.endsWith('…'), long);
    assert.strictEqual(T.apercu(''), '');
});

test('résumé après ouverture', () => {
    assert.strictEqual(T.resumeOuverture({ notes: 2, modeles: 1, photos: 0, corbeille: 0 }), 'Tout est là : 2 notes et 1 modèle.');
    assert.strictEqual(T.resumeOuverture({ notes: 1, modeles: 0, photos: 0, corbeille: 0 }), 'Tout est là : 1 note.');
});

test('résumés des exports : où sont les fichiers, quoi ouvrir', () => {
    assert.strictEqual(T.resumeDossier({ outDir: String.raw`C:\Users\x\Documents\quentry-recupere-2026-11-26`, entries: 4, photos: 2, templates: 1, trash: 1 }),
        String.raw`C'est fait : 4 notes, 2 photos, 1 modèle et 1 note de la corbeille sont dans le dossier C:\Users\x\Documents\quentry-recupere-2026-11-26, qui vient de s'ouvrir. Double-cliquez sur index.html pour tout lire.`);
    assert.strictEqual(T.resumeJson({ path: String.raw`C:\Users\x\quentry-export.json`, templatesExported: 1, trashExported: 1 }),
        String.raw`Enregistré dans C:\Users\x : quentry-export.json (notes), templates.json (1 modèle) et corbeille.json (1 note). Ce format sert aux outils informatiques ; pour lire vos notes, préférez « Enregistrer notes et photos ».`);
    assert.strictEqual(T.resumeJson({ path: '/home/x/notes.json', templatesExported: 0, trashExported: 0 }),
        "Enregistré dans /home/x : notes.json (notes). Ce format sert aux outils informatiques ; pour lire vos notes, préférez « Enregistrer notes et photos ».");
});

test("résumé après ouverture : liste dans l'ordre des exports", () => {
    assert.strictEqual(T.resumeOuverture({ notes: 4, modeles: 1, photos: 2, corbeille: 1 }),
        'Tout est là : 4 notes, 2 photos, 1 modèle et 1 note dans la corbeille.');
});
