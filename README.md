# Quentry Recovery

[Français](#français) | [English](#english)

## Français

Un programme Windows, et un script pour tous les ordinateurs, pour relire vos notes Quentry à partir d'une sauvegarde
`.qb`, par exemple après avoir changé de téléphone ou désinstallé l'application. Les deux sont open source : leur code
est dans ce dépôt (`tools/` pour le script, `quentry-recovery-app/` pour le programme Windows).

### Ce qui est récupéré
- Vos notes des deux carnets (PRO et PRIVÉ), avec leur date, en texte lisible et en page HTML mise en forme.
- **Les photos de vos notes**, en fichiers `.jpg`, reliées à leur note.
- Vos modèles de notes personnels.
- La corbeille (notes supprimées depuis moins de 30 jours), avec ses photos.

Une sauvegarde ne contient pas l'historique des versions d'une note, ni les réglages, ni le PIN de l'application.

### Le secret à taper
- Sauvegarde faite avec Quentry 2.1 : **la phrase de sauvegarde de 6 mots** notée sur papier. Les majuscules et les
  espaces en trop ne comptent pas.
- Sauvegarde plus ancienne : le PIN ou le mot de passe choisi au moment de la sauvegarde.

### Sans le programme Windows (Windows, Mac ou Linux, avec Python 3)

```
pip install pycryptodome
python tools/quentry_recovery.py ma-sauvegarde.qb
```

Tapez ensuite la phrase de 6 mots (ou l'ancien PIN). Vos notes arrivent dans un dossier `recovered_...` : ouvrez
`index.html` pour tout parcourir, les photos sont dans `photos/`. Le script est ici :
[tools/quentry_recovery.py](tools/quentry_recovery.py).

### Le programme Windows

Téléchargez [`Quentry-Recovery-2.0.0.exe`](https://github.com/Idento/Quentry/raw/main/Quentry-Recovery-2.0.0.exe) et
lancez-le. Il n'y a rien à installer.

Pour vérifier que le fichier est bien celui publié ici, tapez `certutil -hashfile Quentry-Recovery-2.0.0.exe SHA256`
dans un terminal : l'empreinte doit être `c935803990d2852b6fdbd567b33d2cf4d479293e958ba8425fe6694c94acf9bf`.

Au premier lancement, Windows affiche sans doute un avertissement : le programme n'est pas signé numériquement (un
certificat coûte cher pour un petit projet gratuit). Cliquez sur « Informations complémentaires » puis « Exécuter quand
même ». Vous pouvez aussi le construire vous-même à partir du code (voir `quentry-recovery-app/README.md`).

1. Choisissez le fichier `.qb` exporté depuis Quentry.
2. Tapez la phrase de 6 mots (ou l'ancien PIN).
3. Vos notes s'affichent avec leur mise en forme et leurs photos ; la corbeille et les modèles ont leur onglet.
4. « Enregistrer notes et photos » écrit tout sur votre ordinateur (notes, photos, modèles, corbeille, `index.html`).

### Sécurité

Le programme et le script ne se connectent jamais à Internet : tout se passe sur votre ordinateur. La phrase (ou le PIN)
n'est gardée en mémoire que le temps de déchiffrer la sauvegarde, elle n'est enregistrée nulle part.

La sauvegarde est chiffrée en AES-256-CTR avec un contrôle d'intégrité HMAC-SHA256 ; la clé est dérivée de la phrase par
PBKDF2-HMAC-SHA256 avec 600 000 itérations. Sans la phrase, personne ne peut ouvrir la sauvegarde, ni vous ni nous.

### Licence

MIT, voir [LICENSE](LICENSE).

## English

A Windows program, and a script for any computer, to read your Quentry notes from a `.qb` backup, for example after
changing phones or uninstalling the app. Both are open source: their code is in this repository (`tools/` for the
script, `quentry-recovery-app/` for the Windows program).

### What is recovered
- Your notes from both notebooks (PRO and PRIVATE), with their date, as readable text and as a formatted HTML page.
- **The photos in your notes**, as `.jpg` files, linked to their note.
- Your own note templates.
- The trash (notes deleted less than 30 days ago), with its photos.

A backup does not contain a note's version history, the settings, or the app PIN.

### What to type
- Backup made with Quentry 2.1: **the 6-word backup phrase** you wrote down. Capital letters and extra spaces do not
  matter.
- Older backup: the PIN or password chosen when the backup was made.

### Without the Windows program (Windows, Mac or Linux, with Python 3)

```
pip install pycryptodome
python tools/quentry_recovery.py my-backup.qb
```

Then type the 6-word phrase (or the old PIN). Your notes land in a `recovered_...` folder: open `index.html` to browse
everything; photos are in `photos/`. The script is here: [tools/quentry_recovery.py](tools/quentry_recovery.py).

### The Windows program

Download [`Quentry-Recovery-2.0.0.exe`](https://github.com/Idento/Quentry/raw/main/Quentry-Recovery-2.0.0.exe) and run
it. Nothing to install.

To check the file is the one published here, run `certutil -hashfile Quentry-Recovery-2.0.0.exe SHA256` in a terminal:
the fingerprint must be `c935803990d2852b6fdbd567b33d2cf4d479293e958ba8425fe6694c94acf9bf`.

On first launch Windows will probably show a warning: the program is not digitally signed (a certificate is expensive for
a small free project). Click "More info" then "Run anyway". You can also build it yourself from the code (see
`quentry-recovery-app/README.md`).

The program's screens are in French for now.

1. Choose the `.qb` file exported from Quentry.
2. Type the 6-word phrase (or the old PIN).
3. Your notes appear with their formatting and photos; the trash ("Corbeille") and templates ("Modèles") have their own
   tab.
4. "Enregistrer notes et photos" (save notes and photos) writes everything to your computer (notes, photos, templates, trash, `index.html`).

### Security

The program and the script never connect to the Internet: everything happens on your computer. The phrase (or PIN) is
kept in memory only while the backup is decrypted; it is never stored.

The backup is encrypted with AES-256-CTR with an HMAC-SHA256 integrity check; the key is derived from the phrase with
PBKDF2-HMAC-SHA256 and 600,000 iterations. Without the phrase, nobody can open the backup, not you and not us.

### License

MIT, see [LICENSE](LICENSE).
