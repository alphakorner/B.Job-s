"""B.Job's : collecte Indeed + LinkedIn + Glassdoor (JobSpy) et EURES (qui contient France Travail) autour de Strasbourg, écrit offres.json
(même format que le Worker). Lancé par GitHub Actions, sans aucune clé ni secret.
Les anciennes offres (moins de 30 jours) sont conservées pour accumuler les résultats."""
import json, os, re, time, unicodedata, datetime as dt
import pandas as pd
import requests
from jobspy import scrape_jobs

OUT = os.environ.get("OUT", "offres.json")
LOCATION = "Strasbourg, France"
DIST_MILES = 30  # ~48 km
TERMS = ["emploi", "cdi", "cdd", "intérim", "alternance", "vendeur", "serveur", "cuisinier", "chauffeur",
         "cariste", "manutentionnaire", "magasinier", "logistique", "technicien", "infirmier", "aide-soignant",
         "comptable", "commercial", "développeur", "ingénieur", "assistant", "ouvrier", "électricien",
         "mécanicien", "conseiller", "responsable", "caissier", "secrétaire", "enseignant", "agent",
         "nettoyage", "sécurité", "restauration", "bâtiment", "informatique", "banque", "santé"]
SITES = [("indeed", 100), ("linkedin", 60), ("glassdoor", 50)]

def nk(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[\d’'\-]+", " ", s)).strip()

TOWNS = {nk(k): v for k, v in {
    "Schiltigheim": (48.6083, 7.7467), "Strasbourg": (48.5734, 7.7521), "Bischheim": (48.6158, 7.7517),
    "Hoenheim": (48.6244, 7.7525), "Souffelweyersheim": (48.6267, 7.7439), "Mundolsheim": (48.6372, 7.7106),
    "Lampertheim": (48.6358, 7.6944), "Reichstett": (48.6486, 7.7561), "Vendenheim": (48.6683, 7.7156),
    "Illkirch-Graffenstaden": (48.53, 7.715), "Ostwald": (48.545, 7.71), "Lingolsheim": (48.5567, 7.6833),
    "Eckbolsheim": (48.5833, 7.6783), "Entzheim": (48.5442, 7.6417), "Geispolsheim": (48.5149, 7.6486),
    "Fegersheim": (48.495, 7.68), "Brumath": (48.7333, 7.7167), "Haguenau": (48.8156, 7.7886),
    "Molsheim": (48.54, 7.495), "Obernai": (48.4621, 7.4813), "Erstein": (48.4231, 7.66),
    "Benfeld": (48.3733, 7.5917), "Selestat": (48.26, 7.45), "Saverne": (48.7417, 7.3617),
    "Wissembourg": (49.0367, 7.95), "Kehl": (48.5736, 7.8153), "Offenburg": (48.4733, 7.9444),
    "Lahr": (48.34, 7.87), "Achern": (48.63, 8.07), "Rastatt": (48.859, 8.209), "Baden-Baden": (48.7606, 8.2398),
    "Bruche": (48.54, 7.5), "Wasselonne": (48.6411, 7.4358), "Bischwiller": (48.7667, 7.85),
}.items()}

def geo(lieu):
    k = nk(str(lieu).split(",")[0])
    if not k:
        return None
    if k in TOWNS:
        return TOWNS[k]
    for t, v in TOWNS.items():
        if k.startswith(t):
            return v
    return None

def val(row, *cols):
    for c in cols:
        if c in row and not pd.isna(row[c]) and str(row[c]).strip() not in ("", "nan", "None"):
            return row[c]
    return ""

def contrat(s):
    if re.search(r"\bCDI\b|permanent", s, re.I): return "CDI"
    if re.search(r"alternance|apprenti|contrat pro", s, re.I): return "Alternance"
    if re.search(r"int[eé]rim|mission", s, re.I): return "MIS"
    if re.search(r"\bCDD\b|contract|temporaire", s, re.I): return "CDD"
    return ""

def salaire(row):
    lo, hi = val(row, "min_amount"), val(row, "max_amount")
    if lo == "": return ""
    k = {"yearly": "Annuel", "monthly": "Mensuel", "hourly": "Horaire"}.get(str(val(row, "interval")).lower())
    if not k: return ""
    s = f"{k} de {round(float(lo))} Euros"
    if hi != "" and round(float(hi)) != round(float(lo)):
        s += f" à {round(float(hi))} Euros"
    return s

def conv(row, site):
    url, titre = str(val(row, "job_url_direct", "job_url")), str(val(row, "title"))
    if not url or not titre:
        return None
    lieu = str(val(row, "location")).split(",")[0].strip()
    g = geo(lieu)
    d = val(row, "date_posted")
    desc = re.sub(r"[*_#>`]+", "", str(val(row, "description")))[:600].strip()
    return {
        "titre": titre, "entreprise": str(val(row, "company", "company_name")), "lieu": lieu,
        "lat": g[0] if g else None, "lon": g[1] if g else None,
        "typeContrat": contrat(f"{titre} {val(row, 'job_type')} {desc}"), "duree": "", "salaire": salaire(row), "exp": "",
        "date": pd.Timestamp(d).isoformat() if d != "" else dt.datetime.utcnow().isoformat(),
        "description": desc, "url": url, "secteur": "", "rome": "",
        "tt": str(val(row, "is_remote")).lower() == "true",
        "source": {"indeed": "Indeed", "linkedin": "LinkedIn", "glassdoor": "Glassdoor"}[site],
        "srcUrl": {"indeed": "https://fr.indeed.com", "linkedin": "https://www.linkedin.com", "glassdoor": "https://www.glassdoor.fr"}[site],
    }

def key(o):
    return nk(o["titre"]) + "|" + nk(o["entreprise"]) + "|" + nk(o["lieu"])

new, erreurs = {}, []
for term in TERMS:
    for site, n in SITES:
        try:
            df = scrape_jobs(site_name=[site], search_term=term, location=LOCATION, distance=DIST_MILES,
                             results_wanted=n, country_indeed="France", hours_old=24 * 30,
                             linkedin_fetch_description=False, verbose=0)
            c = 0
            for _, row in df.iterrows():
                o = conv(row, site)
                if o and key(o) not in new:
                    new[key(o)] = o; c += 1
            print(f"{site:9} {term:16} +{c}", flush=True)
        except Exception as e:
            erreurs.append(f"{site}/{term}: {str(e)[:120]}")
            print(f"{site:9} {term:16} ERREUR {str(e)[:120]}", flush=True)
        time.sleep(4)


# ---------- EURES : portail européen, contient les offres de France Travail (API publique, sans clé) ----------
# EURES demande 10 s entre deux requêtes (robots.txt) : on les respecte. Mention obligatoire : source EURES / ELA.
EURES_URL = "https://europa.eu/eures/api/jv-searchengine/public/jv-search/search"
SCHED = {"fulltime": "Temps plein", "parttime": "Temps partiel"}

def eures_page(keyword, page):
    body = {"resultsPerPage": 50, "page": page, "sortSearch": "MOST_RECENT",
            "keywords": [{"keyword": keyword, "specificSearchCode": "EVERYWHERE"}] if keyword else [],
            "publicationPeriod": None, "occupationUris": [], "skillUris": [], "requiredExperienceCodes": [],
            "positionScheduleCodes": [], "sectorCodes": [], "educationAndQualificationLevelCodes": [],
            "positionOfferingCodes": [], "locationCodes": ["frf11"], "euresFlagCodes": [], "otherBenefitsCodes": [],
            "requiredLanguages": [], "minNumberPost": None}
    r = requests.post(EURES_URL, json=body, timeout=60, headers={
        "User-Agent": "BJobs/3.1 (projet perso, respecte le crawl-delay)", "Accept": "application/json", "Content-Type": "application/json"})
    r.raise_for_status()
    return r.json()

def eures_conv(j):
    jid = j.get("id")
    titre = str(j.get("title") or "").strip()
    if not jid or not titre:
        return None
    emp = j.get("employer") or {}
    d = j.get("creationDate") or j.get("lastModificationDate") or ""
    try:
        d = pd.Timestamp(d, unit="ms").isoformat() if isinstance(d, (int, float)) else pd.Timestamp(d).isoformat()
    except Exception:
        d = dt.datetime.utcnow().isoformat()
    sched = j.get("positionScheduleCodes") or []
    desc = re.sub(r"<[^>]+>", " ", str(j.get("description") or ""))
    desc = re.sub(r"\s+", " ", desc).strip()[:600]
    g = TOWNS["strasbourg"]
    return {"titre": titre, "entreprise": str(emp.get("name") or "") if isinstance(emp, dict) else str(emp), "lieu": "Bas-Rhin",
            "lat": g[0], "lon": g[1], "typeContrat": contrat(f"{titre} {desc}"),
            "duree": SCHED.get(str(sched[0]).lower(), "") if sched else "", "salaire": "", "exp": "", "date": d,
            "description": desc, "url": f"https://europa.eu/eures/portal/jv-se/jv-details/{jid}?lang=fr",
            "secteur": "", "rome": "", "tt": False, "source": "EURES (France Travail et partenaires)",
            "srcUrl": "https://europa.eu/eures"}

def run_eures(terms, pages):
    n = 0
    for term in terms:
        for page in range(1, pages + 1):
            try:
                data = eures_page(term, page)
                jvs = data.get("jvs") or data.get("results") or []
                for j in jvs:
                    o = eures_conv(j)
                    if o and key(o) not in new:
                        new[key(o)] = o; n += 1
                print(f"eures     {term or '(tout)':16} p{page} +{len(jvs)}", flush=True)
                if len(jvs) < 50:
                    break
            except Exception as e:
                erreurs.append(f"eures/{term}/{page}: {str(e)[:120]}")
                print("eures ERREUR", str(e)[:120], flush=True)
                break
            time.sleep(10)
    return n

run_eures([""], 20)                      # les ~1000 plus récentes du Bas-Rhin
run_eures(TERMS[:20], 4)                 # puis par mot-clé

# conserver les offres déjà connues de moins de 30 jours
old = {}
if os.path.exists(OUT):
    try:
        for o in json.load(open(OUT, encoding="utf-8")).get("offres", []):
            d = pd.to_datetime(o.get("date"), errors="coerce", utc=True)
            if pd.notna(d) and (pd.Timestamp.now(tz="UTC") - d).days <= 30:
                old[key(o)] = o
    except Exception as e:
        print("lecture ancien fichier impossible :", e)

if len(new) < 50 and old:
    print("Trop peu de résultats (blocage probable) : on garde l'ancien fichier.")
    raise SystemExit(0)

merged = {**old, **new}
offres = sorted(merged.values(), key=lambda o: o.get("date") or "", reverse=True)[:8000]
src = {}
for o in offres:
    src[o["source"]] = src.get(o["source"], 0) + 1
json.dump({"offres": offres, "erreurs": erreurs[:20], "sources": src, "genere": dt.datetime.utcnow().isoformat() + "Z"},
          open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(f"{len(offres)} offres écrites dans {OUT}", src)
