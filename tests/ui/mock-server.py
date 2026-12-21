# Faux serveur pour les tests d'interface : imite serveur-prism.ps1 (clé de session,
# session Jira, relais en lecture seule, API du découpage INVEST) et un Jira Cloud
# à 3 niveaux (Epic → Feature → Story). Usage : python3 mock-server.py <dossier outil> <port>
import http.server, json, os, sys, base64, urllib.parse, re, hashlib
ROOT = sys.argv[1]; PORT = int(sys.argv[2]); KEY = 'k' * 32
LOG = []
T = {"Epic": 2, "Feature": 1, "Story": 0, "Bug": 0, "Sous-tâche": -1}
def it(name): return {"name": name, "hierarchyLevel": T[name], "subtask": name == "Sous-tâche"}
def st(cat): return {"name": {"new": "À faire", "indeterminate": "En cours", "done": "Terminé"}[cat], "statusCategory": {"key": cat}}
R1 = {"name": "R1", "releaseDate": "2026-12-15"}; R2 = {"name": "R2", "releaseDate": "2027-03-31"}
# Sprints : stories de PAY-10 dans le sprint actif ; celles de PAY-11 dans un sprint clos et un sprint futur (donc hors sprint actif)
SP11 = {"id": 11, "name": "Sprint 11", "state": "closed"}; SP12 = {"id": 12, "name": "Sprint 12", "state": "active"}; SP13 = {"id": 13, "name": "Sprint 13", "state": "future"}
SP9 = {"id": 9, "name": "Sprint 9", "state": "closed"}; SP10 = {"id": 10, "name": "Sprint 10", "state": "closed"}
SPRINTS = {"PAY-10": [SP12], "PAY-11": [SP11, SP13]}
I = []
# Date de création (champ « created ») : récente pour tous, sauf ce que change la variante « sante »
import time as _t, datetime as _dt
# Date du jour figée (PRISM_TEST_TODAY=AAAA-MM-JJ, un mercredi dans run-tests.sh) : les résultats en jours ouvrés ne dépendent plus du jour où le test tourne.
# L'heure garde son cours ; le même décalage est appliqué à Date dans la page (voir la page servie) et aux dates calculées ici.
_fix = os.environ.get('PRISM_TEST_TODAY', '')
_off = 0
if _fix:
    _n = _dt.datetime.now(); _off = (_dt.datetime.combine(_dt.date.fromisoformat(_fix), _n.time()) - _n).total_seconds()
_now = lambda: _t.time() + _off
ago = lambda d: _t.strftime('%Y-%m-%dT09:00:00.000+0200', _t.localtime(_now() - d * 86400))
day = lambda d: _t.strftime('%Y-%m-%d', _t.localtime(_now() + d * 86400))
def add(key, summary, t, cat="new", parent=None, **f):
    fields = {"summary": summary, "issuetype": it(t), "status": st(cat), "labels": f.pop("labels", []), "components": [{"name": c} for c in f.pop("components", [])],
              "fixVersions": f.pop("fixVersions", []), "issuelinks": f.pop("links", []), "duedate": f.pop("due", None), "created": f.pop("created", ago(10)),
              "resolutiondate": f.pop("resolved", ago(5) if cat == "done" else None)}
    if parent: fields["parent"] = {"key": parent}
    fields.update(f); I.append({"key": key, "id": str(10000 + len(I)), "fields": fields})
# Taille des Epics / Features en jours : champ « Effort » (customfield_10070), renseigné sur quelques tickets
add("PAY-1", "Payer avec son mobile", "Epic", "indeterminate", customfield_10070=120)
add("PAY-2", "Gérer ses litiges", "Epic")
add("PAY-3", "Piloter l'activité", "Epic", "done")
feats = [("PAY-10", "Paiement QR code", "PAY-1", "2026-09-01", "2026-11-30", "Alpha"), ("PAY-11", "Paiement sans contact", "PAY-1", "2026-11-01", "2027-01-31", "Alpha"),
         ("PAY-12", "Plafonds de paiement", "PAY-1", "2026-10-15", None, "Bêta"), ("PAY-13", "Déclarer un litige", "PAY-2", None, "2027-02-28", "Gamma"),
         ("PAY-14", "Suivre un litige", "PAY-2", None, None, "Gamma"), ("PAY-15", "Tableau de bord", "PAY-3", "2026-06-01", "2026-08-31", "Delta"),
         ("PAY-16", "Exports comptables", "PAY-3", None, None, "Delta")]
for k, s, p, sd, due, team in feats:
    links = []
    if k == "PAY-10": links.append({"type": {"name": "Blocks", "inward": "is blocked by", "outward": "blocks"}, "outwardIssue": {"key": "PAY-12"}})
    if k == "PAY-13": links.append({"type": {"name": "Blocks", "inward": "is blocked by", "outward": "blocks"}, "inwardIssue": {"key": "PAY-11"}})
    add(k, s, "Feature", "done" if p == "PAY-3" else "indeterminate" if k in ("PAY-10", "PAY-12") else "new", p, customfield_10015=sd, due=due,
        customfield_10001={"id": "t", "name": team}, links=links, components=["Mobile" if p == "PAY-1" else "Back-office"],
        customfield_10070={"PAY-10": 45, "PAY-12": 12.5}.get(k))
n = 100
for k, s, p, sd, due, team in feats:
    for j in range(5):
        cat = "done" if (p == "PAY-3" or (k == "PAY-10" and j < 3)) else "indeterminate" if j == 0 else "new"
        add(f"PAY-{n}", f"Story {j+1} de {s}", "Bug" if j == 4 else "Story", cat, k, customfield_10016=[1, 2, 3, 5, 8][j],
            fixVersions=[R1] if j < 2 else [R2] if j < 4 else [], customfield_10050=[8, 5, None, 3, 13][j], customfield_10053=[3, 5, 8, 2, 1][j],
            customfield_10020=SPRINTS.get(k))
        n += 1
for j in range(3): add(f"PAY-{200+j}", f"Story orpheline {j+1}", "Story")
add("PAY-300", "Sous-tâche technique", "Sous-tâche", "new", "PAY-100")
import copy, time, threading
BASE = copy.deepcopy(I)
# Valeurs écrites par « Envoyer vers Jira » : gardées quand une variante simule des changements faits par d'autres
WRITES = {}
# Historique des statuts, fabriqué d'après le ticket (avec l'auteur, que Prism ne doit jamais garder) ; CL_TRUNC : tickets dont la recherche
# ne renvoie qu'une ligne d'historique ('ok' : le repli par ticket aboutit, '500' : il échoue)
CL_TRUNC = {"PAY-100": "ok", "PAY-101": "500"}
def changelog_of(x):
    if not x: return []
    cat = x["fields"]["status"]["statusCategory"]["key"]; who = {"displayName": "Camille Secrète", "accountId": "abc123"}
    mk = lambda d, a, b: {"id": "h" + d, "created": d, "author": who, "items": [{"field": "assignee", "fromString": None, "toString": "Paul Caché"}, {"field": "status", "fromString": a, "toString": b}]}
    if cat == "new": return []
    hs = [mk(x["fields"]["created"], "À faire", "En cours")]
    if cat == "done": hs.append(mk(x["fields"]["resolutiondate"], "En cours", "Terminé"))
    return hs
# Type du board du projet (GET /rest/agile/1.0/board) : 'scrum' par défaut, 'kanban' (variantes « kanban » et « kanban-historique »), None : aucun board lisible
BOARD = {'type': 'scrum'}
# Sprints du board en plus de ceux des tickets (variante « sprint-vide » : un sprint à venir sans ticket) ; 'unreadable' : le board répond 404
BOARD_SPRINTS = {'extra': [], 'unreadable': False}
# Second tableau (variante « deux-tableaux ») : un autre espace qui ressemble au premier (même nom de tableau), de type Kanban,
# dont le filtre Jira (102) ne garde que les tickets de numéro impair ; le filtre du premier tableau (101) garde tout
BOARD2 = {'on': False}
BOARD_FILTER = {1: 101, 2: 102}
def board_list():
    out = [{"id": 1, "name": "Tableau PAY", "type": BOARD['type'], "location": {"projectId": 10000, "projectKey": "PAY", "displayName": "Paiement (PAY)"}}] if BOARD['type'] else []
    if BOARD2['on']: out.append({"id": 2, "name": "Tableau PAY", "type": "kanban", "location": {"projectId": 10001, "projectKey": "PAY", "displayName": "Paiement bis (PAY)"}})
    return out
def variant(name):
    # Route de test seulement (POST /__test/jira) : simule des changements dans Jira entre deux lectures
    I[:] = copy.deepcopy(BASE)
    BOARD['type'] = 'kanban' if name in ('kanban', 'kanban-historique') else None if name in ('kanban-sans-board', 'scrum-sans-board') else 'scrum'
    BOARD_SPRINTS['unreadable'] = name == 'sprint-board-illisible'
    BOARD2['on'] = name == 'deux-tableaux'
    BOARD_SPRINTS['extra'] = [{"id": 15, "name": "Sprint 15", "state": "future", "boardId": 1, "goal": "Objectif du sprint vide"}] if name == 'sprint-vide' else []
    get = lambda k: next(x for x in I if x['key'] == k)
    for k, f in WRITES.items(): get(k)['fields'].update(f)
    if name == 'sante':
        # Santé du backlog : epic qui finit avant une de ses features, statuts parent / enfants incohérents,
        # version dont la date est passée, ticket ancien
        get('PAY-1')['fields']['duedate'] = '2026-12-31'
        get('PAY-125')['fields']['status'] = st('new')
        for k in range(120, 125): get(f'PAY-{k}')['fields']['status'] = st('done')
        get('PAY-105')['fields']['fixVersions'] = [{"name": "R0", "releaseDate": day(-30)}]
        get('PAY-201')['fields']['created'] = ago(200)
        # Tickets reportés de sprint en sprint : PAY-105 (3 sprints clos), PAY-106 (2, au format texte de l'ancienne API),
        # PAY-108 terminé malgré 3 sprints clos (ignoré)
        get('PAY-105')['fields']['customfield_10020'] = [SP9, SP10, SP11, SP12]
        get('PAY-106')['fields']['customfield_10020'] = [f"com.atlassian.greenhopper.service.sprint.Sprint@1a[id={x['id']},rapidViewId=1,state={x['state'].upper()},name={x['name']},startDate=2026-01-01]" for x in (SP10, SP11, SP12)]
        f = get('PAY-108')['fields']; f['customfield_10020'] = [SP9, SP10, SP11]; f['status'] = st('done')
    if name in ('prevision', 'scrum', 'sprint', 'sprint-gros', 'sprint-vide', 'sprint-board-illisible'):
        # Prévision de release : sprints datés (14 jours), stories terminées dans les sprints clos 8 à 11
        # (vélocité 3, 10, 12, 16), versions datées par rapport à aujourd'hui, une version sans date (R3),
        # une au nom à échapper, une entièrement terminée (R0), une story de R1 sans estimation
        dt = lambda d: day(d) + 'T09:00:00.000Z'
        # Variante « sprint » : sprint actif qui finit dans 2 jours (sprints décalés de 5 jours), un sprint futur de plus (14)
        o = -5 if name in ('sprint', 'sprint-gros', 'sprint-vide', 'sprint-board-illisible') else 0
        span = {n: (a + o, b + o) for n, (a, b) in {8: (-63, -49), 9: (-49, -35), 10: (-35, -21), 11: (-21, -7), 12: (-7, 7), 13: (7, 21), 14: (21, 35)}.items()}
        sp = lambda n, state: {"id": n, "name": f"Sprint {n}", "state": state, "boardId": 1, "startDate": dt(span[n][0]), "endDate": dt(span[n][1]),
                               **({"completeDate": dt(span[n][1])} if state == 'closed' else {})}
        S8, S9, S10, S11, S12, S13, S14 = sp(8, 'closed'), sp(9, 'closed'), sp(10, 'closed'), sp(11, 'closed'), sp(12, 'active'), sp(13, 'future'), sp(14, 'future')
        dated = {"Sprint 11": S11, "Sprint 12": S12, "Sprint 13": S13}
        vdate = {"R1": day(10), "R2": day(50)}
        for x in I:
            f = x['fields']
            if f.get('customfield_10020'): f['customfield_10020'] = [dated[s['name']] for s in f['customfield_10020']]
            f['fixVersions'] = [dict(v, releaseDate=vdate.get(v['name'], v.get('releaseDate'))) for v in f.get('fixVersions', [])]
        hist = {'PAY-102': [S8], 'PAY-126': [S9], 'PAY-127': [S9], 'PAY-128': [S9], 'PAY-129': [S9, S10], 'PAY-130': [S10], 'PAY-131': [S10], 'PAY-125': [S10],
                'PAY-132': [S11], 'PAY-133': [S11], 'PAY-134': [S11]}
        for k, l in hist.items(): get(k)['fields']['customfield_10020'] = l
        get('PAY-106')['fields']['customfield_10016'] = None
        get('PAY-124')['fields']['fixVersions'] = [{"name": "R3"}, {"name": "<b>R4</b>"}]
        R0 = {"name": "R0", "releaseDate": day(-20)}
        get('PAY-129')['fields']['fixVersions'] = [R0]; get('PAY-134')['fields']['fixVersions'] = [R0]
    if name in ('sprint', 'sprint-gros', 'sprint-vide', 'sprint-board-illisible'):
        # Prochain sprint : Sprint 13 (stories de PAY-11, 17 points) trop chargé pour la vélocité de 10 à 16, avec des tickets
        # pas prêts : PAY-106 sans estimation (variante « prevision »), PAY-107 bloqué par PAY-103 (ouvert), PAY-200 sans parent
        # ni estimation ; Sprint 14 prêt (PAY-113 et PAY-114, 13 points, titre à échapper). Sprint 12 en cours, fin dans
        # 2 jours : PAY-103 encore « à faire », PAY-104 reporté du Sprint 11
        get('PAY-107')['fields']['issuelinks'] = [{"type": {"name": "Blocks", "inward": "is blocked by", "outward": "blocks"}, "inwardIssue": {"key": "PAY-103"}}]
        get('PAY-200')['fields']['customfield_10020'] = [S13]
        for k in ('PAY-113', 'PAY-114'): get(k)['fields']['customfield_10020'] = [S14]
        get('PAY-114')['fields']['summary'] = 'Export <u>brut</u>'
        get('PAY-104')['fields']['customfield_10020'] = [S11, S12]
        # Objectif du Sprint 13 saisi dans Jira (sprint planning), à échapper
        S13['goal'] = 'Payer sans contact <b>en magasin</b>'
    if name == 'sprint-gros':
        # Variante « sprint » avec de gros volumes (envois par lots) : 120 stories sans sprint (PAY-600 à PAY-719, sans note
        # WSJF dans Jira) et 60 stories de plus dans le Sprint 13 (PAY-800 à PAY-859)
        for j in range(120): add(f'PAY-{600 + j}', f'Story à planifier {j + 1}', 'Story', 'new', 'PAY-11', customfield_10016=1)
        for j in range(60): add(f'PAY-{800 + j}', f'Story déjà dans le sprint {j + 1}', 'Story', 'new', 'PAY-11', customfield_10016=1, customfield_10020=[S13])
    if name == 'scrum':
        # Jira Scrum à deux niveaux (Epic → Story) : les Features disparaissent, leurs stories passent sous l'Epic,
        # qui devient le niveau juste au-dessus des stories (hierarchyLevel 1)
        feat = {x['key']: x['fields']['parent']['key'] for x in I if x['fields']['issuetype']['name'] == 'Feature'}
        I[:] = [x for x in I if x['key'] not in feat]
        for x in I:
            f = x['fields']
            if f['issuetype']['name'] == 'Epic': f['issuetype'] = dict(f['issuetype'], hierarchyLevel=1)
            if f.get('parent') and f['parent']['key'] in feat: f['parent'] = {'key': feat[f['parent']['key']]}
    # Un ticket terminé dans son dernier sprint clos y est résolu au plus tard à sa clôture (lecture des sprints par l'API agile)
    for x in I:
        f = x['fields']; l = f.get('customfield_10020')
        if f['status']['statusCategory']['key'] == 'done' and isinstance(l, list) and l and isinstance(l[-1], dict) and l[-1].get('completeDate'):
            f['resolutiondate'] = l[-1]['completeDate']
    if name in ('kanban', 'kanban-sans-board', 'kanban-historique'):
        # Équipe Kanban : aucun ticket dans un sprint ; stories terminées étalées sur les 8 dernières semaines (débit par semaine),
        # PAY-105 en cours depuis longtemps (il vieillit), PAY-110 et PAY-115 en cours depuis peu
        for x in I: x['fields'].pop('customfield_10020', None)
        done = [x for x in I if x['fields']['issuetype']['hierarchyLevel'] == 0 and x['fields']['status']['statusCategory']['key'] == 'done']
        for k, x in enumerate(done):
            d = 2 + 4 * k; x['fields']['resolutiondate'] = ago(d); x['fields']['created'] = ago(d + 3 + k % 4)
        get('PAY-105')['fields']['created'] = ago(45)
    if name == 'kanban-historique':
        # Équipe passée de Scrum à Kanban : des tickets ouverts gardent leurs anciens sprints dans le champ Sprint
        # (PAY-105 : 3 sprints clos ; PAY-106 : un sprint clos et un sprint resté actif dans Jira)
        get('PAY-105')['fields']['customfield_10020'] = [SP9, SP10, SP11]
        get('PAY-106')['fields']['customfield_10020'] = [SP11, SP12]
    if name != 'modifie': return
    get('PAY-106')['fields']['status'] = st('done')
    f = get('PAY-107')['fields']; f['status'] = st('indeterminate'); f['customfield_10016'] = 13; f['customfield_10020'] = [SP12]
    get('PAY-108')['fields']['parent'] = {'key': 'PAY-12'}
    get('PAY-103')['fields']['fixVersions'] = [R1]
    I.remove(get('PAY-202'))
    add('PAY-400', 'Payer en plusieurs fois', 'Story', 'new', 'PAY-10', customfield_10020=[SP12])
LOCK = threading.Lock()
INV = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'invest')
SESSION = {'auth': None, 'saved': None}
# Échec forcé d'une écriture (route de test POST /__test/fail) : { path, status, after } ; la requête vers path qui suit
# « after » requêtes réussies échoue une fois : 401 (session perdue, comme un serveur redémarré), 404 (serveur trop ancien
# pour connaître la route), 0 (connexion coupée sans réponse : erreur réseau), autre (erreur du serveur)
FAIL = {}
# Synchronisation entre postes : dossier choisi, fichier de synchro (texte brut) et copies du dossier « conflits »
# (en mémoire). « stale » : en-tête renvoyé une fois par /api/sync/meta à la place de l'actuel (fichier arrivé entre la
# lecture de l'en-tête et l'écriture, pour provoquer un 409).
SYNC = {'folder': '', 'file': None, 'stale': None, 'conflicts': [], 'tfiles': {}, 'teams': None}
# Équipes : « file » = fichier de l'équipe d'origine (prism-synchro.json), « tfiles » = fichiers des autres équipes par identifiant
# (prism-synchro-<id>.json), « teams » = texte du registre (prism-equipes.json), comme moteur/Synchro.ps1
def sync_get(team): return SYNC['tfiles'].get(team) if team else SYNC['file']
def sync_set(team, text):
    if team: SYNC['tfiles'][team] = text
    else: SYNC['file'] = text
SYNC_HEAD = '{"app":"outil-po","kind":"synchro"'
def sync_head(text):
    # Comme Get-SyncHeader (moteur/Synchro.ps1) : en-tête lu avant « state », sans analyser tout le fichier
    if not text or not text.startswith(SYNC_HEAD): return None
    i = text.find(',"state":')
    if i < 0: return None
    try: h = json.loads(text[:i] + '}')
    except ValueError: return None
    return h if re.match(r'^[A-Za-z0-9-]{1,64}$', str(h.get('rev', ''))) else None
# Même politique de sécurité du contenu que serveur-prism.ps1 (Get-ContentSecurityPolicy) : empreinte de chaque
# script en ligne de la page servie, pour que les tests d'interface détectent toute violation
def csp(html):
    hashes = ''.join(" 'sha256-%s'" % base64.b64encode(hashlib.sha256(m.encode()).digest()).decode() for m in re.findall(r'<script>([\s\S]*?)</script>', html))
    return ("default-src 'self'; script-src 'self'" + hashes + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data:; "
            "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body=b'', ctype='application/json', headers=None):
        if isinstance(body, (dict, list)): body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(body)))
        for k, v in (headers or {}).items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)
    def body(self):
        n = int(self.headers.get('Content-Length', 0) or 0)
        return json.loads(self.rfile.read(n).decode() or 'null') if n else None
    def do_GET(self):
        # Journal des requêtes, lu par les tests (route de test seulement) : servi en mémoire, sans fichier,
        # car un fichier lu pendant sa réécriture échoue ou bloque sur le disque Windows vu depuis WSL
        if self.path == '/__test/log':
            with LOCK: return self.send(200, list(LOG))
        if self.path == '/__test/sync':
            return self.send(200, {'folder': SYNC['folder'], 'file': json.loads(SYNC['file']) if SYNC['file'] else None, 'conflicts': [dict(json.loads(c['text']), _name=c['name']) for c in SYNC['conflicts']],
                'tfiles': {k: json.loads(v) for k, v in SYNC['tfiles'].items()}, 'teams': json.loads(SYNC['teams']) if SYNC['teams'] else None})
        if self.path.startswith('/jira/') or self.path.startswith('/api/'): return self.api('GET')
        rel = urllib.parse.unquote(urllib.parse.urlparse(self.path).path.lstrip('/')) or 'prism.html'
        f = os.path.join(ROOT, rel)
        if not os.path.isfile(f) or not rel.endswith(('.html', '.js', '.css')): return self.send(404, b'', 'text/plain')
        data = open(f, 'rb').read()
        if f.endswith('.html'):
            data = data.replace(b'__OUTIL_PO_KEY__', KEY.encode()); ct = 'text/html; charset=utf-8'
            if _fix:
                clock = ('<script>(function(){var R=Date,o=%d;window.Date=class extends R{constructor(...a){a.length?super(...a):super(R.now()+o)}static now(){return R.now()+o}};})();</script>' % int(_off * 1000)).encode()
                data = data.replace(b'<head>', b'<head>' + clock, 1)
            return self.send(200, data, ct, {'Content-Security-Policy': csp(data.decode('utf-8')), 'Referrer-Policy': 'no-referrer'})
        elif f.endswith('.css'): ct = 'text/css; charset=utf-8'
        else: ct = 'application/javascript'
        self.send(200, data, ct)
    def do_POST(self):
        if self.path == '/__test/jira': variant(self.body().get('variant')); return self.send(200, {"ok": True})
        if self.path == '/__test/fail': FAIL.clear(); FAIL.update(self.body() or {}); return self.send(200, {"ok": True})
        if self.path == '/__test/set':
            # Route de test : un collègue modifie des tickets dans Jira après la lecture du backlog ({ 'PAY-1': { champ: valeur } }) ;
            # gardé jusqu'au prochain POST /__test/jira
            for k, f in (self.body() or {}).items(): next(x for x in I if x['key'] == k)['fields'].update(f)
            return self.send(200, {"ok": True})
        if self.path == '/__test/sync':
            # Route de test : fichier écrit par « un autre poste » (stale : l'en-tête annoncé reste l'ancien)
            d = self.body() or {}
            # Registre des équipes écrit par « un autre poste » (teams : liste des équipes)
            if 'teams' in d:
                SYNC['teams'] = json.dumps({'app': 'outil-po', 'kind': 'equipes', 'teams': d['teams']}, ensure_ascii=False, separators=(',', ':')) if d['teams'] is not None else None
                return self.send(200, {"ok": True})
            team = d.get('team') or ''; old = sync_get(team)
            sync_set(team, json.dumps(d['file'], ensure_ascii=False, separators=(',', ':')) if d.get('file') else None)   # compact, comme JSON.stringify
            SYNC['stale'] = old if d.get('stale') and not team else None
            return self.send(200, {"ok": True})
        self.api('POST')
    def do_PUT(self): self.api('PUT')
    def api(self, method):
        if self.headers.get('X-Outil-Key') != KEY: return self.send(403, b'bad key', 'text/plain')
        u = urllib.parse.urlparse(self.path); p = u.path
        if p.startswith('/jira/'):
            with LOCK: LOG.append({'m': method, 'p': p, 'q': u.query, 'auth': self.headers.get('Authorization')})
            if method != 'GET': return self.send(405, b'lecture seule', 'text/plain')
            if not SESSION['auth']: return self.send(401, {"errorMessages": ["Connectez-vous"]})
            if FAIL.get('path') == p:   # lecture en échec forcée (relecture avant une écriture) : 401 = session expirée, 0 = réseau
                if FAIL.get('after', 0) > 0: FAIL['after'] -= 1
                else:
                    code = FAIL.pop('status', 500); FAIL.clear()
                    if code == 0: self.close_connection = True; return
                    if code == 401: SESSION['auth'] = None
                    return self.send(code, {"errorMessages": ["Connectez-vous" if code == 401 else "Jira ne répond pas (délai dépassé)."]})
            return self.jira(p[5:], urllib.parse.parse_qs(u.query))
        raw = self.rfile.read(int(self.headers.get('Content-Length', 0) or 0)).decode() if method == 'POST' else ''
        b = json.loads(raw) if raw else None
        with LOCK: LOG.append({'m': method, 'p': p, 'q': u.query, 'body': b, **({'expect': self.headers.get('X-Sync-Expect')} if p == '/api/sync/state' else {})})
        if p.startswith('/api/sync/'): return self.sync(method, p, raw, b)
        if FAIL.get('path') == p:
            if FAIL.get('after', 0) > 0: FAIL['after'] -= 1
            else:
                code = FAIL.pop('status', 500); FAIL.clear()
                if code == 0: self.close_connection = True; return   # aucune réponse : le navigateur voit une erreur réseau
                if code == 401: SESSION['auth'] = None; return self.send(401, {"ok": False, "error": "Connectez-vous à Jira (onglet Jira)."})
                if code == 404: return self.send(404, {"ok": False, "error": "route inconnue " + p})
                return self.send(code, {"ok": False, "error": "Jira ne répond pas (délai dépassé)."})
        if p == '/api/jira/session':
            a = SESSION['auth'] or {}; sv = SESSION['saved'] or {}
            return self.send(200, {"ok": True, "authenticated": bool(SESSION['auth']), "name": a.get('name', ''), "url": a.get('url') or sv.get('url', ''), "email": a.get('email') or sv.get('email', ''), "hasSavedToken": bool(SESSION['saved'])})
        if p == '/api/jira/login':
            tok = b.get('token') or (SESSION['saved'] or {}).get('token', '')
            if not re.match(r'^https://[a-z0-9-]+\.atlassian\.net$', b.get('url', '')): return self.send(401, {"ok": False, "error": "Adresse Jira non prise en charge"})
            # Connexion concurrente (autre onglet) qui l'emporte pendant la vérification : 409, session ouverte par l'autre
            if b.get('email') == 'concurrence@entreprise.com':
                SESSION['auth'] = {'url': b['url'], 'email': b['email'], 'name': 'Jérémy Test'}
                return self.send(409, {"ok": False, "error": "Connexion interrompue par une autre connexion ou une déconnexion : réessayez."})
            if tok != 'bon-token': SESSION['auth'] = None; return self.send(401, {"ok": False, "error": "Authentification refusée : vérifiez votre e-mail et votre token API."})
            SESSION['auth'] = {'url': b['url'], 'email': b['email'], 'name': 'Jérémy Test'}
            SESSION['saved'] = {'url': b['url'], 'email': b['email'], 'token': tok} if b.get('remember') else None
            return self.send(200, {"ok": True, "name": "Jérémy Test", "url": b['url'], "email": b['email']})
        if p == '/api/quit':   # arrêt de l'outil : le faux serveur répond seulement (et reste lancé pour la suite des tests)
            return self.send(200, {"ok": True})
        if p == '/api/jira/logout':
            SESSION['auth'] = None
            if b and b.get('forget'): SESSION['saved'] = None
            return self.send(200, {"ok": True})
        if p == '/api/jira/wsjf':
            # Seule écriture vers Jira : nombres dans des champs personnalisés ; PAY-101 simule un refus de Jira
            if not SESSION['auth']: return self.send(401, {"ok": False, "error": "Connectez-vous à Jira (onglet Jira)."})
            ups = (b or {}).get('updates') or []
            num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
            if not (1 <= len(ups) <= 50 and all(re.match(r'^[A-Z][A-Z0-9_]*-\d+$', str(u.get('key', ''))) and 1 <= len(u.get('fields') or {}) <= 5
                    and all(re.match(r'^customfield_\d+$', k) and num(v) for k, v in u['fields'].items()) for u in ups)):
                return self.send(400, {"ok": False, "error": "Demande non conforme"})
            res = []
            for u in ups:
                x = next((x for x in I if x['key'] == u['key']), None)
                if u['key'] == 'PAY-101' or x is None: res.append({"key": u['key'], "ok": False, "error": "Le champ « WSJF » ne peut pas être défini. Il n'est pas sur l'écran approprié, ou inconnu."}); continue
                x['fields'].update(u['fields']); WRITES.setdefault(u['key'], {}).update(u['fields']); res.append({"key": u['key'], "ok": True})
            return self.send(200, {"ok": True, "results": res})
        if p == '/api/jira/sprint':
            # Deuxième écriture vers Jira (imite Invoke-JiraSprintRequest) : tickets placés dans un sprint ou renvoyés dans le
            # backlog, d'un bloc par liste ; une liste qui contient PAY-201 simule un refus de Jira pour toute la liste
            if not SESSION['auth']: return self.send(401, {"ok": False, "error": "Connectez-vous à Jira (onglet Jira)."})
            d = b if isinstance(b, dict) else None
            keyok = lambda l: isinstance(l, list) and len(l) <= 50 and all(isinstance(k, str) and re.match(r'^[A-Z][A-Z0-9_]*-\d+$', k) for k in l)
            sid = (d or {}).get('sprintId')
            add_, rem = (d or {}).get('add', []), (d or {}).get('remove', [])
            if not (d is not None and set(d) <= {'sprintId', 'add', 'remove'} and isinstance(sid, int) and not isinstance(sid, bool) and sid > 0
                    and keyok(add_) and keyok(rem) and add_ + rem and len(set(add_ + rem)) == len(add_ + rem)):
                return self.send(400, {"ok": False, "error": "Demande non conforme"})
            known = {s['id']: s for x in I for s in (x['fields'].get('customfield_10020') or []) if isinstance(s, dict)}
            res = []
            for keys, to in ((add_, known.get(sid, {"id": sid, "name": f"Sprint {sid}", "state": "future"})), (rem, None)):
                if not keys: continue
                if 'PAY-201' in keys: res += [{"key": k, "ok": False, "error": "Vous n'avez pas la permission de planifier ce ticket."} for k in keys]; continue
                for k in keys:
                    x = next((x for x in I if x['key'] == k), None)
                    if x is None: res.append({"key": k, "ok": False, "error": "Ticket introuvable ou inaccessible."}); continue
                    l = [s for s in (x['fields'].get('customfield_10020') or []) if isinstance(s, dict) and s['state'] == 'closed']
                    x['fields']['customfield_10020'] = l + ([to] if to else [])
                    res.append({"key": k, "ok": True})
            return self.send(200, {"ok": True, "results": res})
        if p == '/api/invest/ai-test':
            return self.send(200, {"ok": True, "message": "Connexion IA réussie avec claude-opus-5-5"} if (b.get('ai') or {}).get('apiKey') else {"ok": False, "error": "Clé IA absente."})
        if p == '/api/invest/regenerate':
            f = 'replacement.json' if b.get('replacement') else 'split.json' if b.get('splitCount') else 'regenerate.json'
            d = json.loads(open(os.path.join(INV, f), 'rb').read())
            if b.get('coverRequirement') is not None:   # imite moteur/Requetes.ps1 : « Proposer une US pour cette exigence »
                n = b['coverRequirement']
                reqs = b.get('requirements') or []
                if not isinstance(n, int) or isinstance(n, bool) or n < 1 or n > len(reqs): return self.send(400, {"ok": False, "error": "Cette exigence n'existe pas dans la liste de la Feature."})
                if 'rejet-qualité' in str(reqs[n - 1]):   # US rejetée par le contrôle qualité : renvoyée avec l'erreur
                    return self.send(400, {"ok": False, "error": "La story régénérée n'a pas passé le contrôle qualité. US-01 : action ne décrit pas un comportement fonctionnel identifiable", "rejectedStories": [{"id": "US-01", "title": "Relancer le client", "story": "En tant que client, je veux relancer le paiement, afin de payer sans ressaisir.", "scenarios": [{"title": "Relance", "given": ["un paiement échoué"], "when": ["je relance"], "then": ["le paiement est retenté"]}], "qualityIssues": ["action ne décrit pas un comportement fonctionnel identifiable"]}]})
                d['story']['covers'] = [n]
            return self.send(200, d)
        if p == '/api/invest/analyze':
            lines = open(os.path.join(INV, 'analyze.ndjson'), encoding='utf-8').read().strip().split('\n')
            self.send_response(200); self.send_header('Content-Type', 'application/x-ndjson; charset=utf-8'); self.end_headers()
            if (b or {}).get('rejectedStories'):   # imite moteur/Requetes.ps1 : nombre d'US écartées car déjà rejetées par le PO
                ev = json.loads(lines[-1]); ev['data']['previouslyRejected'] = len(b['rejectedStories']); lines[-1] = json.dumps(ev, ensure_ascii=False)
            for ln in lines:
                self.wfile.write((ln + '\n').encode()); self.wfile.flush(); time.sleep(0.25)
            self.close_connection = True
            return
        return self.send(404, {"ok": False, "error": "route inconnue " + p})
    def sync(self, method, p, raw, b):
        # Synchronisation entre postes : imite Invoke-SyncRequest (moteur/Synchro.ps1)
        if p == '/api/sync/config':
            if method == 'POST':
                f = str((b or {}).get('folder') or '').strip()
                if f and not re.match(r'^[A-Za-z]:\\', f): return self.send(400, {"ok": False, "error": "Indiquez le chemin complet d’un dossier de ce poste (par exemple C:\\Users\\vous\\OneDrive\\Prism)."})
                if 'inexistant' in f: return self.send(400, {"ok": False, "error": "Ce dossier n’existe pas : " + f})
                SYNC['folder'] = f
            return self.send(200, {"ok": True, "folder": SYNC['folder'], "suggested": "C:\\Users\\po\\OneDrive\\Prism", "computer": "PC-TEST"})
        if not SYNC['folder']: return self.send(400, {"ok": False, "error": "Synchronisation entre postes non activée (Réglages)."})
        if p == '/api/sync/teams':
            if method == 'POST':
                if not raw.startswith('{"app":"outil-po","kind":"equipes"') or not isinstance((b or {}).get('teams'), list): return self.send(400, {"ok": False, "error": "Registre des équipes non conforme."})
                SYNC['teams'] = raw; return self.send(200, {"ok": True})
            if not SYNC['teams']: return self.send(200, {"ok": True, "exists": False, "teams": []})
            return self.send(200, {"ok": True, "exists": True, "teams": json.loads(SYNC['teams'])['teams']})
        team = (urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get('team') or [''])[0]
        if team and not re.match(r'^[a-z0-9]{1,24}$', team): return self.send(400, {"ok": False, "error": "Équipe inconnue : " + team})
        cur_file = sync_get(team)
        if p == '/api/sync/meta' and method == 'GET':
            h = sync_head((SYNC['stale'] if not team else None) or cur_file) or {}
            if not team: SYNC['stale'] = None   # en-tête périmé : une seule fois
            return self.send(200, {"ok": True, "exists": bool(cur_file), "rev": h.get('rev', ''), "device": h.get('device'), "savedAt": h.get('savedAt', '')})
        if p == '/api/sync/state' and method == 'GET':
            if not cur_file: return self.send(404, {"ok": False, "error": "Aucun fichier de synchronisation dans ce dossier."})
            return self.send(200, cur_file.encode(), 'application/json; charset=utf-8')
        if p in ('/api/sync/state', '/api/sync/conflict') and method == 'POST':
            h = sync_head(raw)
            if not h: return self.send(400, {"ok": False, "error": "Fichier de synchronisation non conforme."})
            if p == '/api/sync/conflict':
                name = 'prism-' + (re.sub(r'[^A-Za-z0-9-]+', '-', str((h.get('device') or {}).get('name') or '')).strip('-')[:40] or 'poste') + '-' + time.strftime('%Y%m%d-%H%M%S') + '.json'
                SYNC['conflicts'].append({'name': name, 'text': raw})
                return self.send(200, {"ok": True, "name": name})
            cur = sync_head(cur_file)
            if cur and cur['rev'] != (self.headers.get('X-Sync-Expect') or ''):
                return self.send(409, {"ok": False, "conflict": True, "rev": cur['rev'], "device": cur.get('device'), "savedAt": cur.get('savedAt', ''), "error": "Le fichier a été modifié par un autre poste."})
            sync_set(team, raw)
            if not team: SYNC['stale'] = None
            return self.send(200, {"ok": True, "rev": h['rev']})
        return self.send(404, {"ok": False, "error": "route inconnue " + p})
    def jira(self, p, q):
        if p == '/rest/api/3/myself': return self.send(200, {"displayName": "Jérémy Test"})
        if p == '/rest/api/3/field': return self.send(200, [
            {"id": "summary", "name": "Résumé", "custom": False, "schema": {"type": "string"}}, {"id": "duedate", "name": "Échéance", "custom": False, "schema": {"type": "date"}},
            {"id": "customfield_10015", "name": "Start date", "custom": True, "schema": {"type": "date"}},
            {"id": "customfield_10001", "name": "Team", "custom": True, "schema": {"type": "team"}},
            {"id": "customfield_10016", "name": "Story point estimate", "custom": True, "schema": {"type": "number"}},
            {"id": "customfield_10050", "name": "Business Value", "custom": True, "schema": {"type": "number"}},
            {"id": "customfield_10053", "name": "Job Size", "custom": True, "schema": {"type": "number"}},
            {"id": "customfield_10060", "name": "WSJF", "custom": True, "schema": {"type": "number"}},
            {"id": "customfield_10070", "name": "Effort", "custom": True, "schema": {"type": "number"}},
            {"id": "customfield_10020", "name": "Sprint", "custom": True, "schema": {"type": "array", "items": "json", "custom": "com.pyxis.greenhopper.jira:gh-sprint"}}])
        if p == '/rest/api/3/status': return self.send(200, [{"id": str(1 + i), "name": st(c)["name"], "statusCategory": {"key": c, "name": c}} for i, c in enumerate(("new", "indeterminate", "done"))])
        m = re.match(r'/rest/api/3/issue/([A-Z]+-\d+)/changelog$', p)
        if m:   # historique d'un ticket, paginé par 1 pour éprouver la pagination ; CL_TRUNC[clé] == '500' : lecture en échec
            if CL_TRUNC.get(m.group(1)) == '500': return self.send(500, {"errorMessages": ["erreur de test"]})
            hs = changelog_of(next((x for x in I if x['key'] == m.group(1)), None)); a = int(q.get('startAt', ['0'])[0])
            return self.send(200, {"startAt": a, "maxResults": 1, "total": len(hs), "isLast": a + 1 >= len(hs), "values": hs[a:a + 1]})
        if p == '/rest/api/3/search/jql':
            jql = q['jql'][0]; fields = q.get('fields', [''])[0].split(',')
            m = re.match(r'key in \((.*)\)', jql)
            pool = [x for x in I if x['key'] in m.group(1).split(',')] if m else I
            flt = re.match(r'filter = (\d+)\b', jql)   # filtre d'un tableau (Configuration › Tableau Jira)
            if flt:
                fid = int(flt.group(1))
                if fid not in BOARD_FILTER.values(): return self.send(400, {"errorMessages": ["filtre inconnu"]})
                if fid == 102: pool = [x for x in pool if int(x['key'].split('-')[1]) % 2 == 1]
            lab = re.search(r'labels = "((?:[^"\\]|\\.)*)"', jql)   # étiquette de l'équipe (sous-équipe d'un backlog partagé)
            if lab:
                v = re.sub(r'\\(.)', r'\1', lab.group(1)).lower()
                pool = [x for x in pool if v in [str(l).lower() for l in (x['fields'].get('labels') or [])]]
            exp = 'changelog' in q.get('expand', [''])[0]
            def one(x):
                o = {"key": x["key"], "id": x["id"], "fields": {k: v for k, v in x["fields"].items() if k in fields}}
                if exp:   # historique : les clés de CL_TRUNC n'en renvoient que la première ligne (total plus grand : repli par ticket)
                    hs = changelog_of(x); o["changelog"] = {"total": len(hs), "histories": hs[:1] if x["key"] in CL_TRUNC else hs}
                return o
            pool = [one(x) for x in pool]
            start = int(q.get('nextPageToken', ['0'])[0]); size = int(q['maxResults'][0])
            page = pool[start:start + size]; last = start + size >= len(pool)
            d = {"issues": page, "isLast": last}
            if not last: d["nextPageToken"] = str(start + size)
            return self.send(200, d)
        if p == '/rest/agile/1.0/board':   # boards du projet (lecture seule) : leur type dit si l'équipe est Scrum ou Kanban
            bl = board_list()
            return self.send(200, {"startAt": 0, "maxResults": 50, "total": len(bl), "isLast": True, "values": bl})
        m = re.match(r'/rest/agile/1\.0/board/(\d+)(/configuration)?$', p)
        if m:   # un tableau, ou sa configuration (son filtre Jira) : lecture seule
            b = next((x for x in board_list() if x['id'] == int(m.group(1))), None)
            if not b: return self.send(404, {"errorMessages": ["tableau inconnu"]})
            if m.group(2): return self.send(200, {"id": b['id'], "name": b['name'], "filter": {"id": str(BOARD_FILTER[b['id']])}})
            return self.send(200, b)
        m = re.match(r'/rest/agile/1\.0/board/(\d+)/sprint$', p)
        if m:   # sprints du board (lecture seule) : à venir et en cours, dont un sprint à venir encore vide ; 404 si le board est illisible
            if m.group(1) != '1' or BOARD['type'] != 'scrum' or BOARD_SPRINTS['unreadable']: return self.send(404, {"errorMessages": ["board illisible"]})
            seen = {}
            for x in I:
                for s in (x['fields'].get('customfield_10020') or []):
                    if isinstance(s, dict) and s.get('state') in ('future', 'active'): seen[s['name']] = s
            for e in BOARD_SPRINTS['extra']: seen[e['name']] = e
            return self.send(200, {"maxResults": 50, "startAt": 0, "isLast": True, "values": list(seen.values())})
        m = re.match(r'/rest/agile/1\.0/sprint/(\d+)$', p)
        if m:   # un sprint (dates exactes)
            for x in I:
                for s in (x['fields'].get('customfield_10020') or []):
                    if isinstance(s, dict) and s.get('id') == int(m.group(1)): return self.send(200, {k: s[k] for k in ('id', 'name', 'state', 'startDate', 'endDate', 'completeDate') if k in s})
            return self.send(404, {"errorMessages": ["sprint inconnu"]})
        m = re.match(r'/rest/agile/1\.0/sprint/(\d+)/issue$', p)
        if m:   # tickets d'un sprint (lecture seule), paginés par 50 comme Jira Software
            sid = int(m.group(1)); fields = q.get('fields', [''])[0].split(','); start = int(q.get('startAt', ['0'])[0]); size = min(50, int(q.get('maxResults', ['50'])[0]))
            pool = [x for x in I if any(isinstance(s, dict) and s.get('id') == sid for s in (x['fields'].get('customfield_10020') or []))]
            page = [{"key": x["key"], "id": x["id"], "fields": {k: v for k, v in x["fields"].items() if k in fields}} for x in pool[start:start + size]]
            return self.send(200, {"startAt": start, "maxResults": size, "total": len(pool), "issues": page})
        return self.send(404, {"errorMessages": ["not found " + p]})
http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
