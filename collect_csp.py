#!/usr/bin/env python3
"""Collecte l'open data « Choisir le Service Public » (data.gouv.fr, Licence Ouverte 2.0),
garde le Bas-Rhin / Strasbourg / Schiltigheim et alentour, retire les offres périmées ou dépubliées,
et écrit offres-public.json (lu par le Worker).

Usage : python collect_csp.py            (télécharge le dernier CSV hebdomadaire)
        python collect_csp.py --csv f.csv (fichier local, pour tester)  [--no-verify]
Le nom des colonnes du CSV n'étant pas documenté, elles sont détectées par mots-clés ; l'en-tête est affiché dans les logs."""
import csv, json, os, re, sys, tempfile, unicodedata, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

DATASET = "https://www.data.gouv.fr/api/1/datasets/les-offres-diffusees-sur-choisir-le-service-public/"
OUT = os.environ.get("OUT", "offres-public.json")
MAX_AGE = int(os.environ.get("MAX_AGE_DAYS", "90"))
UA = {"User-Agent": "Mozilla/5.0 (compatible; BJobs-Collector/1.0)", "Accept-Language": "fr-FR,fr;q=0.9"}
csv.field_size_limit(10**8)

def nk(s):
    return re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()).strip()

ZONE = re.compile(r"\b(bas rhin|strasbourg|schiltigheim|bischheim|hoenheim|souffelweyersheim|mundolsheim|lampertheim|reichstett|vendenheim|illkirch|ostwald|lingolsheim|eckbolsheim|entzheim|geispolsheim|fegersheim|brumath|haguenau|molsheim|obernai|erstein|benfeld|selestat|saverne|wissembourg|bischwiller|wasselonne|mutzig|rosheim|marlenheim|barr|gambsheim|hochfelden|truchtersheim|bouxwiller|soufflenheim|drusenheim|seltz|niederbronn|sarre union|kehl|offenburg)\b|\b67\d{3}\b|\(67\)")
DEAD = re.compile(r"offre a (ete|été) d[eé]publi|n['’]est plus accessible|offre n['’]existe plus|page introuvable", re.I)
SCHEMA = 2   # change quand le format de sortie change : invalide l'ancien cache « offres_brutes »
KEYS = {  # champ -> en-têtes possibles (comparés sans accents ni casse), la 1re valeur non vide gagne ; en-tête réel vu dans les logs
    "titre": ["intitule du poste"], "entreprise": ["organisme de rattachement", "employeur"],
    "lieu": ["lieu d affectation", "lieu d affectation sans geolocalisation", "localisation du poste"],
    "date": ["date de premiere publication", "date de debut de publication par defaut"], "echeance": ["date de fin de publication par defaut"],
    "ref": ["reference"], "nature": ["nature de contrat", "duree du contrat", "nature de l emploi"],
    "metier": ["metier", "specialisation", "categorie", "versant"],
}

def pick(headers):
    nh = {h: nk(h) for h in headers}
    return {f: [h for k in ks for h, n in nh.items() if n == k] for f, ks in KEYS.items()}

def typec(t):
    t = nk(t)
    if re.search(r"\bcdi\b|indetermin", t): return "CDI"
    if re.search(r"\bcdd\b|\bdetermin|contrat de projet|vacataire|saisonnier", t): return "CDD"
    if re.search(r"apprenti|alternan", t): return "Alternance"
    return ""   # « titulaires et contractuels » n'est pas un type de contrat : on ne devine pas

def pdate(s):
    s = str(s or "").strip()[:19]
    for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%d", "%d/%m/%Y", "%d/%m/%Y %H:%M"):
        try: return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
        except ValueError: pass
    return None

def latest_resource():
    meta = json.load(urllib.request.urlopen(urllib.request.Request(DATASET, headers=UA), timeout=60))
    cs = [r for r in meta["resources"] if (r.get("format") or "").lower() == "csv" and re.search(r"offres-datagouv-(\d{8})", r.get("title", ""))]
    r = max(cs, key=lambda r: re.search(r"(\d{8})", r["title"]).group(1))
    return r["id"], r["title"], r["url"]

def download(url):
    f = tempfile.NamedTemporaryFile(delete=False, suffix=".csv")
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300) as r:
        while chunk := r.read(1 << 20): f.write(chunk)
    f.close(); return f.name

def rows(path):
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as f:
        head = f.readline(); f.seek(0)
        delim = max([";", ",", "\t", "|"], key=head.count)
        yield from csv.DictReader(f, delimiter=delim)

def alive(o):
    try:
        req = urllib.request.Request(o["url"], headers=UA)
        with urllib.request.urlopen(req, timeout=15) as r: return not DEAD.search(r.read(80000).decode("utf-8", "replace"))
    except urllib.error.HTTPError as e: return False if e.code in (404, 410) else None
    except Exception: return None

def main():
    a = sys.argv[1:]; local = a[a.index("--csv") + 1] if "--csv" in a else None
    verify = "--no-verify" not in a
    prev = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    rid = title = "local"
    if not local:
        rid, title, url = latest_resource(); print("CSV le plus récent :", title)
        if prev.get("source_id") == rid and prev.get("schema") == SCHEMA and prev.get("offres_brutes"):
            print("Même CSV que la dernière fois : pas de re-téléchargement, on revérifie seulement les offres."); items = prev["offres_brutes"]; local = None
        else: local = download(url); items = None
    else: items = None
    if items is None:
        it = rows(local); first = next(it, None)
        if not first: sys.exit("CSV vide")
        cols = pick(list(first.keys())); print("EN-TÊTE :", list(first.keys())); print("COLONNES DÉTECTÉES :", cols)
        if not cols["titre"]: sys.exit("Colonne « titre » introuvable : adapter KEYS d'après l'en-tête ci-dessus.")
        vus = {"nature": {}}
        now, items, total = datetime.now(timezone.utc), [], 0
        for r in [first, *it]:
            total += 1
            g = lambda f: next((str(r.get(h) or "").strip() for h in cols.get(f, []) if str(r.get(h) or "").strip()), "")
            if not ZONE.search(nk(" ".join(str(r.get(h) or "") for h in cols["lieu"]))): continue   # lieu uniquement : sinon « Académie de Strasbourg » fait passer le Haut-Rhin
            pub, ech = pdate(g("date")), pdate(g("echeance"))
            if pub and now - pub > timedelta(days=MAX_AGE): continue
            if ech and ech + timedelta(days=1) < now: continue
            u = g("url") or (f"https://choisirleservicepublic.gouv.fr/offre-emploi/{g('ref')}/" if g("ref") else "")
            if not u.startswith("http") or not g("titre"): continue
            for h in cols["nature"][:1]: vus["nature"][str(r.get(h) or "")] = vus["nature"].get(str(r.get(h) or ""), 0) + 1
            items.append({"titre": g("titre"), "entreprise": g("entreprise"), "lieu": g("lieu"), "lat": None, "lon": None, "typeContrat": typec(" ".join(str(r.get(h) or "") for h in cols["nature"])),
                          "duree": g("nature"), "salaire": "", "exp": "", "date": pub.isoformat() if pub else "", "echeance": ech.date().isoformat() if ech else "",
                          "description": " · ".join(x for x in (g("metier"), str(r.get("Catégorie") or ""), str(r.get("Versant") or "")) if x)[:1500], "url": u, "secteur": "Fonction publique", "rome": "", "tt": False,
                          "source": "Choisir le Service Public", "srcUrl": "https://choisirleservicepublic.gouv.fr"})
        print("valeurs « Nature de contrat » :", dict(sorted(vus["nature"].items(), key=lambda kv: -kv[1])[:10]))
        print(f"{total} lignes lues, {len(items)} retenues (zone + âge ≤ {MAX_AGE} j + non échues)")
        if local and rid != "local": os.unlink(local)
    now = datetime.now(timezone.utc)
    items = [o for o in items if not (o.get("echeance") and pdate(o["echeance"]) and pdate(o["echeance"]) + timedelta(days=1) < now)]
    brutes = items
    if verify:
        with ThreadPoolExecutor(6) as ex: etat = list(ex.map(alive, items))
        for o, e in zip(items, etat): o["verifie"], o["verifieLe"] = e, now.isoformat()
        vivantes = [o for o, e in zip(items, etat) if e is not False]
        for o, e in [(o, e) for o, e in zip(items, etat) if e is False][:5]: print("  retirée :", o["url"])
        print(f"vérification : {sum(e is True for e in etat)} en ligne, {sum(e is False for e in etat)} retirées, {sum(e is None for e in etat)} indéterminées (conservées)")
    else: vivantes = items
    m = re.search(r"(\d{4})(\d\d)(\d\d)", title); csv_date = "-".join(m.groups()) if m else ""
    if csv_date: print(f"âge du CSV open data : {(now.date() - datetime.strptime(csv_date, '%Y-%m-%d').date()).days} jours (offres publiées depuis, absentes du CSV)")
    json.dump({"schema": SCHEMA, "csv_date": csv_date, "genere": now.isoformat(), "source_id": rid, "source": title, "offres": vivantes, "offres_brutes": brutes}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("écrit", OUT, "-", len(vivantes), "offres à jour")

if __name__ == "__main__": main()
