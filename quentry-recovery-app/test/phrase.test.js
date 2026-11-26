// Phrase de sauvegarde de 6 mots (décision de Maxime du 16/11/2026, au lieu de 5) : l'outil Windows ouvre une
// sauvegarde de l'appli 2.1.0 avec les 6 mots, tapés avec une majuscule et des espaces en trop.
// Lancer : npm test (dans quentry_app_recovery).
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const PHRASE = 'acompte potager ventouse erreur cogner girafe';

function backupWithPhrase(phrase, data) {
    const salt = crypto.randomBytes(32);
    const nonce = crypto.randomBytes(12);
    const key = crypto.pbkdf2Sync(Buffer.from(phrase, 'utf-8'), salt, 1000, 64, 'sha256');
    const iv = Buffer.concat([nonce, Buffer.alloc(4)]);
    const cipher = crypto.createCipheriv('aes-256-ctr', key.subarray(0, 32), iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data), 'utf-8'), cipher.final()]);
    const tag = crypto.createHmac('sha256', key.subarray(32, 64)).update(Buffer.concat([nonce, ciphertext])).digest();
    const b64 = (b) => b.toString('base64');
    return JSON.stringify({ v: '3.0', s: b64(salt), n: b64(nonce), c: b64(ciphertext), t: b64(tag), i: 1000 });
}

function runWorker(content, pin) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(path.join(__dirname, '..', 'crypto-worker.js'), { workerData: { content, pin } });
        worker.on('message', (m) => {
            if (m.type === 'success' || m.type === 'error') {
                resolve(m);
                worker.terminate();
            }
        });
        worker.on('error', reject);
    });
}

test('sauvegarde ouverte avec les 6 mots, majuscule et espaces en trop compris', async () => {
    const content = backupWithPhrase(PHRASE, { entries: [{ id: 'a', content: '<p>Note</p>' }] });
    const result = await runWorker(content, '  Acompte potager  ventouse erreur cogner girafe ');
    assert.strictEqual(result.type, 'success');
    assert.strictEqual(result.entries[0].content, '<p>Note</p>');
});

test('phrase anglaise (appli en anglais) : ouverte, majuscule et espaces en trop compris', async () => {
    const content = backupWithPhrase('abandon zoo ability vessel tragic orbit', { entries: [{ id: 'b', content: '<p>Note</p>' }] });
    const result = await runWorker(content, ' Abandon zoo ability  vessel tragic orbit');
    assert.strictEqual(result.type, 'success');
    assert.strictEqual(result.entries[0].id, 'b');
});

test('5 des 6 mots seulement : refusé', async () => {
    const content = backupWithPhrase(PHRASE, { entries: [] });
    const result = await runWorker(content, 'acompte potager ventouse erreur cogner');
    assert.strictEqual(result.type, 'error');
});
