#!/usr/bin/env python3
"""
Quentry Backup Recovery Script (Open Source)
Version 2.0.0

Opens a Quentry backup (.qb, made by Quentry 2.0 or 2.1) and writes everything it
contains to a folder you can read without the app:
    - notes     : one .txt (readable text) and one .html (with the photos) per note
    - photos    : photos/<id>.jpg
    - templates : your own note templates
    - corbeille : notes deleted less than 30 days before the backup, with their photos
    - index.html at the root lists everything

Backup file format (.qb, JSON): v ("3.0"), s (salt), n (nonce), c (ciphertext), t (HMAC),
i (PBKDF2 iterations, 600,000), k ("phrase" when protected by the 6-word phrase).
PBKDF2-HMAC-SHA256 (secret as UTF-8, 64 bytes) -> AES-256-CTR (key 0-31) + HMAC-SHA256
(key 32-63) over nonce + ciphertext (encrypt-then-MAC).

Requirements:
    - Python 3.7+
    - pycryptodome (pip install pycryptodome) is recommended: without it the script
      still works with a built-in pure-Python AES, only slower on backups with many photos.

Usage:
    python quentry_recovery.py backup.qb [output_folder]

    You will be asked for the 6-word backup phrase (or the PIN / password of an older backup).

License: MIT
"""

import base64
import hashlib
import hmac
import html as html_lib
import json
import os
import re
import sys
import unicodedata
from datetime import datetime, timezone
from getpass import getpass
from typing import List, Optional

SCRIPT_VERSION = '2.0.0'

# A Windows console or a redirected output may not know « ✓ » or accents: replace them
# instead of stopping the recovery halfway.
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(errors='replace')

try:
    from Crypto.Cipher import AES  # type: ignore
    HAVE_PYCRYPTODOME = True
except ImportError:
    AES = None
    HAVE_PYCRYPTODOME = False


# Constants - must match the app's implementation
PBKDF2_ITERATIONS = 600000  # Default for 2.1.x, older backups store their own value
KEY_LENGTH = 32  # 256 bits
NONCE_LENGTH = 12  # 96 bits

PHOTO_ID = re.compile(r'^[a-z0-9]{8,40}$')
PHOTO_TAG = re.compile(r'<img\b[^>]*\bsrc="qp:([^"]*)"[^>]*>', re.IGNORECASE)


class RecoveryError(Exception):
    """A problem the user can understand (wrong phrase, damaged file...)."""


def pbkdf2_derive(password: str, salt: bytes, iterations: int = PBKDF2_ITERATIONS) -> bytes:
    """
    Standard PBKDF2-HMAC-SHA256 (hashlib, OpenSSL speed).
    Returns 64 bytes: 32 for encryption, 32 for MAC.
    """
    return hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt, iterations, 64)


def hmac_sha256(key: bytes, data: bytes) -> bytes:
    """Standard HMAC-SHA256 over raw bytes."""
    return hmac.new(key, data, hashlib.sha256).digest()


# ============================================================================
# LEGACY MODE : reproduces the pure-JS implementation exactly
#
# Only backups whose header says v "2.x" can need it (apps from before the
# move to OpenSSL). That function takes a STRING and hashes its UTF-8 byte
# representation, so the JS code passed bytesToHex(data) and ended up hashing
# the hex-string of the bytes rather than the bytes themselves. The result is
# a non-standard HMAC, and PBKDF2 built on top of it inherits the same property.
# It is very slow in pure Python: it is tried only for v "2.x" files.
# ============================================================================

def hmac_sha256_legacy(key: bytes, data: bytes) -> bytes:
    """Reproduces pure-JS HMAC-SHA256 that hashed the hex-string of bytes."""
    block_size = 64

    key_prime = key
    if len(key) > block_size:
        key_prime = hashlib.sha256(key.hex().encode('utf-8')).digest()

    padded = bytearray(block_size)
    padded[:len(key_prime)] = key_prime

    ipad = bytes(b ^ 0x36 for b in padded)
    opad = bytes(b ^ 0x5c for b in padded)

    inner_hash = hashlib.sha256((ipad + data).hex().encode('utf-8')).digest()
    return hashlib.sha256((opad + inner_hash).hex().encode('utf-8')).digest()


def pbkdf2_derive_legacy(password: str, salt: bytes, iterations: int) -> bytes:
    """Reproduces pure-JS PBKDF2 built on top of the legacy HMAC."""
    password_bytes = password.encode('utf-8')
    hash_length = 32
    key_length = 64
    num_blocks = (key_length + hash_length - 1) // hash_length

    derived = bytearray(key_length)

    for block_index in range(1, num_blocks + 1):
        block_bytes = block_index.to_bytes(4, 'big')
        u = hmac_sha256_legacy(password_bytes, salt + block_bytes)
        result = bytearray(u)

        for _ in range(2, iterations + 1):
            u = hmac_sha256_legacy(password_bytes, u)
            for j in range(len(result)):
                result[j] ^= u[j]

        offset = (block_index - 1) * hash_length
        length = min(hash_length, key_length - offset)
        derived[offset:offset + length] = result[:length]

    return bytes(derived)


# ============================================================================
# AES-256-CTR. pycryptodome when installed; otherwise a pure-Python AES
# (table-driven, checked against the FIPS-197 test vector in the tests).
# ============================================================================

def _build_aes_tables():
    sbox = [0] * 256
    p = q = 1
    while True:
        p = p ^ ((p << 1) & 0xFF) ^ (0x1B if p & 0x80 else 0)           # p * 3
        q ^= (q << 1) & 0xFF
        q ^= (q << 2) & 0xFF
        q ^= (q << 4) & 0xFF
        if q & 0x80:
            q ^= 0x09                                                    # q / 3

        def rotl8(x, n):
            return ((x << n) | (x >> (8 - n))) & 0xFF
        sbox[p] = q ^ rotl8(q, 1) ^ rotl8(q, 2) ^ rotl8(q, 3) ^ rotl8(q, 4) ^ 0x63
        if p == 1:
            break
    sbox[0] = 0x63
    t0 = []
    for x in range(256):
        s = sbox[x]
        s2 = ((s << 1) ^ (0x1B if s & 0x80 else 0)) & 0xFF
        t0.append((s2 << 24) | (s << 16) | (s << 8) | (s2 ^ s))
    ror = lambda w, n: ((w >> n) | (w << (32 - n))) & 0xFFFFFFFF
    t1 = [ror(w, 8) for w in t0]
    t2 = [ror(w, 16) for w in t0]
    t3 = [ror(w, 24) for w in t0]
    return sbox, t0, t1, t2, t3


_SBOX, _T0, _T1, _T2, _T3 = _build_aes_tables()


def _expand_key_256(key: bytes) -> List[int]:
    w = [int.from_bytes(key[4 * i:4 * i + 4], 'big') for i in range(8)]
    rcon = 1
    for i in range(8, 60):
        t = w[i - 1]
        if i % 8 == 0:
            t = ((t << 8) | (t >> 24)) & 0xFFFFFFFF
            t = (_SBOX[t >> 24] << 24) | (_SBOX[(t >> 16) & 255] << 16) | (_SBOX[(t >> 8) & 255] << 8) | _SBOX[t & 255]
            t ^= rcon << 24
            rcon = ((rcon << 1) ^ (0x1B if rcon & 0x80 else 0)) & 0xFF
        elif i % 8 == 4:
            t = (_SBOX[t >> 24] << 24) | (_SBOX[(t >> 16) & 255] << 16) | (_SBOX[(t >> 8) & 255] << 8) | _SBOX[t & 255]
        w.append(w[i - 8] ^ t)
    return w


def _encrypt_words(rk: List[int], block: int) -> int:
    s0 = (block >> 96) ^ rk[0]
    s1 = ((block >> 64) & 0xFFFFFFFF) ^ rk[1]
    s2 = ((block >> 32) & 0xFFFFFFFF) ^ rk[2]
    s3 = (block & 0xFFFFFFFF) ^ rk[3]
    T0, T1, T2, T3 = _T0, _T1, _T2, _T3
    k = 4
    for _ in range(13):
        t0 = T0[s0 >> 24] ^ T1[(s1 >> 16) & 255] ^ T2[(s2 >> 8) & 255] ^ T3[s3 & 255] ^ rk[k]
        t1 = T0[s1 >> 24] ^ T1[(s2 >> 16) & 255] ^ T2[(s3 >> 8) & 255] ^ T3[s0 & 255] ^ rk[k + 1]
        t2 = T0[s2 >> 24] ^ T1[(s3 >> 16) & 255] ^ T2[(s0 >> 8) & 255] ^ T3[s1 & 255] ^ rk[k + 2]
        t3 = T0[s3 >> 24] ^ T1[(s0 >> 16) & 255] ^ T2[(s1 >> 8) & 255] ^ T3[s2 & 255] ^ rk[k + 3]
        s0, s1, s2, s3 = t0, t1, t2, t3
        k += 4
    S = _SBOX
    o0 = ((S[s0 >> 24] << 24) | (S[(s1 >> 16) & 255] << 16) | (S[(s2 >> 8) & 255] << 8) | S[s3 & 255]) ^ rk[k]
    o1 = ((S[s1 >> 24] << 24) | (S[(s2 >> 16) & 255] << 16) | (S[(s3 >> 8) & 255] << 8) | S[s0 & 255]) ^ rk[k + 1]
    o2 = ((S[s2 >> 24] << 24) | (S[(s3 >> 16) & 255] << 16) | (S[(s0 >> 8) & 255] << 8) | S[s1 & 255]) ^ rk[k + 2]
    o3 = ((S[s3 >> 24] << 24) | (S[(s0 >> 16) & 255] << 16) | (S[(s1 >> 8) & 255] << 8) | S[s2 & 255]) ^ rk[k + 3]
    return (o0 << 96) | (o1 << 64) | (o2 << 32) | o3


def aes256_encrypt_block_pure(key: bytes, block: bytes) -> bytes:
    """One AES-256 block, pure Python (used by the CTR fallback and by the tests)."""
    return _encrypt_words(_expand_key_256(key), int.from_bytes(block, 'big')).to_bytes(16, 'big')


def aes_ctr_pure(data: bytes, key: bytes, nonce: bytes) -> bytes:
    """AES-256-CTR in pure Python: counter block = nonce (12 bytes) + 4-byte big-endian counter from 0."""
    rk = _expand_key_256(key)
    counter = int.from_bytes(nonce + b'\x00\x00\x00\x00', 'big')
    out = bytearray()
    for i in range(0, len(data), 16):
        chunk = data[i:i + 16]
        stream = _encrypt_words(rk, counter + i // 16).to_bytes(16, 'big')
        out += bytes(a ^ b for a, b in zip(chunk, stream))
    return bytes(out)


def aes_ctr_decrypt(ciphertext: bytes, key: bytes, nonce: bytes) -> bytes:
    """
    AES-256-CTR (same operation to encrypt and decrypt). Must match the app:
    - 12-byte nonce in bytes [0-11]
    - 4-byte big-endian counter in bytes [12-15], starting at 0
    """
    if not HAVE_PYCRYPTODOME:
        return aes_ctr_pure(ciphertext, key, nonce)
    cipher = AES.new(key, AES.MODE_CTR, initial_value=nonce + b'\x00\x00\x00\x00', nonce=b'')
    return cipher.decrypt(ciphertext)


def constant_time_compare(a: bytes, b: bytes) -> bool:
    return hmac.compare_digest(a, b)


def _try_decrypt(pin, salt, nonce, ciphertext, stored_tag, iterations, legacy) -> Optional[bytes]:
    """Attempt to decrypt with either standard or legacy HMAC/PBKDF2.
    Returns plaintext bytes on success, None on auth failure."""
    if legacy:
        derived_key = pbkdf2_derive_legacy(pin, salt, iterations)
        mac_fn = hmac_sha256_legacy
    else:
        derived_key = pbkdf2_derive(pin, salt, iterations)
        mac_fn = hmac_sha256

    enc_key = derived_key[:32]
    mac_key = derived_key[32:64]

    computed_tag = mac_fn(mac_key, nonce + ciphertext)
    if not constant_time_compare(stored_tag, computed_tag):
        return None

    return aes_ctr_decrypt(ciphertext, enc_key, nonce)


def secret_candidates(secret: str) -> list:
    """
    PIN or backup phrase: try exactly what was typed first (PINs, old passwords with capital
    letters), then the simplified form of a phrase (keyboard capital, extra spaces).
    Same rules as the app (src/phraseText.ts).
    """
    normalized = re.sub(r'\s+', ' ', unicodedata.normalize('NFC', secret).strip()).lower()
    return [secret] if normalized == secret else [secret, normalized]


def modes_to_try(version) -> List[bool]:
    """
    Which key-derivation modes to try (True = legacy pure-JS). The legacy mode is a very slow
    pure-Python loop: only a backup whose header says v "2.x" can need it. Anything else is
    standard only, so a wrong phrase fails at once.
    """
    return [True, False] if str(version).startswith('2.') else [False]


def decrypt_backup_any(encrypted_json: str, secret: str) -> Optional[str]:
    """Decrypt with the PIN or the backup phrase, as typed then simplified."""
    for candidate in secret_candidates(secret):
        plaintext = decrypt_backup(encrypted_json, candidate)
        if plaintext is not None:
            return plaintext
    return None


def decrypt_backup(encrypted_json: str, pin: str) -> Optional[str]:
    """
    Decrypt a Quentry backup file. Returns the JSON text, or None when the secret is wrong
    or the file is damaged (see decrypt_backup_checked for the reason).
    """
    try:
        return _decrypt_checked(encrypted_json, pin)
    except RecoveryError as e:
        print(f"Error: {e}")
        return None


class WrongSecret(RecoveryError):
    pass


def _decrypt_checked(encrypted_json: str, pin: str) -> Optional[str]:
    try:
        data = json.loads(encrypted_json)
        version = data.get('v', '2.0')
        salt = base64.b64decode(data['s'])
        nonce = base64.b64decode(data['n'])
        ciphertext = base64.b64decode(data['c'])
        stored_tag = base64.b64decode(data['t'])
        iterations = int(data.get('i', PBKDF2_ITERATIONS))
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise RecoveryError('this file is not a Quentry backup (.qb)')
    except (KeyError, TypeError, ValueError, AttributeError) as e:
        raise RecoveryError(f'damaged backup file (missing or unreadable field: {e})')

    for legacy in modes_to_try(version):
        plaintext = _try_decrypt(pin, salt, nonce, ciphertext, stored_tag, iterations, legacy)
        if plaintext is not None:
            return plaintext.decode('utf-8')
    return None


def decrypt_backup_file_text(encrypted_json: str, secret: str) -> dict:
    """Decrypt then parse; raises RecoveryError with a clear message. Returns the backup dict."""
    plaintext = None
    for candidate in secret_candidates(secret):
        plaintext = _decrypt_checked(encrypted_json, candidate)
        if plaintext is not None:
            break
    if plaintext is None:
        raise RecoveryError('wrong phrase or PIN (incorrect), or damaged file: nothing was written. '
                            'Type the 6 words of the backup phrase; capital letters and extra spaces do not matter.')
    try:
        data = json.loads(plaintext)
    except json.JSONDecodeError:
        raise RecoveryError('the decrypted data is not valid JSON: damaged file')
    if not isinstance(data, dict):
        raise RecoveryError('the decrypted data has an unexpected shape')
    return data


# ============================================================================
# DATES, TEXT, FILE NAMES
# ============================================================================

_ISO = re.compile(r'^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?\s*(Z|[+-]\d\d:?\d\d)?$')


def parse_iso(value) -> Optional[datetime]:
    """ISO 8601 text -> aware datetime in the LOCAL time zone (None if unreadable)."""
    if not isinstance(value, str):
        return None
    m = _ISO.match(value.strip())
    if not m:
        return None
    y, mo, d, h, mi, sec, frac, tz = m.groups()
    try:
        dt = datetime(int(y), int(mo), int(d), int(h), int(mi), int(sec or 0), tzinfo=timezone.utc)
        if tz and tz != 'Z':
            sign = 1 if tz[0] == '+' else -1
            digits = tz[1:].replace(':', '')
            offset = sign * (int(digits[:2]) * 60 + int(digits[2:]))
            from datetime import timedelta
            dt = dt - timedelta(minutes=offset)
        return dt.astimezone()
    except (ValueError, OverflowError, OSError):
        return None


def format_local(value) -> str:
    """'2026-03-14T08:30:00.000Z' -> '2026-03-14 09:30' (local time). Unreadable text is returned as is."""
    dt = parse_iso(value)
    return dt.strftime('%Y-%m-%d %H:%M') if dt else ('' if value is None else str(value))


def _file_date(value, fallback: str) -> str:
    dt = parse_iso(value)
    return dt.strftime('%Y-%m-%d_%H-%M') if dt else fallback


def _safe_word(value, fallback: str) -> str:
    text = re.sub(r'[^a-z0-9-]+', '', str(value or '').lower())
    return text or fallback


def _unique(base: str, ext: str, used: set) -> str:
    name, n = base, 2
    while (name + ext) in used:
        name = f'{base}_{n}'
        n += 1
    used.add(name + ext)
    return name + ext


_TOKEN = re.compile(r'<!--.*?-->|<[^>]*>|[^<]+', re.DOTALL)
_TAGNAME = re.compile(r'^<\s*(/?)\s*([a-zA-Z][a-zA-Z0-9]*)')
_BLOCKS = {'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'table', 'tr'}


def html_to_text(html: str) -> str:
    """
    Readable text from the note HTML: paragraphs separated by a blank line, lists with - or 1.,
    ticked boxes [x] and [ ], <br> as a line break. Photos are not in the text (they are listed
    apart). The same algorithm is in quentry_app_recovery/export.js.
    """
    lines: List[str] = []
    cur = ''
    blank = False
    lists: List[list] = []   # [kind, counter]
    prefix = None
    skip = 0

    def flush():
        nonlocal cur, blank
        text = cur.rstrip()
        if text.strip():
            if blank and lines and lines[-1] != '':
                lines.append('')
            blank = False
            lines.append(text)
        cur = ''

    for tok in _TOKEN.findall(html or ''):
        if tok.startswith('<!--'):
            continue
        if tok.startswith('<'):
            m = _TAGNAME.match(tok)
            if not m:
                continue
            closing, name = m.group(1) == '/', m.group(2).lower()
            if name in ('script', 'style'):
                skip = max(0, skip + (-1 if closing else 1))
                continue
            if name == 'br':
                flush()
            elif name in ('ul', 'ol'):
                flush()
                if closing:
                    if lists:
                        lists.pop()
                    if not lists:
                        blank = True
                else:
                    lists.append([name, 0])
                    if len(lists) == 1:
                        blank = True
            elif name == 'li':
                flush()
                if not closing and lists:
                    lists[-1][1] += 1
                    task = re.search(r'data-checked="(true|false)"', tok)
                    if task:
                        mark = '[x] ' if task.group(1) == 'true' else '[ ] '
                    elif lists[-1][0] == 'ol':
                        mark = f'{lists[-1][1]}. '
                    else:
                        mark = '- '
                    prefix = '  ' * (len(lists) - 1) + mark
            elif name in _BLOCKS:
                flush()
                if not lists:
                    blank = True
            continue
        if skip:
            continue
        text = html_lib.unescape(tok).replace('\xa0', ' ')
        text = re.sub(r'\s+', ' ', text)
        if not cur:
            text = text.lstrip()
            if not text:
                continue
            if prefix is not None:
                cur = prefix
                prefix = None
        cur += text
    flush()
    return '\n'.join(lines)


def photo_ids_in(html: str) -> List[str]:
    ids: List[str] = []
    for m in PHOTO_TAG.finditer(html or ''):
        if PHOTO_ID.match(m.group(1)) and m.group(1) not in ids:
            ids.append(m.group(1))
    return ids


def rewrite_html(html: str, prefix: str) -> str:
    """Note HTML for the .html file: qp:ID photos become relative links, task items get a box."""
    def img(m):
        pid = m.group(1)
        return f'<img src="{prefix}photos/{pid}.jpg" alt="photo">' if PHOTO_ID.match(pid) else ''

    out = PHOTO_TAG.sub(img, html or '')
    out = re.sub(r'<label\b[^>]*>.*?</label>', '', out, flags=re.DOTALL | re.IGNORECASE)

    def task(m):
        box = '☑' if m.group(1) == 'true' else '☐'
        return f'<li class="task"><span class="box">{box}</span> '

    return re.sub(r'<li\b[^>]*\bdata-checked="(true|false)"[^>]*>', task, out)


def _esc(value) -> str:
    return html_lib.escape('' if value is None else str(value), quote=True)


_CSS = ('body{font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:46rem;margin:1.5rem auto;padding:0 1rem;'
        'line-height:1.55;color:#1c1c1c}img{max-width:100%;height:auto}.meta,.nav{color:#666;font-size:.9rem}'
        'ul[data-type=taskList]{list-style:none;padding-left:0}li.task{list-style:none}.box{margin-right:.4rem}'
        'a{color:#0b5cad}h2{margin-top:2rem}')
_CSP = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'"


def _page(title: str, body: str) -> str:
    return ('<!doctype html>\n<html lang="fr"><head><meta charset="utf-8">'
            f'<meta http-equiv="Content-Security-Policy" content="{_CSP}">'
            '<meta name="viewport" content="width=device-width, initial-scale=1">'
            f'<title>{_esc(title)}</title><style>{_CSS}</style></head><body>\n{body}\n</body></html>\n')


def note_title(text: str) -> str:
    for line in text.splitlines():
        line = line.strip()
        if line:
            return line[:80]
    return '(sans titre)'


# ============================================================================
# SAVING
# ============================================================================

def save_photos(backup_data: dict, output_dir: str) -> set:
    """Write each photo to photos/<id>.jpg (the base64 JPEG of the backup, byte for byte). Returns the ids."""
    photos = backup_data.get('photos')
    ids = set()
    if not isinstance(photos, list):
        return ids
    for p in photos:
        if not isinstance(p, dict) or not isinstance(p.get('id'), str) or not PHOTO_ID.match(p['id']):
            continue
        try:
            raw = base64.b64decode(p.get('b64') or '', validate=False)
        except (ValueError, TypeError):
            continue
        if not raw:
            continue
        os.makedirs(os.path.join(output_dir, 'photos'), exist_ok=True)
        with open(os.path.join(output_dir, 'photos', p['id'] + '.jpg'), 'wb') as f:
            f.write(raw)
        ids.add(p['id'])
    if ids:
        print(f"✓ Saved {len(ids)} photos: {os.path.join(output_dir, 'photos')}")
    return ids


def _write_notes(notes: list, folder: str, output_dir: str, photo_ids, trashed: bool, index: Optional[list]) -> int:
    d = os.path.join(output_dir, folder) if folder else output_dir
    os.makedirs(d, exist_ok=True)
    prefix = '../' if folder else ''
    used: set = set()
    count = 0
    for i, entry in enumerate(notes, 1):
        # Support both 'content' (new) and 'text' (old) field names
        content = entry.get('content') or entry.get('text') or ''
        if not isinstance(content, str):
            content = ''
        created_at = entry.get('createdAt', '')
        category = _safe_word(entry.get('category'), 'prive')
        base = f"{_file_date(created_at, f'note_{i}')}_{category}"
        txt_name = _unique(base, '.txt', used)
        stem = txt_name[:-4]
        used.add(stem + '.html')
        html_name = stem + '.html'

        text = html_to_text(content)
        title = note_title(text)
        favorite = bool(entry.get('favorite'))
        meta = [('Date', format_local(created_at))]
        if entry.get('updatedAt'):
            meta.append(('Modified', format_local(entry.get('updatedAt'))))
        if trashed:
            meta.append(('Deleted', format_local(entry.get('deletedAt'))))
        meta.append(('Category', category))
        meta.append(('Favorite', 'yes' if favorite else 'no'))

        found = photo_ids_in(content)
        photo_lines = []
        for pid in found:
            if photo_ids is None or pid in photo_ids:
                photo_lines.append(f'[photo : {prefix}photos/{pid}.jpg]')
            else:
                photo_lines.append(f'[photo absente de la sauvegarde : {pid}]')

        with open(os.path.join(d, txt_name), 'w', encoding='utf-8', newline='\n') as f:
            for k, v in meta:
                f.write(f'{k}: {v}\n')
            f.write('-' * 40 + '\n\n')
            f.write(text + '\n')
            if photo_lines:
                f.write('\n' + '\n'.join(photo_lines) + '\n')

        shown = [f'{format_local(created_at)}', {'pro': 'pro', 'prive': 'privé'}.get(category, category)]
        if favorite:
            shown.append('favori')
        if entry.get('updatedAt'):
            shown.append('modifiée ' + format_local(entry.get('updatedAt')))
        if trashed:
            shown.append('supprimée ' + format_local(entry.get('deletedAt')))
        body = (f'<p class="nav"><a href="{prefix}index.html">&larr; index</a></p>'
                f'<p class="meta">{_esc(" · ".join(shown))}</p>'
                f'<div class="note">{rewrite_html(content, prefix)}</div>')
        with open(os.path.join(d, html_name), 'w', encoding='utf-8', newline='\n') as f:
            f.write(_page(title, body))

        if index is not None:
            index.append({'kind': 'trash' if trashed else 'note', 'href': (folder + '/' if folder else '') + html_name,
                          'title': title, 'when': format_local(created_at), 'category': category,
                          'favorite': favorite})
        print(f"  ✓ {(folder + '/' if folder else '')}{txt_name} (+ .html)")
        count += 1
    return count


def save_entries(backup_data: dict, output_dir: str, photo_ids=None, index: Optional[list] = None) -> int:
    """
    Save decrypted notes: all_entries.json, and per note a readable .txt and an .html (photos shown).
    Returns the number of notes saved.
    """
    entries = [e for e in (backup_data.get('entries') or []) if isinstance(e, dict)]
    if not entries:
        print("No entries found in backup")
        return 0
    os.makedirs(output_dir, exist_ok=True)
    json_path = os.path.join(output_dir, 'all_entries.json')
    with open(json_path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(entries, f, ensure_ascii=False, indent=2)
    print(f"✓ Saved combined JSON: {json_path}")
    return _write_notes(entries, '', output_dir, photo_ids, False, index)


def _slugify_name(name: str, fallback: str) -> str:
    """Slugify a template name: strip diacritics, lowercase, non-alphanum → '-'."""
    if not isinstance(name, str) or not name.strip():
        return fallback
    nfkd = unicodedata.normalize('NFKD', name)
    ascii_str = ''.join(c for c in nfkd if not unicodedata.combining(c))
    slug = re.sub(r'[^A-Za-z0-9]+', '-', ascii_str).strip('-').lower()
    return slug or fallback


def _escape_html_text(value) -> str:
    """Escape text for safe inclusion in an HTML comment / body."""
    if value is None:
        return ''
    return str(value).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('--', '- -')


def save_templates(backup_data: dict, output_dir: str, index: Optional[list] = None) -> int:
    """
    Save the personal templates to templates/*.html plus templates.json.
    Returns the number of templates saved (0 when the backup has none).
    """
    templates = backup_data.get('templates')
    if not isinstance(templates, list) or not templates:
        return 0

    sorted_templates = sorted(
        [t for t in templates if isinstance(t, dict)],
        key=lambda t: t.get('sortOrder', 0) if isinstance(t.get('sortOrder', 0), (int, float)) else 0
    )
    if not sorted_templates:
        return 0

    templates_dir = os.path.join(output_dir, 'templates')
    os.makedirs(templates_dir, exist_ok=True)

    json_path = os.path.join(output_dir, 'templates.json')
    with open(json_path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(sorted_templates, f, ensure_ascii=False, indent=2)
    print(f"✓ Saved combined JSON: {json_path}")

    used_slugs = set()
    for i, tpl in enumerate(sorted_templates, 1):
        name = tpl.get('name', '')
        content = tpl.get('content', '')
        base_slug = _slugify_name(name, f'template-{i}')
        slug = base_slug
        suffix = 2
        while slug in used_slugs:
            slug = f'{base_slug}-{suffix}'
            suffix += 1
        used_slugs.add(slug)

        filename = f'{slug}.html'
        header_comment = (
            '<!--\n'
            f'  Name: {_escape_html_text(name)}\n'
            f'  Description: {_escape_html_text(tpl.get("description", ""))}\n'
            f'  Built-in: {"yes" if tpl.get("builtin") else "no"}\n'
            f'  Created: {_escape_html_text(tpl.get("createdAt", ""))}\n'
            f'  Updated: {_escape_html_text(tpl.get("updatedAt", ""))}\n'
            '-->\n'
        )
        with open(os.path.join(templates_dir, filename), 'w', encoding='utf-8', newline='\n') as f:
            f.write(header_comment)
            f.write(content if isinstance(content, str) else '')

        if index is not None:
            index.append({'kind': 'template', 'href': f'templates/{filename}',
                          'title': str(name) if name else slug, 'when': '', 'category': '', 'favorite': False})
        print(f"  ✓ templates/{filename}")

    return len(sorted_templates)


def save_trash(backup_data: dict, output_dir: str, photo_ids=None, index: Optional[list] = None) -> int:
    """
    Save the 30-day trash to output_dir/corbeille/: trash.json and, per deleted note, a .txt and an
    .html (its photos are in ../photos/). Older backups have no 'trash' field: nothing is created.
    """
    trash = backup_data.get('trash')
    if not isinstance(trash, list):
        return 0
    valid = [n for n in trash if isinstance(n, dict) and isinstance(n.get('content'), str)
             and isinstance(n.get('deletedAt'), str)]
    if not valid:
        return 0

    trash_dir = os.path.join(output_dir, 'corbeille')
    os.makedirs(trash_dir, exist_ok=True)
    with open(os.path.join(trash_dir, 'trash.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(valid, f, ensure_ascii=False, indent=2)
    return _write_notes(valid, 'corbeille', output_dir, photo_ids, True, index)


def write_index(output_dir: str, index: list, metadata: dict) -> None:
    """index.html at the root: links to every note, deleted note and template."""
    def section(title, kind):
        rows = [x for x in index if x['kind'] == kind]
        if not rows:
            return ''
        items = []
        for x in rows:
            extra = ' · '.join(p for p in (x['when'], {'pro': 'pro', 'prive': 'privé'}.get(x['category'], x['category']),
                                           'favori' if x['favorite'] else '') if p)
            items.append(f'<li><a href="{_esc(x["href"])}">{_esc(x["title"])}</a>'
                         + (f' <span class="meta">{_esc(extra)}</span>' if extra else '') + '</li>')
        return f'<h2>{title} ({len(rows)})</h2><ul>' + ''.join(items) + '</ul>'

    created = format_local(metadata.get('createdAt')) if metadata.get('createdAt') else ''
    body = ('<h1>Quentry</h1>'
            + (f'<p class="meta">Sauvegarde du {_esc(created)}</p>' if created else '')
            + section('Notes', 'note') + section('Corbeille', 'trash') + section('Modèles', 'template'))
    if not index:
        body += '<p>Aucune note dans cette sauvegarde.</p>'
    with open(os.path.join(output_dir, 'index.html'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(_page('Quentry - notes récupérées', body))


def recover(backup_path: str, secret: str, output_dir: str) -> dict:
    """
    Open a .qb and write everything to output_dir. Raises RecoveryError (clear message) when the
    phrase / PIN is wrong or the file is damaged. Returns the counts.
    """
    with open(backup_path, 'r', encoding='utf-8-sig') as f:
        encrypted = f.read()
    data = decrypt_backup_file_text(encrypted, secret)
    os.makedirs(output_dir, exist_ok=True)
    index: list = []
    photo_ids = save_photos(data, output_dir)
    entries = save_entries(data, output_dir, photo_ids, index)
    templates = save_templates(data, output_dir, index)
    trash = save_trash(data, output_dir, photo_ids, index)
    metadata = data.get('metadata') if isinstance(data.get('metadata'), dict) else {}
    write_index(output_dir, index, metadata)
    return {'entries': entries, 'photos': len(photo_ids), 'templates': templates, 'trash': trash,
            'metadata': metadata, 'output_dir': output_dir}


def main():
    """Main entry point."""
    print("=" * 60)
    print(f"  Quentry Backup Recovery Tool v{SCRIPT_VERSION}")
    print("  Security: AES-256-CTR + HMAC-SHA256 + PBKDF2 (600,000 iterations)")
    print("=" * 60)
    print()

    if len(sys.argv) < 2:
        print("Usage: python quentry_recovery.py <backup.qb> [output_folder]")
        print()
        print("Example: python quentry_recovery.py quentry-20260115.qb")
        sys.exit(1)

    backup_path = sys.argv[1]
    if not os.path.exists(backup_path):
        print(f"Error: File not found: {backup_path}")
        sys.exit(1)

    if not HAVE_PYCRYPTODOME:
        print("Note: pycryptodome is not installed (pip install pycryptodome): using the built-in")
        print("pure-Python AES, which is slower on backups with many photos.")
        print()

    print(f"Backup file: {backup_path}")
    print()

    secret = getpass("Enter the 6-word backup phrase (or the PIN of an older backup): ")
    if not secret:
        print("Error: the backup phrase or the PIN is required")
        sys.exit(1)

    backup_name = os.path.splitext(os.path.basename(backup_path))[0]
    output_dir = (sys.argv[2] if len(sys.argv) > 2
                  else f"recovered_{backup_name}_{datetime.now().strftime('%Y%m%d_%H%M%S')}")

    print()
    print("Deriving the key (600,000 iterations)...")
    try:
        result = recover(backup_path, secret, output_dir)
    except RecoveryError as e:
        print(f"\n❌ {e}")
        sys.exit(1)

    metadata = result['metadata']
    print()
    print(f"Backup made: {metadata.get('createdAt', 'unknown')} (format {metadata.get('version', 'unknown')})")
    print()
    print("=" * 60)
    print(f"✅ Recovery complete! {result['entries']} notes, {result['photos']} photos, "
          f"{result['templates']} templates, {result['trash']} deleted notes (corbeille/)")
    print(f"   Saved to: {output_dir}")
    print(f"   Open {os.path.join(output_dir, 'index.html')} in your browser.")
    print("=" * 60)


if __name__ == '__main__':
    main()
