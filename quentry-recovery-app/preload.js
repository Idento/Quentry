const { contextBridge, ipcRenderer } = require('electron');

// Exposer une API sécurisée au renderer
contextBridge.exposeInMainWorld('api', {
    // Sélectionner un fichier backup
    selectFile: () => ipcRenderer.invoke('select-file'),

    // Décrypter le backup avec le PIN
    decryptBackup: (content, pin) => ipcRenderer.invoke('decrypt-backup', { content, pin }),

    // Exporter les notes en JSON (+ modèles et corbeille à côté)
    exportJson: () => ipcRenderer.invoke('export-json'),

    // Écrire le dossier complet (notes .txt et .html, photos, modèles, corbeille, index.html)
    exportFolder: () => ipcRenderer.invoke('export-folder'),
    openFolder: () => ipcRenderer.invoke('open-folder'),

    // Écouter la progression du décryptage
    onProgress: (callback) => {
        ipcRenderer.on('decrypt-progress', (event, progress) => callback(progress));
    }
});
