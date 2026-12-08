#!/usr/bin/env python3
"""Contrôle de la documentation (issue #217) : le README reste une page d'accueil courte.

Vérifie : taille du fichier, longueur des lignes (hors tableaux et badges), présence du sommaire,
existence des fichiers liés et des ancres (#…) visées, dans le README ou dans un .md lié.
Usage : python3 tests/docs/verifier-readme.py [chemin du README]   (par défaut README.md à la racine)
Code de sortie 0 si tout va bien, 1 sinon ; un message par problème.
"""
import os, re, sys

TAILLE_MAX = 12 * 1024      # octets
LIGNE_MAX = 300             # caractères

def slug(titre):
    """Ancre GitHub d'un titre : minuscules, ponctuation retirée, espaces → tirets."""
    t = re.sub(r'`', '', titre.strip().lower())
    t = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', t)
    t = re.sub(r'[^\w\- ]', '', t)
    return t.replace(' ', '-')

def ancres(chemin):
    vues, res, bloc = {}, set(), False
    with open(chemin, encoding='utf-8-sig') as f:
        for ligne in f:
            if ligne.startswith('```'):
                bloc = not bloc
            m = None if bloc else re.match(r'#{1,6}\s+(.*?)\s*#*\s*$', ligne)
            if m:
                s = slug(m.group(1)); n = vues.get(s, 0); vues[s] = n + 1
                res.add(s if n == 0 else f'{s}-{n}')
    return res

def verifier(readme):
    erreurs = []
    nom = os.path.basename(readme)
    base = os.path.dirname(os.path.abspath(readme))
    taille = os.path.getsize(readme)
    if taille > TAILLE_MAX:
        erreurs.append(f'{nom} : {taille / 1024:.1f} Ko, limite {TAILLE_MAX // 1024} Ko')
    with open(readme, encoding='utf-8-sig') as f:
        lignes = f.read().split('\n')
    for i, l in enumerate(lignes, 1):
        if len(l) > LIGNE_MAX and not l.lstrip().startswith(('|', '[![')):
            erreurs.append(f'ligne {i} : {len(l)} caractères, limite {LIGNE_MAX}')
    if not any(re.match(r'#{2,3}\s+Sommaire\s*$', l) for l in lignes):
        erreurs.append('sommaire absent (titre « ## Sommaire » attendu)')
    texte = '\n'.join(lignes)
    texte = re.sub(r'```.*?```', '', texte, flags=re.S)
    texte = re.sub(r'`[^`\n]*`', '', texte)
    cache = {}
    for cible in re.findall(r'\]\(([^)\s]+)(?:\s+"[^"]*")?\)', texte) + re.findall(r'<((?:\./)?[\w./-]+\.(?:md|txt))>', texte):
        if re.match(r'^[a-z]+:', cible):          # http(s):, mailto: : hors du dépôt
            continue
        fichier, _, ancre = cible.partition('#')
        chemin = os.path.normpath(os.path.join(base, fichier)) if fichier else os.path.abspath(readme)
        if not os.path.exists(chemin):
            erreurs.append(f'lien cassé : {cible} (fichier introuvable)')
            continue
        if ancre:
            if not chemin.endswith('.md'):
                erreurs.append(f'lien cassé : {cible} (ancre dans un fichier non Markdown)')
                continue
            if chemin not in cache:
                cache[chemin] = ancres(chemin)
            if ancre not in cache[chemin]:
                erreurs.append(f'lien cassé : {cible} (ancre introuvable)')
    return erreurs

if __name__ == '__main__':
    racine = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    readme = sys.argv[1] if len(sys.argv) > 1 else os.path.join(racine, 'README.md')
    erreurs = verifier(readme)
    for e in erreurs:
        print(e)
    taille = os.path.getsize(readme)
    if erreurs:
        print(f'Documentation : {len(erreurs)} problème(s)')
        sys.exit(1)
    print(f'Documentation : README conforme ({taille / 1024:.1f} Ko)')
