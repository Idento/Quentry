const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { Worker } = require('worker_threads');
const path = require('path');
const fs = require('fs');
const { writeRecoveryFolder } = require('./export');

let mainWindow;
let lastOutDir = null;
let lastData = null; // contenu déchiffré de la sauvegarde ouverte (notes, photos, modèles, corbeille)

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1000,
        height: 700,
        minWidth: 800,
        minHeight: 600,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        },
        icon: path.join(__dirname, 'assets', 'icon.png'),
        backgroundColor: '#1a1a2e',
        show: false
    });

    mainWindow.loadFile('renderer/index.html');
    mainWindow.setMenu(null);
    mainWindow.setMenuBarVisibility(false);

    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
    });
}

// IPC Handlers
ipcMain.handle('select-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Choisir une sauvegarde Quentry (.qb)',
        filters: [
            { name: 'Sauvegarde Quentry', extensions: ['qb'] },
            { name: 'Tous les fichiers', extensions: ['*'] }
        ],
        properties: ['openFile']
    });

    if (result.canceled || result.filePaths.length === 0) {
        return null;
    }

    const filePath = result.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf-8');

    return { path: filePath, name: path.basename(filePath), content };
});

ipcMain.handle('decrypt-backup', async (event, { content, pin }) => {
    lastData = null;
    return new Promise((resolve) => {
        const worker = new Worker(path.join(__dirname, 'crypto-worker.js'), {
            workerData: { content, pin }
        });

        worker.on('message', (msg) => {
            switch (msg.type) {
                case 'progress':
                    mainWindow.webContents.send('decrypt-progress', {
                        step: 'deriving',
                        progress: msg.progress
                    });
                    break;
                case 'status':
                    mainWindow.webContents.send('decrypt-progress', {
                        step: 'status',
                        message: msg.message
                    });
                    break;
                case 'success':
                    // Le contenu reste ici (main) pour l'export du dossier complet : les photos ne repassent pas par l'IPC.
                    lastData = msg.data;
                    resolve({
                        success: true,
                        metadata: msg.metadata,
                        entries: msg.entries,
                        templates: Array.isArray(msg.data?.templates) ? msg.data.templates : null,
                        // Format 2.3 : corbeille de 30 jours ; absente des anciens fichiers.
                        trash: Array.isArray(msg.data?.trash) ? msg.data.trash : null,
                        // Quentry 2.1 : photos { id, w, h, b64 } ; absentes des anciens fichiers.
                        photos: Array.isArray(msg.data?.photos) ? msg.data.photos : null
                    });
                    break;
                case 'error':
                    resolve({ success: false, error: msg.error });
                    break;
            }
        });

        worker.on('error', (err) => {
            resolve({ success: false, error: err.message });
        });
    });
});

// Export JSON : notes + modèles + corbeille en fichiers .json (les photos sont dans le dossier complet).
ipcMain.handle('export-json', async () => {
    if (!lastData) return { success: false, error: 'Aucune sauvegarde ouverte' };
    const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Exporter les notes en JSON',
        defaultPath: `quentry-export-${Date.now()}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (result.canceled) return { success: false };
    try {
        const outDir = path.dirname(result.filePath);
        const templates = Array.isArray(lastData.templates) ? lastData.templates : [];
        const trash = Array.isArray(lastData.trash) ? lastData.trash : [];
        fs.writeFileSync(result.filePath, JSON.stringify(lastData.entries || [], null, 2), 'utf-8');
        if (templates.length) fs.writeFileSync(path.join(outDir, 'templates.json'), JSON.stringify(templates, null, 2), 'utf-8');
        if (trash.length) fs.writeFileSync(path.join(outDir, 'corbeille.json'), JSON.stringify(trash, null, 2), 'utf-8');
        return { success: true, path: result.filePath, templatesExported: templates.length, trashExported: trash.length };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// Dossier complet : même sortie que tools/quentry_recovery.py (notes .txt + .html, photos/, modèles, corbeille/, index.html).
ipcMain.handle('export-folder', async () => {
    if (!lastData) return { success: false, error: 'Aucune sauvegarde ouverte' };
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Choisir où écrire le dossier de récupération',
        properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return { success: false };
    try {
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        const outDir = path.join(result.filePaths[0], `quentry-recupere-${stamp}`);
        const summary = writeRecoveryFolder(lastData, outDir);
        lastOutDir = outDir;
        return { success: true, dossier: path.basename(outDir), ...summary };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// Ouvre seulement le dernier dossier écrit par l'appli (jamais un chemin venant de la page).
ipcMain.handle('open-folder', async () => {
    if (lastOutDir) await shell.openPath(lastOutDir);
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
});