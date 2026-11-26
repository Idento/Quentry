// Écriture du dossier de récupération : MÊME sortie que tools/quentry_recovery.py (notes .txt et .html,
// photos/, modèles, corbeille/, index.html). Fonctions pures, sans Electron : testées avec node seul.
'use strict';
const fs = require('fs');
const path = require('path');

const PHOTO_ID = /^[a-z0-9]{8,40}$/;
const PHOTO_TAG = /<img\b[^>]*\bsrc="qp:([^"]*)"[^>]*>/gi;

// ---------------------------------------------------------------------------
// Dates (heure locale)
// ---------------------------------------------------------------------------
const ISO = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?\s*(Z|[+-]\d\d:?\d\d)?$/;

function parseIso(value) {
    if (typeof value !== 'string') return null;
    const m = ISO.exec(value.trim());
    if (!m) return null;
    let ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (m[8] && m[8] !== 'Z') {
        const sign = m[8][0] === '+' ? 1 : -1;
        const digits = m[8].slice(1).replace(':', '');
        ms -= sign * (parseInt(digits.slice(0, 2), 10) * 60 + parseInt(digits.slice(2), 10)) * 60000;
    }
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
}

const two = (n) => String(n).padStart(2, '0');

function formatLocal(value) {
    const d = parseIso(value);
    if (!d) return value == null ? '' : String(value);
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

function fileDate(value, fallback) {
    const d = parseIso(value);
    if (!d) return fallback;
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}`;
}

// ---------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------
const NAMED = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', hellip: '…',
    eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê', ndash: '\u2013', mdash: '\u2014', // décodage des entités d'une note : même caractère, écrit en code
    rsquo: '’', lsquo: '‘', euro: '€',
};

function unescapeHtml(text) {
    return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (all, body) => {
        if (body[0] === '#') {
            const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
            try { return String.fromCodePoint(code); } catch { return all; }
        }
        return Object.prototype.hasOwnProperty.call(NAMED, body) ? NAMED[body] : all;
    });
}

const TOKEN = /<!--[\s\S]*?-->|<[^>]*>|[^<]+/g;
const TAGNAME = /^<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)/;
const BLOCKS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'table', 'tr']);

// Même algorithme que html_to_text de tools/quentry_recovery.py.
function htmlToText(html) {
    const lines = [];
    let cur = '';
    let blank = false;
    const lists = [];
    let prefix = null;
    let skip = 0;

    const flush = () => {
        const text = cur.replace(/\s+$/, '');
        if (text.trim()) {
            if (blank && lines.length && lines[lines.length - 1] !== '') lines.push('');
            blank = false;
            lines.push(text);
        }
        cur = '';
    };

    for (const tok of (html || '').match(TOKEN) || []) {
        if (tok.startsWith('<!--')) continue;
        if (tok.startsWith('<')) {
            const m = TAGNAME.exec(tok);
            if (!m) continue;
            const closing = m[1] === '/';
            const name = m[2].toLowerCase();
            if (name === 'script' || name === 'style') {
                skip = Math.max(0, skip + (closing ? -1 : 1));
                continue;
            }
            if (name === 'br') {
                flush();
            } else if (name === 'ul' || name === 'ol') {
                flush();
                if (closing) {
                    if (lists.length) lists.pop();
                    if (!lists.length) blank = true;
                } else {
                    lists.push([name, 0]);
                    if (lists.length === 1) blank = true;
                }
            } else if (name === 'li') {
                flush();
                if (!closing && lists.length) {
                    const top = lists[lists.length - 1];
                    top[1] += 1;
                    const task = /data-checked="(true|false)"/.exec(tok);
                    let mark;
                    if (task) mark = task[1] === 'true' ? '[x] ' : '[ ] ';
                    else if (top[0] === 'ol') mark = `${top[1]}. `;
                    else mark = '- ';
                    prefix = '  '.repeat(lists.length - 1) + mark;
                }
            } else if (BLOCKS.has(name)) {
                flush();
                if (!lists.length) blank = true;
            }
            continue;
        }
        if (skip) continue;
        let text = unescapeHtml(tok).replace(/ /g, ' ');
        text = text.replace(/\s+/g, ' ');
        if (!cur) {
            text = text.replace(/^\s+/, '');
            if (!text) continue;
            if (prefix !== null) {
                cur = prefix;
                prefix = null;
            }
        }
        cur += text;
    }
    flush();
    return lines.join('\n');
}

function photoIdsIn(html) {
    const ids = [];
    for (const m of (html || '').matchAll(PHOTO_TAG)) {
        if (PHOTO_ID.test(m[1]) && !ids.includes(m[1])) ids.push(m[1]);
    }
    return ids;
}

function rewriteHtml(html, prefix) {
    let out = (html || '').replace(PHOTO_TAG, (all, pid) => (PHOTO_ID.test(pid) ? `<img src="${prefix}photos/${pid}.jpg" alt="photo">` : ''));
    out = out.replace(/<label\b[^>]*>[\s\S]*?<\/label>/gi, '');
    return out.replace(/<li\b[^>]*\bdata-checked="(true|false)"[^>]*>/g,
        (all, v) => `<li class="task"><span class="box">${v === 'true' ? '☑' : '☐'}</span> `);
}

function esc(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}

const CSS = 'body{font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:46rem;margin:1.5rem auto;padding:0 1rem;'
    + 'line-height:1.55;color:#1c1c1c}img{max-width:100%;height:auto}.meta,.nav{color:#666;font-size:.9rem}'
    + 'ul[data-type=taskList]{list-style:none;padding-left:0}li.task{list-style:none}.box{margin-right:.4rem}'
    + 'a{color:#0b5cad}h2{margin-top:2rem}';
const CSP = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'";

function page(title, body) {
    return '<!doctype html>\n<html lang="fr"><head><meta charset="utf-8">'
        + `<meta http-equiv="Content-Security-Policy" content="${CSP}">`
        + '<meta name="viewport" content="width=device-width, initial-scale=1">'
        + `<title>${esc(title)}</title><style>${CSS}</style></head><body>\n${body}\n</body></html>\n`;
}

function noteTitle(text) {
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (line) return line.slice(0, 80);
    }
    return '(sans titre)';
}

function safeWord(value, fallback) {
    const text = String(value || '').toLowerCase().replace(/[^a-z0-9-]+/g, '');
    return text || fallback;
}

function unique(base, ext, used) {
    let name = base;
    let n = 2;
    while (used.has(name + ext)) {
        name = `${base}_${n}`;
        n += 1;
    }
    used.add(name + ext);
    return name + ext;
}

function slugifyName(name, fallback) {
    if (typeof name !== 'string' || !name.trim()) return fallback;
    const slug = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
    return slug || fallback;
}

const categoryLabel = (c) => ({ pro: 'pro', prive: 'privé' }[c] || c);
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const write = (file, text) => fs.writeFileSync(file, text, { encoding: 'utf-8' });
const json = (file, value) => write(file, JSON.stringify(value, null, 2));

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------
function savePhotos(data, outDir) {
    const ids = new Set();
    if (!Array.isArray(data.photos)) return ids;
    for (const p of data.photos) {
        if (!isObj(p) || typeof p.id !== 'string' || !PHOTO_ID.test(p.id)) continue;
        const raw = Buffer.from(typeof p.b64 === 'string' ? p.b64 : '', 'base64');
        if (!raw.length) continue;
        fs.mkdirSync(path.join(outDir, 'photos'), { recursive: true });
        fs.writeFileSync(path.join(outDir, 'photos', `${p.id}.jpg`), raw);
        ids.add(p.id);
    }
    return ids;
}

function writeNotes(notes, folder, outDir, photoIds, trashed, index) {
    const dir = folder ? path.join(outDir, folder) : outDir;
    fs.mkdirSync(dir, { recursive: true });
    const prefix = folder ? '../' : '';
    const used = new Set();
    let count = 0;
    notes.forEach((entry, k) => {
        const i = k + 1;
        const raw = entry.content || entry.text || '';
        const content = typeof raw === 'string' ? raw : '';
        const createdAt = entry.createdAt == null ? '' : entry.createdAt;
        const category = safeWord(entry.category, 'prive');
        const base = `${fileDate(createdAt, `note_${i}`)}_${category}`;
        const txtName = unique(base, '.txt', used);
        const stem = txtName.slice(0, -4);
        used.add(`${stem}.html`);
        const htmlName = `${stem}.html`;

        const text = htmlToText(content);
        const title = noteTitle(text);
        const favorite = Boolean(entry.favorite);
        const meta = [['Date', formatLocal(createdAt)]];
        if (entry.updatedAt) meta.push(['Modified', formatLocal(entry.updatedAt)]);
        if (trashed) meta.push(['Deleted', formatLocal(entry.deletedAt)]);
        meta.push(['Category', category], ['Favorite', favorite ? 'yes' : 'no']);

        const photoLines = photoIdsIn(content).map((pid) => (photoIds === null || photoIds.has(pid)
            ? `[photo : ${prefix}photos/${pid}.jpg]`
            : `[photo absente de la sauvegarde : ${pid}]`));

        let out = '';
        for (const [key, v] of meta) out += `${key}: ${v}\n`;
        out += `${'-'.repeat(40)}\n\n${text}\n`;
        if (photoLines.length) out += `\n${photoLines.join('\n')}\n`;
        write(path.join(dir, txtName), out);

        const shown = [formatLocal(createdAt), categoryLabel(category)];
        if (favorite) shown.push('favori');
        if (entry.updatedAt) shown.push(`modifiée ${formatLocal(entry.updatedAt)}`);
        if (trashed) shown.push(`supprimée ${formatLocal(entry.deletedAt)}`);
        const body = `<p class="nav"><a href="${prefix}index.html">&larr; index</a></p>`
            + `<p class="meta">${esc(shown.join(' · '))}</p>`
            + `<div class="note">${rewriteHtml(content, prefix)}</div>`;
        write(path.join(dir, htmlName), page(title, body));

        index.push({
            kind: trashed ? 'trash' : 'note', href: (folder ? `${folder}/` : '') + htmlName, title,
            when: formatLocal(createdAt), category, favorite,
        });
        count += 1;
    });
    return count;
}

function saveEntries(data, outDir, photoIds, index) {
    const entries = (Array.isArray(data.entries) ? data.entries : []).filter(isObj);
    if (!entries.length) return 0;
    fs.mkdirSync(outDir, { recursive: true });
    json(path.join(outDir, 'all_entries.json'), entries);
    return writeNotes(entries, '', outDir, photoIds, false, index);
}

function escapeComment(value) {
    if (value == null) return '';
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/--/g, '- -');
}

function saveTemplates(data, outDir, index) {
    if (!Array.isArray(data.templates) || !data.templates.length) return 0;
    const sorted = data.templates.filter(isObj)
        .sort((a, b) => (typeof a.sortOrder === 'number' ? a.sortOrder : 0) - (typeof b.sortOrder === 'number' ? b.sortOrder : 0));
    if (!sorted.length) return 0;
    const dir = path.join(outDir, 'templates');
    fs.mkdirSync(dir, { recursive: true });
    json(path.join(outDir, 'templates.json'), sorted);
    const usedSlugs = new Set();
    sorted.forEach((tpl, k) => {
        const baseSlug = slugifyName(tpl.name, `template-${k + 1}`);
        let slug = baseSlug;
        let n = 2;
        while (usedSlugs.has(slug)) slug = `${baseSlug}-${n++}`;
        usedSlugs.add(slug);
        const filename = `${slug}.html`;
        const header = '<!--\n'
            + `  Name: ${escapeComment(tpl.name === undefined ? '' : tpl.name)}\n`
            + `  Description: ${escapeComment(tpl.description === undefined ? '' : tpl.description)}\n`
            + `  Built-in: ${tpl.builtin ? 'yes' : 'no'}\n`
            + `  Created: ${escapeComment(tpl.createdAt === undefined ? '' : tpl.createdAt)}\n`
            + `  Updated: ${escapeComment(tpl.updatedAt === undefined ? '' : tpl.updatedAt)}\n`
            + '-->\n';
        write(path.join(dir, filename), header + (typeof tpl.content === 'string' ? tpl.content : ''));
        index.push({ kind: 'template', href: `templates/${filename}`, title: tpl.name ? String(tpl.name) : slug, when: '', category: '', favorite: false });
    });
    return sorted.length;
}

function saveTrash(data, outDir, photoIds, index) {
    if (!Array.isArray(data.trash)) return 0;
    const valid = data.trash.filter((n) => isObj(n) && typeof n.content === 'string' && typeof n.deletedAt === 'string');
    if (!valid.length) return 0;
    fs.mkdirSync(path.join(outDir, 'corbeille'), { recursive: true });
    json(path.join(outDir, 'corbeille', 'trash.json'), valid);
    return writeNotes(valid, 'corbeille', outDir, photoIds, true, index);
}

function writeIndex(outDir, index, metadata) {
    const section = (title, kind) => {
        const rows = index.filter((x) => x.kind === kind);
        if (!rows.length) return '';
        const items = rows.map((x) => {
            const extra = [x.when, categoryLabel(x.category), x.favorite ? 'favori' : ''].filter(Boolean).join(' · ');
            return `<li><a href="${esc(x.href)}">${esc(x.title)}</a>${extra ? ` <span class="meta">${esc(extra)}</span>` : ''}</li>`;
        });
        return `<h2>${title} (${rows.length})</h2><ul>${items.join('')}</ul>`;
    };
    const created = metadata.createdAt ? formatLocal(metadata.createdAt) : '';
    let body = '<h1>Quentry</h1>'
        + (created ? `<p class="meta">Sauvegarde du ${esc(created)}</p>` : '')
        + section('Notes', 'note') + section('Corbeille', 'trash') + section('Modèles', 'template');
    if (!index.length) body += '<p>Aucune note dans cette sauvegarde.</p>';
    write(path.join(outDir, 'index.html'), page('Quentry - notes récupérées', body));
}

// Écrit tout dans outDir ; renvoie les comptes. data = le contenu déchiffré de la sauvegarde.
function writeRecoveryFolder(data, outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    const index = [];
    const photoIds = savePhotos(data, outDir);
    const entries = saveEntries(data, outDir, photoIds, index);
    const templates = saveTemplates(data, outDir, index);
    const trash = saveTrash(data, outDir, photoIds, index);
    writeIndex(outDir, index, isObj(data.metadata) ? data.metadata : {});
    return { entries, photos: photoIds.size, templates, trash, outDir };
}

module.exports = {
    writeRecoveryFolder, htmlToText, formatLocal, photoIdsIn, rewriteHtml, parseIso, slugifyName,
};
