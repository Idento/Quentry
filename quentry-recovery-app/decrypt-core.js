// Ouverture d'une sauvegarde Quentry (.qb), sans Electron : testée avec node seul, utilisée par crypto-worker.js.
//
// Format (src/crypto.ts de l'appli) : JSON { v, s, n, c, t, i, k }
//   PBKDF2-HMAC-SHA256 (secret en UTF-8, i = 600 000 tours, 64 octets) -> AES-256-CTR (octets 0-31)
//   + HMAC-SHA256 (octets 32-63) sur nonce + chiffré (encrypt-then-MAC). IV CTR = nonce (12 octets) + compteur 0.
'use strict';
const crypto = require('crypto');

const DEFAULT_ITERATIONS = 600000;

function bytesToHex(buffer) {
    return Buffer.from(buffer).toString('hex');
}

// ---------------------------------------------------------------------------
// Ancien mode (sauvegardes « v 2.x » seulement) : reproduit le HMAC JavaScript pur des premières versions, qui
// hachait la chaîne hexadécimale des octets (non standard mais déterministe).
// ---------------------------------------------------------------------------
function hmacSha256Legacy(key, data) {
    const blockSize = 64;
    let keyPrime = key;
    if (key.length > blockSize) {
        keyPrime = crypto.createHash('sha256').update(bytesToHex(key), 'utf8').digest();
    }
    const paddedKey = Buffer.alloc(blockSize);
    keyPrime.copy(paddedKey);
    const ipad = Buffer.alloc(blockSize);
    const opad = Buffer.alloc(blockSize);
    for (let i = 0; i < blockSize; i++) {
        ipad[i] = paddedKey[i] ^ 0x36;
        opad[i] = paddedKey[i] ^ 0x5c;
    }
    const innerHash = crypto.createHash('sha256').update(bytesToHex(Buffer.concat([ipad, data])), 'utf8').digest();
    return crypto.createHash('sha256').update(bytesToHex(Buffer.concat([opad, innerHash])), 'utf8').digest();
}

function pbkdf2Legacy(password, salt, iterations, keyLength, onProgress) {
    const passwordBytes = Buffer.from(password, 'utf-8');
    const hashLength = 32;
    const numBlocks = Math.ceil(keyLength / hashLength);
    const derivedKey = Buffer.alloc(keyLength);
    for (let block = 1; block <= numBlocks; block++) {
        const blockBytes = Buffer.alloc(4);
        blockBytes.writeUInt32BE(block, 0);
        let u = hmacSha256Legacy(passwordBytes, Buffer.concat([salt, blockBytes]));
        const result = Buffer.from(u);
        for (let i = 2; i <= iterations; i++) {
            u = hmacSha256Legacy(passwordBytes, u);
            for (let j = 0; j < result.length; j++) result[j] ^= u[j];
            if (onProgress && i % 5000 === 0) onProgress({ type: 'progress', progress: Math.floor((i / iterations) * 100) });
        }
        result.copy(derivedKey, (block - 1) * hashLength, 0, Math.min(hashLength, keyLength - (block - 1) * hashLength));
    }
    return derivedKey;
}

function aesCtrDecrypt(ciphertext, key, nonce) {
    const iv = Buffer.alloc(16);
    nonce.copy(iv, 0, 0, 12);
    const decipher = crypto.createDecipheriv('aes-256-ctr', key, iv);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function tryDecrypt(secret, salt, nonce, ciphertext, tag, iterations, legacy, onEvent) {
    const derivedKey = legacy
        ? pbkdf2Legacy(secret, salt, iterations, 64, onEvent)
        : crypto.pbkdf2Sync(Buffer.from(secret, 'utf-8'), salt, iterations, 64, 'sha256');
    const encKey = derivedKey.subarray(0, 32);
    const macKey = derivedKey.subarray(32, 64);
    const data = Buffer.concat([nonce, ciphertext]);
    const computed = legacy ? hmacSha256Legacy(macKey, data) : crypto.createHmac('sha256', macKey).update(data).digest();
    if (!tag || computed.length !== tag.length || !crypto.timingSafeEqual(tag, computed)) return null;
    return aesCtrDecrypt(ciphertext, encKey, nonce);
}

// Phrase de sauvegarde ou PIN : d'abord exactement ce qui est tapé (PIN, anciens mots de passe avec majuscules),
// puis la forme simplifiée d'une phrase (NFC, espaces, minuscules). Mêmes règles que src/phraseText.ts de l'appli.
function secretCandidates(secret) {
    const normalized = secret.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    return normalized === secret ? [secret] : [secret, normalized];
}

// L'ancien mode (très lent) n'est essayé que si l'en-tête dit « 2.x » ; sinon une mauvaise phrase échoue tout de suite.
function modesToTry(version) {
    return String(version).startsWith('2.') ? [true, false] : [false];
}

const WRONG = "Ce n'est pas la bonne phrase pour ce fichier. Vérifiez chaque mot et leur ordre, puis réessayez : rien n'est effacé, vous pouvez recommencer autant de fois que nécessaire. Les majuscules et les espaces en trop ne comptent pas. Ancienne sauvegarde ? Tapez votre PIN ou votre mot de passe. Si vous êtes sûr de la phrase, le fichier est peut-être abîmé : essayez une autre copie du fichier .qb.";

// Renvoie { ok: true, data } ou { ok: false, error }. onEvent({type:'status'|'progress', ...}) est facultatif.
function decryptBackup(content, secret, onEvent) {
    const emit = onEvent || (() => {});
    let header;
    let salt;
    let nonce;
    let ciphertext;
    let tag;
    try {
        header = JSON.parse(content);
        salt = Buffer.from(header.s, 'base64');
        nonce = Buffer.from(header.n, 'base64');
        ciphertext = Buffer.from(header.c, 'base64');
        tag = header.t ? Buffer.from(header.t, 'base64') : null;
    } catch {
        return { ok: false, error: 'Ce fichier n\'est pas une sauvegarde Quentry (.qb), ou il est abîmé.' };
    }
    if (!tag || !salt.length || !nonce.length) return { ok: false, error: 'Sauvegarde abîmée : il manque des champs.' };
    const iterations = header.i || DEFAULT_ITERATIONS;
    const version = String(header.v || '2.0');

    let plaintext = null;
    for (const candidate of secretCandidates(secret)) {
        for (const legacy of modesToTry(version)) {
            emit({ type: 'status', message: `Dérivation de la clé (${iterations.toLocaleString('fr-FR')} itérations${legacy ? ', ancien format' : ''})...` });
            plaintext = tryDecrypt(candidate, salt, nonce, ciphertext, tag, iterations, legacy, emit);
            if (plaintext !== null) break;
        }
        if (plaintext !== null) break;
    }
    if (plaintext === null) return { ok: false, error: WRONG };
    emit({ type: 'progress', progress: 100 });
    try {
        const data = JSON.parse(plaintext.toString('utf-8'));
        if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('forme');
        return { ok: true, data };
    } catch {
        return { ok: false, error: 'Données déchiffrées illisibles : fichier abîmé.' };
    }
}

module.exports = { decryptBackup, modesToTry, secretCandidates };
