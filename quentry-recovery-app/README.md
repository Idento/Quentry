# Quentry Recovery (appli Windows) 2.0.0

Français ci-dessous. English version further down.

---

## Français

Application de bureau (Windows) qui ouvre une sauvegarde Quentry (`.qb`) sans l'appli Quentry : vous voyez vos notes, vos photos, vos modèles et la corbeille, puis vous les écrivez dans un dossier.

### Ce qui est pris en charge

Sauvegardes faites par Quentry 2.0 et 2.1, ouvertes avec la **phrase de 6 mots** (2.1) ou le **PIN / mot de passe** d'une ancienne sauvegarde (2.0) ; majuscules et espaces en trop dans la phrase n'ont pas d'importance.

- **Notes** : aperçu mis en forme, **avec leurs photos**.
- **Photos** : affichées dans l'aperçu, écrites en `photos/<id>.jpg` à l'export.
- **Modèles** : onglet « Modèles » (modèles personnels de la sauvegarde).
- **Corbeille** : onglet « Corbeille » (notes supprimées depuis moins de 30 jours, avec leurs photos et leur date de suppression).
- Copie d'une note dans le presse-papiers ; 100 % hors ligne.

### Exports

- **Enregistrer notes et photos** : exactement la même sortie que le script `tools/quentry_recovery.py` : par note un `.txt` (texte lisible) et un `.html` (mise en forme, photos), `photos/`, `templates/`, `corbeille/`, `all_entries.json`, `templates.json` et un `index.html` qui liste tout.
- **Export technique (JSON)** : les notes en JSON, plus `templates.json` et `corbeille.json` à côté.

### Ce qui n'est PAS dans une sauvegarde

Historique des versions d'une note, réglages de l'appli, PIN, modèles inclus d'origine : jamais écrits dans le `.qb`, donc impossibles à récupérer. Une sauvegarde faite depuis l'espace leurre ne contient que le leurre.

### Format du fichier .qb

JSON : `v` (« 3.0 »), `s` (sel), `n` (nonce), `c` (chiffré), `t` (HMAC-SHA256), `i` (**600 000** tours), `k` (« phrase » si protégée par la phrase). PBKDF2-HMAC-SHA256 (secret UTF-8, 64 octets) puis AES-256-CTR (octets 0 à 31, compteur de départ = nonce de 12 octets + 4 octets à 0) et HMAC-SHA256 de `nonce + chiffré` (octets 32 à 63). Contenu : `metadata`, `entries` (HTML avec `<img src="qp:ID">`), `templates`, `trash`, `photos` (`id`, `w`, `h`, `b64` JPEG). Détails dans `tools/README.md`.

### Lancer et construire

Prérequis : Node.js 18 ou plus.

```bash
cd quentry_app_recovery
npm install            # installe Electron et electron-builder
npm start              # lance l'appli
npm test               # tests (node --test), sans Electron
npm run build:win      # fabrique dist/Quentry-Recovery-2.0.0.exe (portable)
```

Les tests utilisent les fichiers de `../tools/fixtures/`.

### Sécurité

- Mêmes algorithmes que Quentry : AES-256-CTR, HMAC-SHA256, PBKDF2-HMAC-SHA256 (600 000 itérations). La phrase n'est ni stockée ni envoyée.
- La page n'autorise **aucun script** ; les seules images permises sont celles de la sauvegarde (`data:`), jamais d'adresse Internet.

### Structure

```
quentry_app_recovery/
├── main.js           # processus principal Electron (fichiers, exports)
├── preload.js        # pont sécurisé
├── decrypt-core.js   # ouverture du .qb (node seul)
├── crypto-worker.js  # fil de calcul qui appelle decrypt-core
├── export.js         # écriture du dossier complet (node seul)
├── renderer/         # interface (index.html, app.js, style.css)
├── test/             # node --test
└── package.json
```

Licence : MIT.

---

## English

Windows desktop app that opens a Quentry backup (`.qb`) without the Quentry app: you see your notes, photos, templates and trash, then write them to a folder.

### What is supported

Backups made by Quentry 2.0 and 2.1, opened with the **6-word phrase** (2.1) or the **PIN / password** of an older backup (2.0); capital letters and extra spaces in the phrase do not matter.

- **Notes**: formatted preview, **with their photos**.
- **Photos**: shown in the preview, written as `photos/<id>.jpg` on export.
- **Templates**: "Modèles" tab (the personal templates of the backup).
- **Trash**: "Corbeille" tab (notes deleted less than 30 days before the backup, with their photos and deletion date).
- Copy a note to the clipboard; 100% offline.

### Exports

- **Save notes and photos** ("Enregistrer notes et photos"): exactly the same output as the script `tools/quentry_recovery.py`: per note a `.txt` (readable text) and an `.html` (formatted, with photos), `photos/`, `templates/`, `corbeille/`, `all_entries.json`, `templates.json` and an `index.html` listing everything.
- **Technical export (JSON)** ("Export technique (JSON)"): the notes as JSON, plus `templates.json` and `corbeille.json` next to it.

### What is NOT in a backup

Version history of a note, app settings, the PIN and the built-in templates are never written to the `.qb`, so they cannot be recovered. A backup made from the decoy space only contains the decoy.

### The .qb file format

JSON: `v` ("3.0"), `s` (salt), `n` (nonce), `c` (ciphertext), `t` (HMAC-SHA256), `i` (**600,000** iterations), `k` ("phrase" when protected by the phrase). PBKDF2-HMAC-SHA256 (UTF-8 secret, 64 bytes), then AES-256-CTR (bytes 0 to 31, initial counter block = 12-byte nonce + 4 zero bytes) and HMAC-SHA256 over `nonce + ciphertext` (bytes 32 to 63). Content: `metadata`, `entries` (HTML with `<img src="qp:ID">`), `templates`, `trash`, `photos` (`id`, `w`, `h`, `b64` JPEG). More in `tools/README.md`.

### Run and build

Requirement: Node.js 18 or newer.

```bash
cd quentry_app_recovery
npm install            # installs Electron and electron-builder
npm start              # runs the app
npm test               # tests (node --test), no Electron needed
npm run build:win      # builds dist/Quentry-Recovery-2.0.0.exe (portable)
```

The tests use the files in `../tools/fixtures/`.

### Security

- Same algorithms as Quentry: AES-256-CTR, HMAC-SHA256, PBKDF2-HMAC-SHA256 (600,000 iterations). The phrase is neither stored nor sent.
- The page allows **no script**; the only images allowed are the backup's own (`data:`), never an Internet address.

License: MIT.
