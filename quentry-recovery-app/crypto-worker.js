// Fil de calcul (la dérivation de la clé prend du temps) : tout le travail est dans decrypt-core.js.
const { parentPort, workerData } = require('worker_threads');
const { decryptBackup } = require('./decrypt-core');

try {
    const result = decryptBackup(workerData.content, workerData.pin, (event) => parentPort.postMessage(event));
    if (!result.ok) {
        parentPort.postMessage({ type: 'error', error: result.error });
    } else {
        parentPort.postMessage({
            type: 'success',
            data: result.data,
            metadata: result.data.metadata || {},
            entries: result.data.entries || [],
        });
    }
} catch (err) {
    parentPort.postMessage({ type: 'error', error: err.message });
}
