// State
let currentFile = null;
let decryptedEntries = [];
let decryptedTemplates = [];
let decryptedTrash = [];
let photoData = new Map(); // id -> base64 JPEG
let currentTab = 'notes';
let selectedIndex = -1;

// DOM Elements
const steps = {
    file: document.getElementById('step-file'),
    pin: document.getElementById('step-pin'),
    loading: document.getElementById('step-loading'),
    notes: document.getElementById('step-notes')
};

const elements = {
    selectFileBtn: document.getElementById('btn-select-file'),
    fileInfo: document.getElementById('file-info'),
    fileName: document.getElementById('file-name'),
    pinInput: document.getElementById('pin-input'),
    togglePinBtn: document.getElementById('btn-toggle-pin'),
    backBtn: document.getElementById('btn-back-file'),
    decryptBtn: document.getElementById('btn-decrypt'),
    errorMessage: document.getElementById('error-message'),
    loadingTitle: document.getElementById('loading-title'),
    loadingMessage: document.getElementById('loading-message'),
    progressBar: document.getElementById('progress-bar'),
    progressText: document.getElementById('progress-text'),
    tabNotes: document.getElementById('tab-notes'),
    tabTemplates: document.getElementById('tab-templates'),
    tabTrash: document.getElementById('tab-trash'),
    tabTrashCount: document.getElementById('tab-trash-count'),
    tabNotesCount: document.getElementById('tab-notes-count'),
    tabTemplatesCount: document.getElementById('tab-templates-count'),
    notesList: document.getElementById('notes-list'),
    notePreview: document.getElementById('note-preview'),
    exportJsonBtn: document.getElementById('btn-export-json'),
    exportFolderBtn: document.getElementById('btn-export-folder'),
    newFileBtn: document.getElementById('btn-new-file'),
    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toast-message')
};

// Navigation
function showStep(stepName) {
    Object.values(steps).forEach(step => step.classList.remove('active'));
    steps[stepName].classList.add('active');
    // Un message d'un autre écran ne reste pas affiché (essai du 26/11 : « Récupéré » vert sous une erreur rouge).
    if (stepName !== 'notes') hideToast();
}

function hideToast() {
    clearTimeout(toastTimer);
    elements.toast.classList.remove('show');
}

// Toast Notification
// Un seul minuteur : un message ne fait plus disparaître le suivant trop tôt (essai du 26/11 : l'export JSON
// n'affichait rien, son message était effacé par le minuteur du message précédent).
let toastTimer = null;
function showToast(message, type = 'info', duree = 5000) {
    elements.toastMessage.textContent = message;
    elements.toast.className = `toast show ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        elements.toast.classList.remove('show');
    }, duree);
}

// Format date
function formatDate(isoString) {
    try {
        const date = new Date(isoString);
        return date.toLocaleDateString('fr-FR', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch {
        return isoString || 'Date inconnue';
    }
}

// File Selection
elements.selectFileBtn.addEventListener('click', async () => {
    const result = await window.api.selectFile();

    if (result) {
        currentFile = result;
        elements.fileName.textContent = result.name;
        elements.fileInfo.classList.remove('hidden');

        // Auto-advance to PIN step
        setTimeout(() => {
            showStep('pin');
            elements.pinInput.focus();
        }, 500);
    }
});

// Toggle PIN visibility
elements.togglePinBtn.addEventListener('click', () => {
    const isPassword = elements.pinInput.type === 'password';
    elements.pinInput.type = isPassword ? 'text' : 'password';
    document.getElementById('icon-eye').classList.toggle('hidden', !isPassword);
    document.getElementById('icon-eye-off').classList.toggle('hidden', isPassword);
});

// Back to file selection
elements.backBtn.addEventListener('click', () => {
    showStep('file');
    elements.errorMessage.classList.add('hidden');
    elements.pinInput.value = '';
});

// Decrypt
elements.decryptBtn.addEventListener('click', decrypt);
elements.pinInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') decrypt();
});

async function decrypt() {
    const pin = elements.pinInput.value.trim();

    if (!pin) {
        elements.errorMessage.textContent = 'Veuillez entrer votre phrase de sauvegarde (ou votre PIN)';
        elements.errorMessage.classList.remove('hidden');
        return;
    }

    elements.errorMessage.classList.add('hidden');

    // Reset progress bar
    elements.progressBar.style.width = '0%';
    elements.progressText.textContent = '0%';
    elements.loadingMessage.textContent = 'Préparation…';

    showStep('loading');

    try {
        const result = await window.api.decryptBackup(currentFile.content, pin);

        if (result.success) {
            decryptedEntries = result.entries || [];
            const rawTemplates = Array.isArray(result.templates) ? result.templates.slice() : [];
            rawTemplates.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
            decryptedTemplates = rawTemplates;
            decryptedTrash = Array.isArray(result.trash) ? result.trash : [];
            photoData = new Map((Array.isArray(result.photos) ? result.photos : []).filter((p) => p && /^[a-z0-9]{8,40}$/.test(p.id) && typeof p.b64 === "string" && /^[A-Za-z0-9+\/=\s]+$/.test(p.b64)).map((p) => [p.id, p.b64]));
            currentTab = 'notes';
            updateTabsVisibility();
            renderCurrentTab();
            showStep('notes');
            showToast(Texte.resumeOuverture({ notes: decryptedEntries.length, modeles: decryptedTemplates.length, photos: photoData.size, corbeille: decryptedTrash.length }), 'success');
        } else {
            showStep('pin');
            elements.errorMessage.textContent = result.error;
            elements.errorMessage.classList.remove('hidden');
            elements.pinInput.select();
        }
    } catch (err) {
        showStep('pin');
        elements.errorMessage.textContent = 'Erreur inattendue : ' + err.message;
        elements.errorMessage.classList.remove('hidden');
    }
}

// Progress updates
window.api.onProgress((progress) => {
    if (progress.progress !== undefined) {
        elements.progressBar.style.width = `${progress.progress}%`;
        elements.progressText.textContent = `${progress.progress}%`;
    }
    if (progress.message) {
        elements.loadingMessage.textContent = progress.message;
    }
});

// Tabs
function updateTabsVisibility() {
    elements.tabNotesCount.textContent = decryptedEntries.length;
    elements.tabTemplatesCount.textContent = decryptedTemplates.length;
    elements.tabTemplates.classList.toggle('hidden', decryptedTemplates.length === 0);
    elements.tabTrashCount.textContent = decryptedTrash.length;
    elements.tabTrash.classList.toggle('hidden', decryptedTrash.length === 0);
    setActiveTab(currentTab);
}

function setActiveTab(tab) {
    currentTab = tab;
    for (const [name, button] of [['notes', elements.tabNotes], ['templates', elements.tabTemplates], ['trash', elements.tabTrash]]) {
        button.classList.toggle('active', tab === name);
        button.setAttribute('aria-selected', String(tab === name));
    }
}

elements.tabNotes.addEventListener('click', () => {
    if (currentTab === 'notes') return;
    setActiveTab('notes');
    renderCurrentTab();
});

elements.tabTemplates.addEventListener('click', () => {
    if (currentTab === 'templates') return;
    setActiveTab('templates');
    renderCurrentTab();
});

elements.tabTrash.addEventListener('click', () => {
    if (currentTab === 'trash') return;
    setActiveTab('trash');
    renderCurrentTab();
});

// Rendering
function renderCurrentTab() {
    selectedIndex = -1;
    if (currentTab === 'notes') {
        displayNotes(decryptedEntries, 'note');
    } else if (currentTab === 'trash') {
        displayNotes(decryptedTrash, 'trash');
    } else {
        displayTemplates();
    }
}

// Liste d'éléments de l'onglet courant
function currentItems() {
    if (currentTab === 'notes') return decryptedEntries;
    if (currentTab === 'trash') return decryptedTrash;
    return decryptedTemplates;
}

// Photos : <img src="qp:ID"> devient l'image elle-même (data: JPEG), la seule source d'image permise par la page.
// Une photo absente de la sauvegarde laisse un texte à la place.
function withPhotos(html) {
    return (html || '').replace(/<img\b[^>]*\bsrc="qp:([^"]*)"[^>]*>/gi, (all, id) => {
        const b64 = photoData.get(id);
        return b64 ? `<img src="data:image/jpeg;base64,${b64}" alt="photo">` : '<em>[photo absente de la sauvegarde]</em>';
    });
}

// Display notes
function displayNotes(list, kind) {
    elements.notesList.innerHTML = list.map((entry, index) => {
        const content = entry.content || entry.text || '';
        const category = entry.category || 'prive';
        const date = formatDate(entry.createdAt);
        const preview = Texte.apercu(htmlToPlainText(content));

        return `
            <div class="note-item" data-index="${index}">
                <div class="note-item-header">
                    <span class="note-item-category ${category}">${Texte.carnet(category)}</span>
                    <span class="note-item-date">${date}</span>
                </div>
                <div class="note-item-preview">${escapeHtml(preview) || '(Note vide)'}</div>
                ${kind === 'trash' ? `<div class="note-item-date">supprimée le ${formatDate(entry.deletedAt)}</div>` : ''}
            </div>
        `;
    }).join('');

    attachListClickHandlers();
    clearPreviewPlaceholder('note');
    if (list.length > 0) {
        selectItem(0);
    }
}

// Display templates (already sorted by sortOrder at decrypt time)
function displayTemplates() {
    elements.notesList.innerHTML = decryptedTemplates.map((tpl, index) => {
        const name = tpl.name || '(Sans nom)';
        const description = tpl.description || '';
        const tag = tpl.builtin ? 'inclus' : 'perso';

        return `
            <div class="note-item" data-index="${index}">
                <div class="note-item-header">
                    <span class="note-item-category template-${tag}">${tag}</span>
                </div>
                <div class="note-item-preview"><strong>${escapeHtml(name)}</strong>${description ? ' · ' + escapeHtml(description) : ''}</div>
            </div>
        `;
    }).join('');

    attachListClickHandlers();
    clearPreviewPlaceholder('template');
    if (decryptedTemplates.length > 0) {
        selectItem(0);
    }
}

function attachListClickHandlers() {
    elements.notesList.querySelectorAll('.note-item').forEach(item => {
        item.addEventListener('click', () => {
            const index = parseInt(item.dataset.index, 10);
            selectItem(index);
        });
    });
}

function clearPreviewPlaceholder(kind) {
    const label = kind === 'template' ? 'un modèle' : 'une note';
    elements.notePreview.innerHTML = `
        <div class="preview-placeholder">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                <polyline points="14 2 14 8 20 8"/>
            </svg>
            <p>Sélectionnez ${label} pour la visualiser</p>
        </div>
    `;
}

// Selection dispatcher
function selectItem(index) {
    selectedIndex = index;
    elements.notesList.querySelectorAll('.note-item').forEach(item => {
        item.classList.toggle('active', parseInt(item.dataset.index, 10) === index);
    });
    if (currentTab === 'notes' || currentTab === 'trash') {
        renderNotePreview(currentItems()[index], currentTab === 'trash');
    } else {
        renderTemplatePreview(decryptedTemplates[index]);
    }
}

function renderNotePreview(entry, trashed) {
    if (!entry) return;
    const content = entry.content || entry.text || '';
    const category = entry.category || 'prive';
    const date = formatDate(entry.createdAt);

    elements.notePreview.innerHTML = `
        <div class="preview-header">
            <div class="preview-meta">
                <span class="note-item-category ${category}">${Texte.carnet(category)}</span>
                <span class="preview-date">${date}</span>
                ${trashed ? `<span class="preview-date">supprimée le ${formatDate(entry.deletedAt)}</span>` : ''}
            </div>
            <button class="btn btn-secondary btn-small" id="btn-copy-note">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                </svg>
                Copier
            </button>
        </div>
        <div class="preview-content wysiwyg-content">${withPhotos(content) || '<p>(Note vide)</p>'}</div>
    `;

    document.getElementById('btn-copy-note').addEventListener('click', () => {
        navigator.clipboard.writeText(htmlToPlainText(content));
        showToast('Note copiée !', 'success');
    });
}

function renderTemplatePreview(tpl) {
    if (!tpl) return;
    const content = tpl.content || '';
    const name = tpl.name || '(Sans nom)';
    const description = tpl.description || '';
    const tag = tpl.builtin ? 'inclus' : 'perso';
    const dateLine = tpl.updatedAt || tpl.createdAt;

    elements.notePreview.innerHTML = `
        <div class="preview-header">
            <div class="preview-meta">
                <span class="note-item-category template-${tag}">${tag}</span>
                <span class="preview-title">${escapeHtml(name)}</span>
                ${dateLine ? `<span class="preview-date">${formatDate(dateLine)}</span>` : ''}
            </div>
            <button class="btn btn-secondary btn-small" id="btn-copy-note">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                </svg>
                Copier
            </button>
        </div>
        <div class="preview-content wysiwyg-content">
            ${description ? `<p class="template-description">${escapeHtml(description)}</p>` : ''}
            ${withPhotos(content) || '<p>(Modèle vide)</p>'}
        </div>
    `;

    document.getElementById('btn-copy-note').addEventListener('click', () => {
        navigator.clipboard.writeText(htmlToPlainText(content));
        showToast('Modèle copié !', 'success');
    });
}

// Escape HTML
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// HTML vers texte (copie, aperçu) : une ligne par paragraphe, titre ou élément de liste, pour que le titre ne se
// colle pas au texte (« Weekend by the seaLow tide », vu à l'essai du 26/11). DOMParser n'exécute rien.
function htmlToPlainText(html) {
    const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
    doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, div, blockquote').forEach((el) => el.append('\n'));
    return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

// Export handlers
elements.exportJsonBtn.addEventListener('click', async () => {
    const result = await window.api.exportJson();
    if (result.success) {
        showToast(Texte.resumeJson(result), 'success');
    } else if (result.error) {
        showToast('Erreur : ' + result.error, 'error');
    }
});

elements.exportFolderBtn.addEventListener('click', async () => {
    const result = await window.api.exportFolder();
    if (result.success) {
        showToast(Texte.resumeDossier(result), 'success', 8000);
        window.api.openFolder();
    } else if (result.error) {
        showToast('Erreur : ' + result.error, 'error');
    }
});

// New file
elements.newFileBtn.addEventListener('click', () => {
    currentFile = null;
    decryptedEntries = [];
    decryptedTemplates = [];
    decryptedTrash = [];
    photoData = new Map();
    selectedIndex = -1;
    currentTab = 'notes';
    updateTabsVisibility();
    elements.fileInfo.classList.add('hidden');
    elements.pinInput.value = '';
    elements.errorMessage.classList.add('hidden');
    clearPreviewPlaceholder('note');
    showStep('file');
});

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const activeStep = document.querySelector('.step.active');
        if (activeStep.id === 'step-pin') {
            elements.backBtn.click();
        }
    }

    if (steps.notes.classList.contains('active')) {
        const items = currentItems();
        if (items.length === 0) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            const newIndex = Math.min(selectedIndex + 1, items.length - 1);
            selectItem(newIndex);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            const newIndex = Math.max(selectedIndex - 1, 0);
            selectItem(newIndex);
        }
    }
});
