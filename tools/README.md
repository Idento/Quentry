# Quentry Recovery Tool (script Python) 2.0.0

Français ci-dessous. English version further down.

---

## Français

Script open source qui ouvre une sauvegarde Quentry (`.qb`) sans l'appli et écrit tout ce qu'elle contient dans un dossier.

### Ce qui est récupéré

Sauvegardes faites par Quentry 2.0 et 2.1 :

- les **notes** : un fichier `.txt` (le texte lisible, listes et cases cochées `[x]` / `[ ]` comprises) et un fichier `.html` (la note mise en forme, avec ses photos) par note ;
- les **photos** : un fichier `photos/<id>.jpg` par photo, tel quel (octet pour octet) ;
- vos **modèles de notes** personnels ;
- la **corbeille** (notes supprimées depuis moins de 30 jours), avec ses photos ;
- les favoris, la date de création et la date de modification de chaque note ;
- un `index.html` à la racine du dossier, qui liste toutes les notes (liens).

Ouvre la sauvegarde avec la **phrase de 6 mots** (Quentry 2.1), ou avec le **PIN / mot de passe** d'une ancienne sauvegarde (Quentry 2.0). Majuscules et espaces en trop dans la phrase n'ont pas d'importance.

### Ce qui n'est PAS dans une sauvegarde

L'historique des versions d'une note, les réglages de l'appli, le PIN et les modèles inclus d'origine ne sont jamais écrits dans le fichier `.qb` : aucun outil ne peut les récupérer. Une sauvegarde faite depuis l'espace leurre ne contient que le leurre.

### Prérequis et lancement

- Python 3.7 ou plus récent.
- Recommandé : `pip install pycryptodome`. Sans lui, le script marche quand même (AES en Python pur), mais plus lentement quand la sauvegarde contient beaucoup de photos.

```bash
python quentry_recovery.py ma_sauvegarde.qb            # écrit dans recovered_<nom>_<date>/
python quentry_recovery.py ma_sauvegarde.qb mon_dossier # ou dans le dossier de votre choix
```

Le script demande la phrase (elle ne s'affiche pas). Une mauvaise phrase est refusée en quelques secondes, sans rien écrire. Ouvrez ensuite `index.html` dans votre navigateur.

Tests : `python -m unittest tools/test_quentry_recovery.py` (les fichiers d'essai de `tools/fixtures/` sont fabriqués par le vrai code de l'appli, sans donnée réelle).

### Dossier produit

```
recovered_<nom>_<date>/
├── index.html                    # liste de tout, avec liens
├── all_entries.json              # toutes les notes, en JSON
├── 2026-01-15_09-30_prive.txt    # une note : texte lisible + liste des photos
├── 2026-01-15_09-30_prive.html   #            la même, mise en forme, photos affichées
├── 2026-01-15_09-30_prive_2.txt  # deux notes de la même minute : un numéro est ajouté, rien n'est écrasé
├── photos/<id>.jpg
├── templates.json, templates/    # vos modèles
└── corbeille/                    # notes supprimées (.txt, .html, trash.json) ; leurs photos sont dans ../photos/
```

Les heures des fichiers et des pages sont en heure locale de l'ordinateur ; le JSON garde les dates d'origine (UTC).

### Format du fichier .qb

Fichier JSON : `v` (« 3.0 »), `s` (sel, 32 octets), `n` (nonce, 12 octets), `c` (chiffré), `t` (HMAC-SHA256), `i` (nombre de tours : **600 000**), `k` (« phrase » si la sauvegarde est protégée par la phrase ; hors HMAC, sert seulement à savoir quoi demander). Les champs binaires sont en base64.

- Dérivation : PBKDF2-HMAC-SHA256, secret en UTF-8, 600 000 tours, 64 octets (32 pour AES, 32 pour le HMAC).
- Chiffrement : AES-256-CTR, bloc de départ = nonce (12 octets) + compteur de 4 octets à 0.
- Authentification : HMAC-SHA256 de `nonce + chiffré` (encrypt-then-MAC).
- Secret : la phrase de 6 mots, normalisée (NFC, espaces simples, minuscules) ; pour une ancienne sauvegarde, le PIN ou le mot de passe tel quel.
- Contenu déchiffré (JSON) : `metadata` (version du format, `createdAt`, nombres de notes, de modèles et de corbeille), `entries` (`id`, `createdAt`, `updatedAt`, `content` en HTML avec `<img src="qp:ID">` pour les photos, `category` pro/privé, `favorite`), `templates` (vos modèles), `trash` (notes + `deletedAt`), `photos` (`id`, `w`, `h`, `b64` = JPEG en base64).
- Seules les sauvegardes dont l'en-tête dit `v` « 2.x » (très anciennes versions) peuvent demander l'ancien calcul non standard, lent en Python ; pour toutes les autres, une mauvaise phrase échoue tout de suite.

### Sécurité

Le script ne se connecte à aucun réseau et ne garde pas la phrase. Les pages `.html` écrites interdisent tout script et toute image qui ne vient pas du dossier.

Si vous avez oublié la phrase, personne ne peut ouvrir la sauvegarde : c'est voulu.

Licence : MIT.

---

## English

Open-source script that opens a Quentry backup (`.qb`) without the app and writes everything it contains to a folder.

### What is recovered

Backups made by Quentry 2.0 and 2.1:

- **notes**: per note, a `.txt` file (readable text, with lists and ticked boxes `[x]` / `[ ]`) and an `.html` file (the formatted note, with its photos);
- **photos**: one `photos/<id>.jpg` per photo, byte for byte;
- your personal **note templates**;
- the **trash** (notes deleted less than 30 days before the backup), with its photos;
- favourites, creation date and modification date of each note;
- an `index.html` at the root of the folder, listing every note (links).

The backup opens with the **6-word phrase** (Quentry 2.1) or with the **PIN / password** of an older backup (Quentry 2.0). Capital letters and extra spaces in the phrase do not matter.

### What is NOT in a backup

A note's version history, the app settings, the PIN and the built-in templates are never written to the `.qb` file: no tool can recover them. A backup made from the decoy space only contains the decoy.

### Requirements and usage

- Python 3.7 or newer.
- Recommended: `pip install pycryptodome`. Without it the script still works (pure-Python AES) but is slower when the backup holds many photos.

```bash
python quentry_recovery.py my_backup.qb             # writes to recovered_<name>_<date>/
python quentry_recovery.py my_backup.qb my_folder   # or to the folder of your choice
```

The script asks for the phrase (not echoed). A wrong phrase is refused within a few seconds and nothing is written. Then open `index.html` in your browser.

Tests: `python -m unittest tools/test_quentry_recovery.py` (the files in `tools/fixtures/` are made by the app's real code and contain no real data).

### Output folder

See the tree above. Two notes made in the same minute get a number (`_2`): nothing is overwritten. File and page times are in the computer's local time; the JSON keeps the original (UTC) dates.

### The .qb file format

JSON file: `v` ("3.0"), `s` (salt, 32 bytes), `n` (nonce, 12 bytes), `c` (ciphertext), `t` (HMAC-SHA256), `i` (iterations: **600,000**), `k` ("phrase" when the backup is protected by the phrase; outside the HMAC, it only tells what to ask for). Binary fields are base64.

- Key derivation: PBKDF2-HMAC-SHA256, secret as UTF-8, 600,000 iterations, 64 bytes (32 for AES, 32 for the HMAC).
- Encryption: AES-256-CTR, initial counter block = nonce (12 bytes) + 4-byte counter at 0.
- Authentication: HMAC-SHA256 over `nonce + ciphertext` (encrypt-then-MAC).
- Secret: the 6-word phrase, normalised (NFC, single spaces, lower case); for an older backup, the PIN or password as is.
- Decrypted content (JSON): `metadata` (format version, `createdAt`, counts), `entries` (`id`, `createdAt`, `updatedAt`, `content` as HTML with `<img src="qp:ID">` for photos, `category` pro/private, `favorite`), `templates`, `trash` (notes + `deletedAt`), `photos` (`id`, `w`, `h`, `b64` = base64 JPEG).
- Only files whose header says `v` "2.x" (very old versions) may need the old non-standard derivation, which is slow in Python; for every other file a wrong phrase fails immediately.

### Security

The script uses no network and does not keep the phrase. The written `.html` pages forbid scripts and any image that does not come from the folder.

If you forgot the phrase, nobody can open the backup: this is by design.

License: MIT.
