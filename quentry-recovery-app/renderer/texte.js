// Textes de l'écran : accords, nom du carnet, aperçu d'une note, résumés d'ouverture et d'export.
// Chargé par la page (window.Texte) et par les tests (require).
(function (racine) {
    function compte(n, un, plusieurs) {
        return `${n} ${n > 1 ? plusieurs : un}`;
    }

    // Les deux carnets de Quentry : « pro » et « prive » dans la sauvegarde, « privé » à l'écran.
    function carnet(code) {
        return (code || 'prive') === 'prive' ? 'privé' : code;
    }

    // Aperçu d'une ligne : le titre, un point médian, puis le début du texte ; coupé à 60 signes avec « … ».
    function apercu(texte, max = 60) {
        const lignes = String(texte || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
        if (!lignes.length) return '';
        const brut = lignes.length > 1 ? `${lignes[0]} · ${lignes.slice(1).join(' ')}` : lignes[0];
        return brut.length <= max ? brut : brut.slice(0, max).trimEnd() + '…';
    }

    // « a, b et c »
    function enumere(parts) {
        return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}` : parts[0];
    }

    // Toujours le même ordre : notes, photos, modèles, corbeille.
    function liste(n, corbeille) {
        const parts = [compte(n.notes, 'note', 'notes')];
        if (n.photos) parts.push(compte(n.photos, 'photo', 'photos'));
        if (n.modeles) parts.push(compte(n.modeles, 'modèle', 'modèles'));
        if (n.corbeille) parts.push(`${compte(n.corbeille, 'note', 'notes')} ${corbeille}`);
        return enumere(parts);
    }

    function resumeOuverture(n) {
        return `Tout est là : ${liste(n, 'dans la corbeille')}.`;
    }

    function resumeDossier(r) {
        const quoi = liste({ notes: r.entries, photos: r.photos, modeles: r.templates, corbeille: r.trash }, 'de la corbeille');
        const verbe = (r.entries + (r.photos || 0) + (r.templates || 0) + (r.trash || 0)) > 1 ? 'sont' : 'est';
        return `C'est fait : ${quoi} ${verbe} dans le dossier ${r.outDir}, qui vient de s'ouvrir. Double-cliquez sur index.html pour tout lire.`;
    }

    function resumeJson(r) {
        const chemin = String(r.path || '');
        const coupe = Math.max(chemin.lastIndexOf('/'), chemin.lastIndexOf('\\'));
        const dossier = chemin.slice(0, coupe), nom = chemin.slice(coupe + 1);
        const fichiers = [`${nom} (notes)`];
        if (r.templatesExported) fichiers.push(`templates.json (${compte(r.templatesExported, 'modèle', 'modèles')})`);
        if (r.trashExported) fichiers.push(`corbeille.json (${compte(r.trashExported, 'note', 'notes')})`);
        return `Enregistré dans ${dossier} : ${enumere(fichiers)}. Ce format sert aux outils informatiques ; pour lire vos notes, préférez « Enregistrer notes et photos ».`;
    }

    const Texte = { compte, carnet, apercu, resumeOuverture, resumeDossier, resumeJson };
    if (typeof module !== 'undefined' && module.exports) module.exports = Texte;
    else racine.Texte = Texte;
})(typeof window !== 'undefined' ? window : globalThis);
