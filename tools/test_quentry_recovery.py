"""
Tests de l'outil de récupération (sauvegardes Quentry 2.0 et 2.1 : notes, photos, modèles, corbeille).
Lancer : python -m unittest tools/test_quentry_recovery.py
Les fichiers d'essai de tools/fixtures/ sont fabriqués par le vrai code de l'appli
(jest, __tests__/recoveryFixtures.test.ts) : aucune donnée réelle.
"""
import base64
import json
import os
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import quentry_recovery as qr  # noqa: E402

FIX = os.path.join(os.path.dirname(__file__), 'fixtures')
PHRASE_TAPEE = '  Clairon  RECYCLER taureau voile officier buvette '


def _read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def _expected():
    with open(os.path.join(FIX, 'v21x-expected.json'), encoding='utf-8') as f:
        return json.load(f)


class SaveTrashTests(unittest.TestCase):
    def test_corbeille_sortie_dans_son_propre_dossier(self):
        data = {
            'entries': [],
            'trash': [{
                'id': 't1', 'createdAt': '2026-10-01T08:00:00.000Z', 'content': '<p>Note supprimee</p>',
                'category': 'pro', 'deletedAt': '2026-11-10T08:00:00.000Z',
            }],
        }
        with tempfile.TemporaryDirectory() as out:
            count = qr.save_trash(data, out)
            self.assertEqual(count, 1)
            with open(os.path.join(out, 'corbeille', 'trash.json'), encoding='utf-8') as f:
                self.assertEqual(json.load(f), data['trash'])
            txts = [n for n in os.listdir(os.path.join(out, 'corbeille')) if n.endswith('.txt')]
            self.assertEqual(len(txts), 1)
            with open(os.path.join(out, 'corbeille', txts[0]), encoding='utf-8') as f:
                text = f.read()
            self.assertIn('Deleted: ' + qr.format_local('2026-11-10T08:00:00.000Z'), text)
            self.assertIn('Note supprimee', text)
            self.assertNotIn('<p>', text)

    def test_ancien_fichier_sans_corbeille_rien_cree(self):
        with tempfile.TemporaryDirectory() as out:
            self.assertEqual(qr.save_trash({'entries': []}, out), 0)
            self.assertFalse(os.path.exists(os.path.join(out, 'corbeille')))

    def test_entree_abimee_ignoree(self):
        with tempfile.TemporaryDirectory() as out:
            self.assertEqual(qr.save_trash({'trash': [None, 'x', {'id': 'y'}]}, out), 0)


class SecretCandidatesTests(unittest.TestCase):
    """PIN ou phrase de sauvegarde (Quentry 2.1.0) : tel quel d'abord, puis forme simplifiée."""

    def test_phrase_avec_majuscule_et_espaces(self):
        self.assertEqual(qr.secret_candidates('  Tulipe  riviere balcon orage pinceau '),
                         ['  Tulipe  riviere balcon orage pinceau ', 'tulipe riviere balcon orage pinceau'])

    def test_pin_inchange(self):
        self.assertEqual(qr.secret_candidates('2580'), ['2580'])

    def test_ancien_mot_de_passe_avec_majuscules_essaye_tel_quel_d_abord(self):
        self.assertEqual(qr.secret_candidates('MonMotDePasse')[0], 'MonMotDePasse')


def _backup_with_phrase(phrase: str, data: dict) -> str:
    """Fichier .qb au format de l'appli 2.1.x (dérivation standard), protégé par une phrase."""
    salt, nonce = os.urandom(32), os.urandom(12)
    key = qr.pbkdf2_derive(phrase, salt, 1000)
    ciphertext = qr.aes_ctr_decrypt(json.dumps(data).encode('utf-8'), key[:32], nonce)  # CTR : même opération
    tag = qr.hmac_sha256(key[32:], nonce + ciphertext)
    b64 = lambda b: base64.b64encode(b).decode()
    return json.dumps({'v': '3.0', 's': b64(salt), 'n': b64(nonce), 'c': b64(ciphertext), 't': b64(tag), 'i': 1000})


class PhraseDeSixMotsTests(unittest.TestCase):
    """Phrase de sauvegarde de 6 mots."""

    phrase = 'acompte potager ventouse erreur cogner girafe'

    def test_sauvegarde_ouverte_avec_les_6_mots_tapes_avec_majuscule_et_espaces(self):
        fichier = _backup_with_phrase(self.phrase, {'entries': [{'id': 'a', 'content': '<p>Note</p>'}]})
        texte = qr.decrypt_backup_any(fichier, '  Acompte potager  ventouse erreur cogner girafe ')
        self.assertEqual(json.loads(texte)['entries'][0]['content'], '<p>Note</p>')

    def test_phrase_anglaise_ouverte(self):
        anglaise = 'abandon zoo ability vessel tragic orbit'
        fichier = _backup_with_phrase(anglaise, {'entries': [{'id': 'b', 'content': '<p>Note</p>'}]})
        texte = qr.decrypt_backup_any(fichier, ' Abandon zoo ability  vessel tragic orbit')
        self.assertEqual(json.loads(texte)['entries'][0]['id'], 'b')

    def test_cinq_mots_seulement_refuse(self):
        fichier = _backup_with_phrase(self.phrase, {'entries': []})
        self.assertIsNone(qr.decrypt_backup_any(fichier, 'acompte potager ventouse erreur cogner'))


class AesSansBibliothequeTests(unittest.TestCase):
    """L'AES en Python pur (si pycryptodome manque) donne les mêmes octets que la norme (vecteur FIPS-197 C.3)."""

    def test_vecteur_fips_197(self):
        key = bytes(range(32))
        block = bytes.fromhex('00112233445566778899aabbccddeeff')
        self.assertEqual(qr.aes256_encrypt_block_pure(key, block).hex(), '8ea2b7ca516745bfeafc49904b496089')

    def test_ctr_pur_identique_au_ctr_de_la_bibliotheque(self):
        key, nonce = os.urandom(32), os.urandom(12)
        data = os.urandom(1000)
        self.assertEqual(qr.aes_ctr_pure(data, key, nonce), qr.aes_ctr_decrypt(data, key, nonce))


class RecuperationComplete21xTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = os.path.join(cls.tmp.name, 'sortie')
        cls.summary = qr.recover(os.path.join(FIX, 'v21x-phrase.qb'), PHRASE_TAPEE, cls.out)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_compte(self):
        s = self.summary
        self.assertEqual((s['entries'], s['photos'], s['templates'], s['trash']), (3, 3, 1, 1))

    def test_photos_ecrites_octet_pour_octet(self):
        photos = _expected()['photos']
        self.assertEqual(len(photos), 3)
        for p in photos:
            with open(os.path.join(self.out, 'photos', p['id'] + '.jpg'), 'rb') as f:
                self.assertEqual(f.read(), base64.b64decode(p['b64']))

    def _files(self, folder, ext):
        d = os.path.join(self.out, folder)
        return sorted(n for n in os.listdir(d) if n.endswith(ext) and n != 'index.html')

    def test_noms_uniques_deux_notes_meme_minute_meme_carnet(self):
        self.assertEqual(len(self._files('', '.html')), 3)
        self.assertEqual(len(self._files('', '.txt')), 3)

    def _find(self, folder, needle, ext):
        d = os.path.join(self.out, folder)
        for n in sorted(os.listdir(d)):
            if n.endswith(ext) and needle in _read(os.path.join(d, n)):
                return _read(os.path.join(d, n))
        self.fail('introuvable : ' + needle)

    def test_html_liens_vers_les_photos(self):
        html = self._find('', 'Balade au bord du lac', '.html')
        self.assertIn('<img src="photos/p1abc2def3.jpg"', html)
        self.assertNotIn('qp:', html)
        self.assertIn('Content-Security-Policy', html)
        deux = self._find('', 'Deux photos du chantier', '.html')
        self.assertIn('photos/p2ghi4jkl5.jpg', deux)
        self.assertIn('photos/p3mno6pqr7.jpg', deux)

    def test_txt_texte_lisible_et_liste_des_photos(self):
        txt = self._find('', 'Balade au bord du lac', '.txt')
        self.assertNotIn('<', txt)
        self.assertIn('Le matin, très calme.', txt)
        self.assertIn('Favorite: yes', txt)
        self.assertIn('Modified: ' + qr.format_local('2026-03-15T09:00:00.000Z'), txt)
        self.assertIn('[photo : photos/p1abc2def3.jpg]', txt)
        courses = self._find('', 'Courses de la semaine', '.txt')
        self.assertIn('[x] Pain', courses)
        self.assertIn('[ ] Lait', courses)
        self.assertIn('Pommes & poires', courses)
        self.assertIn('- Noix', courses)
        deux = self._find('', 'Deux photos du chantier', '.txt')
        self.assertIn('[photo : photos/p2ghi4jkl5.jpg]', deux)
        self.assertIn('[photo : photos/p3mno6pqr7.jpg]', deux)

    def test_corbeille_avec_sa_photo(self):
        html = self._find('corbeille', 'Note jetée', '.html')
        self.assertIn('<img src="../photos/p1abc2def3.jpg"', html)
        txt = self._find('corbeille', 'Note jetée', '.txt')
        self.assertIn('Deleted: ' + qr.format_local('2026-11-20T09:00:00.000Z'), txt)
        self.assertIn('[photo : ../photos/p1abc2def3.jpg]', txt)
        self.assertTrue(os.path.exists(os.path.join(self.out, 'corbeille', 'trash.json')))

    def test_modele(self):
        self.assertTrue(os.path.exists(os.path.join(self.out, 'templates.json')))
        self.assertEqual(os.listdir(os.path.join(self.out, 'templates')), ['compte-rendu.html'])

    def test_index_html_liste_tout(self):
        index = _read(os.path.join(self.out, 'index.html'))
        for note in self._files('', '.html'):
            self.assertIn('href="%s"' % note, index)
        for note in self._files('corbeille', '.html'):
            self.assertIn('href="corbeille/%s"' % note, index)
        self.assertIn('href="templates/compte-rendu.html"', index)
        self.assertIn('Balade au bord du lac', index)


class SauvegardeDeLaDeuxZeroZeroTests(unittest.TestCase):
    def test_ancien_pin_2580(self):
        with tempfile.TemporaryDirectory() as out:
            s = qr.recover(os.path.join(FIX, 'v200-pin2580.qb'), '2580', out)
            self.assertEqual((s['entries'], s['templates'], s['photos'], s['trash']), (2, 1, 0, 0))
            self.assertTrue(os.path.exists(os.path.join(out, 'index.html')))
            self.assertFalse(os.path.exists(os.path.join(out, 'photos')))
            self.assertEqual(len([n for n in os.listdir(out) if n.endswith('.txt')]), 2)


class MauvaisePhraseTests(unittest.TestCase):
    def test_echec_rapide_et_message_clair(self):
        t0 = time.time()
        with tempfile.TemporaryDirectory() as out:
            with self.assertRaises(qr.RecoveryError) as ctx:
                qr.recover(os.path.join(FIX, 'v21x-phrase.qb'), 'une mauvaise phrase de six mots', out)
            self.assertFalse(os.path.exists(os.path.join(out, 'index.html')))
        self.assertLess(time.time() - t0, 5)
        self.assertIn('incorrect', str(ctx.exception))

    def test_ancien_format_seulement_pour_les_versions_2(self):
        self.assertEqual(qr.modes_to_try('3.0'), [False])
        self.assertEqual(qr.modes_to_try('2.0'), [True, False])
        self.assertEqual(qr.modes_to_try('2.9'), [True, False])


class HtmlVersTexteTests(unittest.TestCase):
    def test_paragraphes_listes_cases(self):
        html = ('<h1>Titre</h1><p>Un &amp; deux</p><ol><li><p>a</p></li><li><p>b</p></li></ol>'
                '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>fait</p></li></ul><p>a<br>b</p>')
        self.assertEqual(qr.html_to_text(html).splitlines(),
                         ['Titre', '', 'Un & deux', '', '1. a', '2. b', '', '[x] fait', '', 'a', 'b'])


if __name__ == '__main__':
    unittest.main()
