/* B.Job's : Worker d'agrégation d'offres (Cloudflare Workers, module) — AUCUNE clé, AUCUN secret.
Routes :  GET /search?q=métier&km=20   → { offres, erreurs, sources, genere }
GET /health                  → sources actives
Sources sans clé :
Bundesagentur   Agence fédérale allemande (Kehl, Offenburg…), API publique, plusieurs milliers d'offres
Arbeitnow       offres transfrontalières
Eurométropole   portail officiel de recrutement de la Ville et de l'Eurométropole de Strasbourg (recrutement.strasbourg.eu)
JobPublic       emploi public du Bas-Rhin : Eurométropole, CeA, mairies, HUS, syndicats… (jobpublic.fr)
Les offres Indeed / LinkedIn / Glassdoor / EURES (France Travail) sont collectées à part sur GitHub (Actions) dans offres.json,
fusionné directement par la page (index.html).
Ajouts v4 : RemoteOK (sans clé), Choisir le Service Public (open data, collecté par GitHub Actions), + sources OPTIONNELLES activées si la clé existe :
   France Travail (FT_CLIENT_ID, FT_CLIENT_SECRET) et Adzuna (ADZUNA_ID, ADZUNA_KEY).
   FRAÎCHEUR : filtre d'âge (?age=45 jours, défaut MAX_AGE_DAYS), échéances dépassées retirées, vérification « offre encore en ligne » (?verify=1, route /verify?url=).
   Variables facultatives : ALLOWED_ORIGIN, MAX_AGE_DAYS, VERIFY_MAX, CSP_JSON_URL. */

const HOME = { lat: 48.6083, lon: 7.7467, nom: "Schiltigheim" };
const nk = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
.replace(/^\d+\s*-\s*/, "").replace(/\bcedex\b.*$/, "").replace(/[\d’'-]+/g, " ").replace(/\s+/g, " ").trim();
const TOWNS = Object.fromEntries(Object.entries({
"Schiltigheim": [48.6083, 7.7467], "Strasbourg": [48.5734, 7.7521], "Bischheim": [48.6158, 7.7517],
"Hoenheim": [48.6244, 7.7525], "Souffelweyersheim": [48.6267, 7.7439], "Mundolsheim": [48.6372, 7.7106],
"Lampertheim": [48.6358, 7.6944], "Reichstett": [48.6486, 7.7561], "Vendenheim": [48.6683, 7.7156],
"Illkirch-Graffenstaden": [48.53, 7.715], "Ostwald": [48.545, 7.71], "Lingolsheim": [48.5567, 7.6833],
"Eckbolsheim": [48.5833, 7.6783], "Entzheim": [48.5442, 7.6417], "Geispolsheim": [48.5149, 7.6486],
"Fegersheim": [48.495, 7.68], "Brumath": [48.7333, 7.7167], "Haguenau": [48.8156, 7.7886],
"Molsheim": [48.54, 7.495], "Obernai": [48.4621, 7.4813], "Erstein": [48.4231, 7.66],
"Benfeld": [48.3733, 7.5917], "Selestat": [48.26, 7.45], "Saverne": [48.7417, 7.3617],
"Wissembourg": [49.0367, 7.95], "Kehl": [48.5736, 7.8153], "Offenburg": [48.4733, 7.9444],
"Lahr": [48.34, 7.87], "Achern": [48.63, 8.07], "Rastatt": [48.859, 8.209], "Baden-Baden": [48.7606, 8.2398],
"Willstatt": [48.5486, 7.9], "Rheinau": [48.6733, 7.9], "Appenweier": [48.5333, 8.0], "Oberkirch": [48.5333, 8.0833],
"Gengenbach": [48.4033, 8.0133], "Kappel-Grafenhausen": [48.2667, 7.7833], "Rust": [48.2667, 7.7167],
"Bischwiller": [48.7667, 7.8517], "Wasselonne": [48.6411, 7.4358], "Seltz": [48.8967, 8.0786],
"Niederbronn-les-Bains": [48.9517, 7.6417], "Mutzig": [48.5389, 7.4503], "Rosheim": [48.4944, 7.4772],
"Marlenheim": [48.6203, 7.4947], "Barr": [48.4142, 7.4511], "Gambsheim": [48.7003, 7.9006],
"Hochfelden": [48.7586, 7.5694], "Truchtersheim": [48.6678, 7.6144], "Bouxwiller": [48.8267, 7.4833],
"Soufflenheim": [48.8272, 7.9561], "Drusenheim": [48.7728, 7.9694], "Grendelbruch": [48.4856, 7.3347],
"Sarre-Union": [48.9367, 7.0894], "Haguenau": [48.8156, 7.7886]
}).map(([k, v]) => [nk(k), v]));
const geo = lieu => { const k = nk(lieu); if (!k) return null; if (TOWNS[k]) return TOWNS[k]; for (const t in TOWNS) if (k.startsWith(t)) return TOWNS[t]; return null };
const cap = s => String(s || "").replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const townIn = txt => { const k = " " + nk(txt) + " "; let best = null; for (const t in TOWNS) if (k.includes(" " + t + " ") && (!best || t.length > best.length)) best = t; return best };
const hav = (a, b, c, d) => { const r = x => x * Math.PI / 180, m = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(m)) };
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", ndash: "–", mdash: "—", euro: "€", laquo: "«", raquo: "»", oelig: "œ", OElig: "Œ", deg: "°", copy: "©", szlig: "ß", ntilde: "ñ",
agrave: "à", aacute: "á", acirc: "â", auml: "ä", ccedil: "ç", egrave: "è", eacute: "é", ecirc: "ê", euml: "ë", igrave: "ì", iacute: "í", icirc: "î", iuml: "ï", ocirc: "ô", ouml: "ö", ugrave: "ù", uacute: "ú", ucirc: "û", uuml: "ü",
Agrave: "À", Acirc: "Â", Auml: "Ä", Ccedil: "Ç", Egrave: "È", Eacute: "É", Ecirc: "Ê", Euml: "Ë", Icirc: "Î", Iuml: "Ï", Ocirc: "Ô", Ouml: "Ö", Ugrave: "Ù", Ucirc: "Û", Uuml: "Ü" };
const dec = s => {
let t = String(s == null ? "" : s);
for (let i = 0; i < 3; i++) {
const n = t.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
if (e[0] == "#") { try { return String.fromCodePoint(e[1].toLowerCase() == "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) } catch (x) { return m } }
return ENT[e] !== undefined ? ENT[e] : m;
});
if (n == t) break; t = n;
}
return t;
};
const strip = s => dec(String(s || "").replace(/<br\s*\/?>|<\/p>|<\/li>|<\/div>/gi, "\n").replace(/<[^>]+>/g, ""))
.replace(/<br\s*\/?>|<\/p>|<\/li>/gi, "\n").replace(/<[^>]+>/g, "").replace(/\u00a0/g, " ")
.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
const flat = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const ACC = [[/\bCommunaute\b/gi, "Communauté"], [/\bCollectivite\b/gi, "Collectivité"], [/\bEuropeenne\b/gi, "Européenne"], [/\bEurometropole\b/gi, "Eurométropole"],
[/\bMetropole\b/gi, "Métropole"], [/\bIngenierie\b/gi, "Ingénierie"], [/\bEtablissement/gi, "Établissement"], [/\bDepartement/gi, "Département"], [/\bRegion\b/gi, "Région"],
[/\bHopitaux\b/gi, "Hôpitaux"], [/\bUniversite\b/gi, "Université"], [/\bEcole\b/gi, "École"], [/\bCreche\b/gi, "Crèche"], [/\bSecurite\b/gi, "Sécurité"], [/\bSyndicat Mixte\b/gi, "Syndicat mixte"]];
const SMALL = new Set(["de", "du", "des", "la", "le", "les", "et", "en", "au", "aux", "sur"]);
const accents = t => ACC.reduce((x, [r, v]) => x.replace(r, v), t);
const nice = s => {
const t = String(s || "").trim();
if (!t) return t;
if (t !== t.toUpperCase() && t !== t.toLowerCase()) return accents(t);
return accents(t.toLowerCase().split(/\s+/).map((w, i) => {
if (/^\(.*\)$/.test(w)) return w.toUpperCase();
const m = /^([dl]['’])(.+)$/.exec(w);
if (m) return (i ? m[1] : m[1].toUpperCase()) + m[2].replace(/^./u, c => c.toUpperCase());
if (i && SMALL.has(w)) return w;
return w.split("-").map(x => x.replace(/^./u, c => c.toUpperCase())).join("-");
}).join(" "));
};
const contrat = s => /\bCDI\b|permanent|unbefristet/i.test(s) ? "CDI" : /\bCDD\b|contract|befristet|temporaire/i.test(s) ? "CDD" : /int[eé]rim|mission|zeitarbeit/i.test(s) ? "MIS" : /alternance|apprenti|ausbildung/i.test(s) ? "Alternance" : "";

async function http(url, opt = {}) {
const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(9000), headers: { Accept: "application/json", "User-Agent": "BJobs/3.0", ...(opt.headers || {}) } });
if (r.status == 204) return null;
if (!r.ok) throw new Error("HTTP " + r.status);
return r.json();
}
async function httpTxt(url) {
const r = await fetch(url, { signal: AbortSignal.timeout(9000), headers: { "User-Agent": "Mozilla/5.0 (compatible; BJobs/3.0)", "Accept-Language": "fr-FR,fr;q=0.9" } });
if (!r.ok) throw new Error("HTTP " + r.status);
return r.text();
}
const allOrThrow = (rs, label) => {
const ok = rs.filter(r => r.status == "fulfilled");
if (!ok.length && rs.length) throw new Error(label + " : " + ((rs[0].reason && rs[0].reason.message) || rs[0].reason));
return ok.flatMap(r => r.value);
};

/* ---------- Bundesagentur für Arbeit (API publique, en-tête public officiel, sans compte) ---------- */
async function bundesagentur({ q, km }) {
const um = String(Math.min(50, km)), jobs = [];
for (const wo of ["Kehl", "Offenburg"]) for (const page of [1, 2, 3]) jobs.push({ wo, page });
const rs = await Promise.allSettled(jobs.map(async ({ wo, page }) => {
const p = new URLSearchParams({ wo, umkreis: um, angebotsart: "1", size: "100", page: String(page) });
if (q) p.set("was", q);
const j = await http("https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v6/jobs?" + p, { headers: { "X-API-Key": "jobboerse-jobsuche", "User-Agent": "Jobsuche/2.9.2 (de.arbeitsagentur.jobboerse; build:1077; iOS 15.1.0) Alamofire/5.4.4" } });
// v6 a remplacé /pc/v4/jobs (qui renvoie 403 désormais) ; le nom des champs a aussi un peu bougé
// selon les sources (ergebnisliste/stellenangebote, firma/arbeitgeber...), d'où les deux variantes ci-dessous.
return ((j && (j.ergebnisliste || j.stellenangebote)) || []).map(o => {
const a = (o.stellenlokationen && o.stellenlokationen[0] && o.stellenlokationen[0].adresse) || o.arbeitsort || {};
const c = a.koordinaten || {}, g = (c.lat && c.lon) ? [c.lat, c.lon] : geo(a.ort);
if (g && hav(HOME.lat, HOME.lon, g[0], g[1]) > km) return null;
const ref = o.referenznummer || o.refnr || "", titre = o.stellenangebotsTitel || o.titel || o.beruf || "";
return {
titre, entreprise: o.firma || o.arbeitgeber || "", lieu: a.ort || "", lat: g && g[0], lon: g && g[1],
typeContrat: contrat(titre), duree: "", salaire: "", exp: "",
date: o.aktuelleVeroeffentlichungsdatum || o.modifikationsTimestamp || "",
description: [o.beruf, a.plz && a.ort ? a.plz + " " + a.ort : ""].filter(Boolean).join(" — "),
url: o.externeUrl || (ref ? "https://www.arbeitsagentur.de/jobsuche/jobdetail/" + ref : ""),
secteur: "", rome: "", tt: false, source: "Bundesagentur (Allemagne)", srcUrl: "https://www.arbeitsagentur.de"
};
}).filter(Boolean);
}));
return allOrThrow(rs, "Bundesagentur");
}

/* ---------- Arbeitnow (sans clé) ---------- */
async function arbeitnow({ q, km }) {
const j = await http("https://www.arbeitnow.com/api/job-board-api");
const w = nk(q).split(" ").filter(Boolean), out = [];
for (const o of (j && j.data) || []) {
const g = geo(o.location);
if (!g || hav(HOME.lat, HOME.lon, g[0], g[1]) > km) continue;
const txt = nk(o.title + " " + o.company_name + " " + (o.tags || []).join(" ") + " " + strip(o.description));
if (w.length && !w.every(x => txt.includes(x))) continue;
out.push({
titre: strip(o.title), entreprise: o.company_name || "", lieu: o.location, lat: g[0], lon: g[1],
typeContrat: contrat((o.job_types || []).join(" ")), duree: "", salaire: "", exp: "",
date: o.created_at ? new Date(o.created_at * 1000).toISOString() : "", description: strip(o.description), url: o.url,
secteur: (o.tags || [])[0] || "", rome: "", tt: !!o.remote, source: "Arbeitnow (Allemagne)", srcUrl: "https://www.arbeitnow.com"
});
}
return out;
}

/* ---------- Ville et Eurométropole de Strasbourg (portail officiel Kioskemploi, HTML public) ---------- */
async function kiosk({ q }) {
const base = "https://recrutement.strasbourg.eu", w = nk(q).split(" ").filter(Boolean);
const pages = [base + "/search/list", ...[2, 3, 4, 5, 6, 7, 8].map(n => base + "/search/list/page-" + n)];
const rs = await Promise.allSettled(pages.map(async u => {
const h = await httpTxt(u), out = [], re = /<a\b[^>]*href="((?:https:\/\/recrutement\.strasbourg\.eu)?\/(\d+)\/\d+\/[^"#?]+)"[^>]*>([\s\S]*?)<\/a>/gi;
let m;
while ((m = re.exec(h))) out.push({ id: m[2], url: m[1].startsWith("http") ? m[1] : base + m[1], txt: strip(m[3]).replace(/\s+/g, " ").trim() });
return out;
}));
const byId = new Map();
for (const o of allOrThrow(rs, "Eurométropole")) { const p = byId.get(o.id); if (!p || o.txt.length > p.txt.length) byId.set(o.id, o) }
const g = (t, re) => ((re.exec(t) || [])[1] || "").trim(), out = [];
for (const { url, txt } of byId.values()) {
const fx = x => String(x || "").replace(/(\p{L});(?=\s|$)/gu, "$1").trim();
const titre = fx(txt.split(/\(Nouvelle fen[êe]tre\)|\sDirection\s*:/i)[0]);
if (!titre || /^en savoir plus$/i.test(titre)) continue;
const dir = fx(g(txt, /Direction\s*:\s*(.+?)\s*(?:Type de recrutement|Lieu de travail|$)/i)), type = fx(g(txt, /Type de recrutement\s*:\s*(.+?)\s*(?:Lieu de travail|Temps de travail|Date limite|En savoir|$)/i)),
lieu = g(txt, /Lieu de travail\s*:\s*(.+?)\s*(?:Temps de travail|Date limite|En savoir|$)/i), tps = g(txt, /Temps de travail\s*:\s*(.+?)\s*(?:Date limite|En savoir|$)/i),
lim = g(txt, /Date limite[^:]*:\s*(\d\d\/\d\d\/\d{4})/i);
if (w.length && !w.every(x => nk(titre + " " + dir).includes(x))) continue;
const ech = (/^(\d\d)\/(\d\d)\/(\d{4})$/.exec(lim) || []), echeance = ech[1] ? `${ech[3]}-${ech[2]}-${ech[1]}` : "";
if (echeance && Date.parse(echeance) + 864e5 < Date.now()) continue;
const gg = TOWNS.strasbourg;
out.push({
titre, entreprise: "Ville et Eurométropole de Strasbourg", lieu: "Strasbourg", lat: gg[0], lon: gg[1],
typeContrat: /temporaire|vacataire|saisonnier/i.test(type) ? "CDD" : /apprentissage/i.test(type) ? "Alternance" : "",
duree: [type, tps].filter(Boolean).join(" · "), salaire: "", exp: "", date: "", echeance,
description: [dir && "Direction : " + dir, type && "Type de recrutement : " + type, lim && "Candidature avant le " + lim].filter(Boolean).join("\n"),
url, secteur: "", rome: "", tt: false, source: "Eurométropole de Strasbourg", srcUrl: base
});
}
return out;
}

/* ---------- JobPublic (emploi public autour de Strasbourg, HTML public) ---------- */
async function jobpublic({ q, km }) {
const w = nk(q).split(" ").filter(Boolean);
const rs = await Promise.allSettled(Array.from({ length: 15 }, (_, i) => i + 1).map(async p => {
const h = await httpTxt("https://jobpublic.fr/ville/strasbourg" + (p > 1 ? "?page=" + p : "")), out = [], re = /<a\b[^>]*href="(https:\/\/jobpublic\.fr\/jobs\/[^"#?]+)"[^>]*>([\s\S]*?)<\/a>/gi;
let m;
while ((m = re.exec(h))) {
const url = m[1], inner = m[2], clean = x => strip(x).replace(/\s+/g, " ").trim();
const emp = nice(clean((/alt="Logo\s+([^"]+)"/i.exec(inner) || [])[1] || ""));
const hs = [...inner.matchAll(/<h\d[^>]*>([\s\S]*?)<\/h\d>/gi)].map(x => clean(x[1])).filter(Boolean);
let body = clean(inner.replace(/<img[^>]*>/gi, ""));
const eo = emp ? body.toLowerCase().indexOf(emp.toLowerCase()) : -1;
if (eo == 0) body = body.slice(emp.length).trim();
else if (/^\S/.test(body) && alt0(inner) && body.toLowerCase().startsWith(alt0(inner).toLowerCase())) body = body.slice(alt0(inner).length).trim();
const slug = url.split("/").pop().replace(/-\d+$/, "");
let titre = hs.find(x => flat(x) != flat(emp)) || "";
if (titre) body = body.replace(titre, "").trim();
else {
const tg = flat(slug), toks = body.split(" ");
let acc = "";
for (let i = 0; i < toks.length && i < 30 && tg.length >= 6; i++) {
acc += (acc ? " " : "") + toks[i];
if (flat(acc).startsWith(tg)) { titre = acc; body = toks.slice(i + 1).join(" "); break }
}
if (!titre) titre = slug.replace(/-/g, " ").replace(/^./, c => c.toUpperCase());
}
const desc = body.replace(/\s*(Plein temps|Temps partiel)?\s*Non renseign[ée]\s*$/i, "").trim();
const t = townIn(emp + " " + titre + " " + desc.slice(0, 200)), g = t && TOWNS[t];
if (g && hav(HOME.lat, HOME.lon, g[0], g[1]) > km) continue;
if (w.length && !w.every(x => nk(titre + " " + emp + " " + desc).includes(x))) continue;
out.push({
titre, entreprise: emp, lieu: t ? cap(t) : "Bas-Rhin", lat: g ? g[0] : null, lon: g ? g[1] : null,
typeContrat: contrat(titre + " " + desc.slice(0, 300)), duree: /Temps partiel/i.test(inner) ? "Temps partiel" : /Plein temps/i.test(inner) ? "Temps plein" : "",
salaire: "", exp: "", date: "", description: desc.slice(0, 1500), url, secteur: "Fonction publique", rome: "", tt: false,
source: "JobPublic (emploi public)", srcUrl: "https://jobpublic.fr"
});
}
return out;
}));
const seen = new Map();
for (const o of allOrThrow(rs, "JobPublic")) seen.set(o.url, o);
return [...seen.values()];
}
const alt0 = inner => { const m = /alt="Logo\s+([^"]+)"/i.exec(inner); return m ? strip(m[1]).replace(/\s+/g, " ").trim() : "" };


/* ---------- Jobgether (API publique, SANS clé, SANS inscription — spécialisée IT/tech/IA/remote, OpenAPI 3.1) ---------- */
async function jobgether({ q, km }) {
  const kw = q || "developer", out = [];
  for (const loc of ["strasbourg", "france"]) {
    try {
      const j = await http("https://jobgether.com/api/v1/jobs?keyword=" + encodeURIComponent(kw) + "&locations=" + loc + "&limit=25&sort=date");
      for (const o of (j && j.jobs) || []) {
        const lieu = o.location || o.city || loc;
        const g = geo(lieu);
        if (g && hav(HOME.lat, HOME.lon, g[0], g[1]) > km && loc !== "france") continue;
        out.push({
          titre: strip(o.title || ""), entreprise: o.company || "", lieu: cap(lieu), lat: g ? g[0] : null, lon: g ? g[1] : null,
          typeContrat: contrat((o.contractType || "") + " " + (o.employmentType || "")), duree: o.employmentType || "",
          salaire: o.salaryRange || "", exp: o.experience || "",
          date: o.postedAt || o.createdAt || "", description: strip(o.description || "").slice(0, 1500),
          url: o.url || "", secteur: (o.jobFunctions || [])[0] || "", rome: "", tt: /remote|télétravail/i.test((o.workModel || "") + " " + lieu),
          source: "Jobgether (IT/IA)", srcUrl: "https://jobgether.com"
        });
      }
    } catch (e) { /* loc non trouvée, on continue */ }
  }
  // dédupliquer par URL
  const seen = new Map();
  for (const o of out) if (o.url && !seen.has(o.url)) seen.set(o.url, o);
  return [...seen.values()];
}

/* ---------- La Bonne Alternance (OPTIONNEL : LBA_API_KEY — alternance IT/dev/IA autour de Strasbourg, API publique beta.gouv.fr) ---------- */
async function labonnealternance({ q, km, env }) {
  // Codes ROME informatique : M1805 (dev), M1802 (expertise), M1801 (admin sys/réseau), M1806 (conseil), M1803 (direction SI), M1810 (data/IA)
  const romes = "M1805,M1802,M1801,M1806,M1803,M1810";
  const p = new URLSearchParams({ romes, latitude: String(HOME.lat), longitude: String(HOME.lon), radius: String(Math.min(50, km)), caller: "bjobs" });
  const headers = { Accept: "application/json" };
  if (env.LBA_API_KEY) headers["Authorization"] = "Bearer " + env.LBA_API_KEY;
  const j = await http("https://api.apprentissage.beta.gouv.fr/api/v1/jobs/search?" + p, { headers });
  const out = [];
  for (const o of (j && j.jobs) || (j && j.matchas) || []) {
    const e = o.company || o.entreprise || {};
    const l = o.place || o.lieu || {};
    const titre = o.title || o.intitule || "";
    const w = nk(q).split(" ").filter(Boolean);
    if (w.length && !w.every(x => nk(titre + " " + (e.name || e.enseigne || "") + " " + (o.description || "")).includes(x))) continue;
    out.push({
      titre, entreprise: e.name || e.enseigne || "", lieu: l.city || l.fullAddress || "Strasbourg",
      lat: l.latitude || null, lon: l.longitude || null, typeContrat: "Alternance",
      duree: o.duration || "", salaire: "", exp: o.diplomaLevel || "",
      date: o.createdAt || o.dateCreation || "", description: strip(o.description || o.romeDetails?.definition || "").slice(0, 1500),
      url: o.url || ("https://labonnealternance.apprentissage.beta.gouv.fr/recherche?romes=" + romes),
      secteur: "Informatique / IA", rome: o.romeCode || "", tt: false,
      source: "La Bonne Alternance (alternance IT)", srcUrl: "https://labonnealternance.apprentissage.beta.gouv.fr"
    });
  }
  return out;
}

/* ---------- Remotive (API publique, SANS clé — remote tech/dev/design/marketing, max 4 appels/jour) ---------- */
async function remotive({ q }) {
  const j = await http("https://remotive.com/api/remote-jobs?limit=100");
  const w = nk(q).split(" ").filter(Boolean), out = [];
  for (const o of (j && j.jobs) || []) {
    if (!o.title || !o.url) continue;
    const txt = nk(o.title + " " + (o.company_name || "") + " " + (o.category || "") + " " + (o.tags || []).join(" "));
    if (w.length && !w.every(x => txt.includes(x))) continue;
    out.push({
      titre: strip(o.title), entreprise: o.company_name || "", lieu: o.candidate_required_location || "Remote", lat: null, lon: null,
      typeContrat: contrat(o.job_type || ""), duree: o.job_type || "",
      salaire: o.salary || "", exp: "",
      date: o.publication_date || "", description: strip(o.description || "").slice(0, 1500),
      url: o.url, secteur: o.category || "", rome: "",
      tt: true, source: "Remotive (remote tech)", srcUrl: "https://remotive.com"
    });
  }
  return out;
}

/* ---------- Jobicy (API publique, SANS clé — remote jobs, filtre geo/industry) ---------- */
async function jobicy({ q }) {
  const out = [];
  for (const industry of ["engineering", "marketing", "design", "customer-support", "management-finance"]) {
    try {
      const j = await http("https://jobicy.com/api/v2/remote-jobs?count=50&geo=europe&industry=" + industry);
      for (const o of (j && j.jobs) || []) {
        if (!o.jobTitle || !o.url) continue;
        const txt = nk(o.jobTitle + " " + (o.companyName || "") + " " + (o.jobIndustry || ""));
        const w = nk(q).split(" ").filter(Boolean);
        if (w.length && !w.every(x => txt.includes(x))) continue;
        out.push({
          titre: strip(o.jobTitle), entreprise: o.companyName || "", lieu: o.jobGeo || "Remote Europe", lat: null, lon: null,
          typeContrat: contrat(o.jobType || ""), duree: o.jobType || "",
          salaire: (o.annualSalaryMin && o.annualSalaryMax) ? `${o.annualSalaryMin}–${o.annualSalaryMax} ${o.salaryCurrency || "USD"} / an` : "",
          exp: o.jobLevel || "",
          date: o.pubDate || "", description: strip(o.jobExcerpt || o.jobDescription || "").slice(0, 1500),
          url: o.url, secteur: o.jobIndustry || "", rome: "",
          tt: true, source: "Jobicy (remote Europe)", srcUrl: "https://jobicy.com"
        });
      }
    } catch (e) { /* industry non trouvée */ }
  }
  const seen = new Map();
  for (const o of out) if (o.url && !seen.has(o.url)) seen.set(o.url, o);
  return [...seen.values()];
}

/* ---------- Himalayas (API publique, SANS clé — 95 000+ remote jobs, filtre country/keyword) ---------- */
async function himalayas({ q }) {
  const out = [], w = nk(q).split(" ").filter(Boolean);
  for (let page = 1; page <= 3; page++) {
    try {
      const kw = q || "developer";
      const j = await http("https://himalayas.app/jobs/api/search?q=" + encodeURIComponent(kw) + "&country=FR&sort=recent&page=" + page + "&limit=20");
      for (const o of (j && j.jobs) || (j && j.data) || []) {
        if (!o.title) continue;
        out.push({
          titre: strip(o.title), entreprise: o.companyName || (o.company && o.company.name) || "", lieu: o.location || "Remote",
          lat: null, lon: null, typeContrat: contrat(o.employmentType || ""), duree: o.employmentType || "",
          salaire: (o.minSalary && o.maxSalary) ? `${o.minSalary}–${o.maxSalary} ${o.salaryCurrency || "USD"} / an` : "",
          exp: o.seniority || "",
          date: o.pubDate || o.postedAt || "", description: strip(o.excerpt || o.description || "").slice(0, 1500),
          url: o.applicationUrl || o.url || ("https://himalayas.app/jobs/" + (o.slug || "")),
          secteur: o.categories ? o.categories[0] : "", rome: "",
          tt: true, source: "Himalayas (remote world)", srcUrl: "https://himalayas.app"
        });
      }
    } catch (e) { break; }
  }
  return out;
}

/* ---------- Working Nomads (API publique, SANS clé — remote jobs catégorisées) ---------- */
async function workingnomads({ q }) {
  const j = await http("https://www.workingnomads.com/api/exposed_jobs/");
  const w = nk(q).split(" ").filter(Boolean), out = [];
  for (const o of (Array.isArray(j) ? j : (j && j.jobs) || [])) {
    if (!o.title || !o.url) continue;
    const txt = nk(o.title + " " + (o.company_name || "") + " " + (o.category_name || ""));
    if (w.length && !w.every(x => txt.includes(x))) continue;
    out.push({
      titre: strip(o.title), entreprise: o.company_name || "", lieu: o.location || "Remote", lat: null, lon: null,
      typeContrat: "", duree: "",
      salaire: "", exp: "",
      date: o.pub_date || "", description: strip(o.description || "").slice(0, 1500),
      url: o.url, secteur: o.category_name || "", rome: "",
      tt: true, source: "Working Nomads (remote)", srcUrl: "https://www.workingnomads.com"
    });
  }
  return out;
}

/* ---------- RemoteJobs.org (API publique, SANS clé, pagination offset, 800+ offres) ---------- */
async function remotejobsorg({ q }) {
  const out = [], w = nk(q).split(" ").filter(Boolean);
  for (let off = 0; off < 150; off += 50) {
    try {
      const p = new URLSearchParams({ limit: "50", offset: String(off) });
      if (q) p.set("q", q);
      const j = await http("https://remotejobs.org/api/v1/jobs?" + p);
      const arr = (j && j.jobs) || (j && j.data) || [];
      for (const o of arr) {
        if (!o.title) continue;
        out.push({
          titre: strip(o.title), entreprise: (o.company && o.company.name) || "", lieu: o.location || "Remote", lat: null, lon: null,
          typeContrat: contrat(o.type || ""), duree: o.type || "",
          salaire: "", exp: "",
          date: o.posted_at || "", description: strip(o.description || "").slice(0, 1500),
          url: o.url || o.apply_url || "", secteur: (o.category && o.category.name) || "", rome: "",
          tt: true, source: "RemoteJobs.org", srcUrl: "https://remotejobs.org"
        });
      }
      if (arr.length < 50) break;
    } catch (e) { break; }
  }
  return out;
}

/* ---------- Remotewx (API publique, SANS clé — remote listings) ---------- */
async function remotewx({ q }) {
  const j = await http("https://remotewx.com/api");
  const w = nk(q).split(" ").filter(Boolean), out = [];
  for (const o of (Array.isArray(j) ? j : (j && j.jobs) || [])) {
    if (!o.title || !o.url) continue;
    const txt = nk(o.title + " " + (o.company || o.company_name || "") + " " + (o.category || ""));
    if (w.length && !w.every(x => txt.includes(x))) continue;
    out.push({
      titre: strip(o.title), entreprise: o.company || o.company_name || "", lieu: o.region || "Remote", lat: null, lon: null,
      typeContrat: contrat(o.type || ""), duree: o.type || "",
      salaire: "", exp: "",
      date: o.date || o.pub_date || "", description: strip(o.description || "").slice(0, 1500),
      url: o.url, secteur: o.category || "", rome: "",
      tt: true, source: "Remotewx", srcUrl: "https://remotewx.com"
    });
  }
  return out;
}

/* ---------- The Muse (API publique, SANS clé pour requêtes basiques — tech jobs) ---------- */
async function themuse({ q }) {
  const out = [], w = nk(q).split(" ").filter(Boolean);
  for (let page = 0; page < 3; page++) {
    try {
      const p = new URLSearchParams({ page: String(page), descending: "true" });
      if (q) p.set("category", "Engineering");
      const j = await http("https://www.themuse.com/api/public/jobs?" + p);
      for (const o of (j && j.results) || []) {
        if (!o.name) continue;
        const locs = (o.locations || []).map(l => l.name).join(", ") || "Remote";
        const txt = nk(o.name + " " + (o.company && o.company.name || "") + " " + locs);
        if (w.length && !w.every(x => txt.includes(x))) continue;
        out.push({
          titre: strip(o.name), entreprise: (o.company && o.company.name) || "", lieu: locs, lat: null, lon: null,
          typeContrat: "", duree: (o.levels || []).map(l => l.name).join(", "),
          salaire: "", exp: (o.levels || []).map(l => l.name).join(", "),
          date: o.publication_date || "", description: strip(o.contents || "").slice(0, 1500),
          url: (o.refs && o.refs.landing_page) || "", secteur: (o.categories || []).map(c => c.name).join(", "), rome: "",
          tt: /remote/i.test(locs), source: "The Muse (tech)", srcUrl: "https://www.themuse.com"
        });
      }
      if (!j || !j.results || j.results.length < 20) break;
    } catch (e) { break; }
  }
  return out;
}

/* ---------- RemoteOK (API JSON publique, SANS clé — attribution : on garde le lien vers l'offre d'origine) ---------- */
async function remoteok({ q }) {
  if (!nk(q)) return [];                       // sans mot-clé : ~100 offres mondiales, du bruit pour une recherche locale
  const j = await http("https://remoteok.com/api"), w = nk(q).split(" ").filter(Boolean), out = [];
  for (const o of Array.isArray(j) ? j : []) {
    if (!o || !o.position || !o.url) continue;   // 1er élément du tableau = mentions légales
    const txt = nk(o.position + " " + (o.company || "") + " " + (o.tags || []).join(" "));
    if (w.length && !w.every(x => txt.includes(x))) continue;
    out.push({
      titre: strip(o.position), entreprise: o.company || "", lieu: o.location || "Télétravail", lat: null, lon: null,
      typeContrat: "", duree: "", salaire: o.salary_min ? `${o.salary_min}–${o.salary_max || ""} $ / an` : "", exp: "",
      date: o.date || "", description: strip(o.description).slice(0, 1500), url: o.url,
      secteur: (o.tags || [])[0] || "", rome: "", tt: true, source: "RemoteOK (télétravail)", srcUrl: "https://remoteok.com"
    });
  }
  return out;
}

/* ---------- France Travail (OPTIONNEL : actif seulement si FT_CLIENT_ID + FT_CLIENT_SECRET existent) ---------- */
let FT = { v: "", exp: 0 };
async function ftToken(env) {
  if (FT.v && Date.now() < FT.exp) return FT.v;
  const r = await fetch("https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire", {
    method: "POST", signal: AbortSignal.timeout(9000), headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: env.FT_CLIENT_ID, client_secret: env.FT_CLIENT_SECRET, scope: "api_offresdemploiv2 o2dsoffre" })
  });
  if (!r.ok) throw new Error("France Travail (jeton) HTTP " + r.status);
  const j = await r.json();
  FT = { v: j.access_token, exp: Date.now() + Math.max(60, (j.expires_in || 1500) - 60) * 1000 };
  return FT.v;
}
async function francetravail({ q, km, env }) {
  const tok = await ftToken(env), rs = await Promise.allSettled(["0-149", "150-299", "300-449"].map(async range => {
    const p = new URLSearchParams({ commune: "67447", distance: String(Math.min(50, km)), range, sort: "1" });   // 67447 = Schiltigheim, sort 1 = plus récentes
    if (q) p.set("motsCles", q);
    const j = await http("https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search?" + p, { headers: { Authorization: "Bearer " + tok } });
    return ((j && j.resultats) || []).map(o => {
      const l = o.lieuTravail || {};
      return {
        titre: o.intitule || "", entreprise: (o.entreprise && o.entreprise.nom) || "", lieu: nice(String(l.libelle || "").replace(/^\d+\s*-\s*/, "")),
        lat: l.latitude || null, lon: l.longitude || null, typeContrat: contrat((o.typeContrat || "") + " " + (o.typeContratLibelle || "")),
        duree: o.dureeTravailLibelle || "", salaire: (o.salaire && o.salaire.libelle) || "", exp: o.experienceLibelle || "",
        date: o.dateActualisation || o.dateCreation || "", description: strip(o.description).slice(0, 1500),
        url: (o.origineOffre && o.origineOffre.urlOrigine) || ("https://candidat.francetravail.fr/offres/recherche/detail/" + o.id),
        secteur: o.secteurActiviteLibelle || "", rome: o.romeCode || "", tt: false, source: "France Travail", srcUrl: "https://candidat.francetravail.fr"
      };
    });
  }));
  return allOrThrow(rs, "France Travail");
}

/* ---------- Adzuna (OPTIONNEL : ADZUNA_ID + ADZUNA_KEY, inscription gratuite sur developer.adzuna.com) ---------- */
async function adzuna({ q, km, env }) {
  const p = new URLSearchParams({ app_id: env.ADZUNA_ID, app_key: env.ADZUNA_KEY, results_per_page: "50", where: "Strasbourg", distance: String(Math.min(50, km)), sort_by: "date", max_days_old: "30" });
  if (q) p.set("what", q);
  const j = await http("https://api.adzuna.com/v1/api/jobs/fr/search/1?" + p);
  return ((j && j.results) || []).map(o => ({
    titre: strip(o.title), entreprise: (o.company && o.company.display_name) || "", lieu: (o.location && o.location.display_name) || "",
    lat: o.latitude || null, lon: o.longitude || null, typeContrat: contrat((o.contract_type || "") + " " + (o.contract_time || "")), duree: "",
    salaire: o.salary_min ? `${Math.round(o.salary_min)}–${Math.round(o.salary_max || o.salary_min)} € / an` : "", exp: "",
    date: o.created || "", description: strip(o.description), url: o.redirect_url, secteur: (o.category && o.category.label) || "", rome: "", tt: false,
    source: "Adzuna", srcUrl: "https://www.adzuna.fr"
  }));
}

/* ---------- Choisir le Service Public (open data data.gouv.fr, Licence Ouverte 2.0) ----------
   Le CSV hebdomadaire (~145 Mo) est trop lourd pour un Worker : GitHub Actions le filtre (Bas-Rhin), vérifie que chaque offre est encore en ligne,
   et publie offres-public.json. Le Worker lit ce petit fichier — et le REFUSE s'il est trop vieux (> 3 jours) pour ne jamais servir du périmé. */
async function cspOpen({ q, km, env }) {
  const j = await http(env.CSP_JSON_URL || "https://raw.githubusercontent.com/alphakorner/B.Job-s/main/offres-public.json");
  const age = Date.now() - Date.parse(j && j.genere);
  if (!j || !Array.isArray(j.offres) || isNaN(age) || age > 3 * 864e5) throw new Error("Choisir le Service Public : fichier absent ou périmé (> 3 jours)");
  const w = nk(q).split(" ").filter(Boolean), out = [];
  for (const o of j.offres) {
    const t = townIn(o.lieu), g = (o.lat && o.lon) ? [o.lat, o.lon] : (geo(o.lieu) || (t && TOWNS[t]));
    if (g && hav(HOME.lat, HOME.lon, g[0], g[1]) > km) continue;
    if (w.length && !w.every(x => nk(o.titre + " " + o.entreprise + " " + (o.description || "")).includes(x))) continue;
    out.push({ ...o, lat: g ? g[0] : null, lon: g ? g[1] : null });
  }
  return out;
}

const buildSources = env => {
  const s = [
    /* ── Sources locales / France ── */
    { nom: "Bundesagentur", run: bundesagentur },
    { nom: "Arbeitnow", run: arbeitnow },
    { nom: "Eurométropole de Strasbourg", run: kiosk },
    { nom: "JobPublic", run: jobpublic },
    { nom: "Choisir le Service Public", run: cspOpen },
    { nom: "Jobgether", run: jobgether },
    /* ── Sources remote / tech / monde ── */
    { nom: "RemoteOK", run: remoteok },
    { nom: "Remotive", run: remotive },
    { nom: "Jobicy", run: jobicy },
    { nom: "Himalayas", run: himalayas },
    { nom: "Working Nomads", run: workingnomads },
    { nom: "RemoteJobs.org", run: remotejobsorg },
    { nom: "Remotewx", run: remotewx },
    { nom: "The Muse", run: themuse }
  ];
  /* ── Sources optionnelles (clés env) ── */
  if (env.FT_CLIENT_ID && env.FT_CLIENT_SECRET) s.push({ nom: "France Travail", run: francetravail });
  if (env.ADZUNA_ID && env.ADZUNA_KEY) s.push({ nom: "Adzuna", run: adzuna });
  if (env.LBA_API_KEY) s.push({ nom: "La Bonne Alternance", run: labonnealternance });
  return s;
};

/* ---------- Fraîcheur : l'offre est-elle ENCORE en ligne ? (uniquement sur les sites dont la page renvoie un vrai 404 / un message « dépubliée ») ---------- */
const CHECKABLE = /(^|\.)(choisirleservicepublic\.gouv\.fr|jobpublic\.fr|recrutement\.strasbourg\.eu|arbeitnow\.com)$/;
const DEAD = /offre a [ée]t[ée] d[ée]publi[ée]e|n['’]est plus accessible|offre (est )?(expir[ée]e|pourvue|cl[oô]tur[ée]e|supprim[ée]e)|poste (est )?pourvu|offre n['’]existe plus|page introuvable|no longer (available|accepting)|position (has been )?filled|nicht mehr verf[üu]gbar/i;
const checkable = url => { try { return CHECKABLE.test(new URL(url).hostname) } catch (e) { return false } };
async function alive(url) {   // true = en ligne, false = retirée, null = impossible à savoir (on ne jette pas)
  if (!checkable(url)) return null;
  try {
    const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(5000), headers: { "User-Agent": "Mozilla/5.0 (compatible; BJobs/4.0)", "Accept-Language": "fr-FR,fr;q=0.9" } });
    if (r.status == 404 || r.status == 410) return false;
    if (!r.ok) return null;
    return DEAD.test((await r.text()).slice(0, 80000)) ? false : true;
  } catch (e) { return null }
}


const cors = env => ({ "Access-Control-Allow-Origin": (env && env.ALLOWED_ORIGIN) || "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" });
const out = (body, env, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...cors(env), ...extra } });

export default {
async fetch(req, env, ctx) {
env = env || {};
const SOURCES = buildSources(env);
const u = new URL(req.url);
if (req.method == "OPTIONS") return new Response(null, { status: 204, headers: cors(env) });
if (u.pathname == "/" || u.pathname == "/health")
return out({ ok: true, sources: Object.fromEntries(SOURCES.map(s => [s.nom, "active"]).concat([["France Travail", env.FT_CLIENT_ID ? "active" : "inactive (FT_CLIENT_ID / FT_CLIENT_SECRET absents)"], ["Adzuna", env.ADZUNA_ID ? "active" : "inactive (ADZUNA_ID / ADZUNA_KEY absents)"]].filter(([k]) => !SOURCES.some(s => s.nom == k)))), fraicheur: { ageMaxJours: +env.MAX_AGE_DAYS || 45, verify: "?verify=1 (max " + (+env.VERIFY_MAX || 10) + " offres)" } }, env);
if (u.pathname == "/verify") {
const target = u.searchParams.get("url") || "";
if (!checkable(target)) return out({ url: target, vivante: null, note: "domaine non vérifiable (SPA ou hors liste)" }, env);
return out({ url: target, vivante: await alive(target), verifie: new Date().toISOString() }, env, 200, { "Cache-Control": "public, max-age=900" });
}
if (u.pathname != "/search") return out({ erreur: "Route inconnue" }, env, 404);

const q = (u.searchParams.get("q") || "").trim().slice(0, 80);
const km = Math.min(50, Math.max(5, parseInt(u.searchParams.get("km")) || 20));
const age = Math.min(365, Math.max(1, parseInt(u.searchParams.get("age")) || +env.MAX_AGE_DAYS || 45));
const verifyN = u.searchParams.get("verify") == "1" ? Math.min(30, Math.max(1, +env.VERIFY_MAX || 10)) : 0;
const ck = new Request(`https://cache.bjobs/s?q=${encodeURIComponent(q.toLowerCase())}&km=${km}&age=${age}&v=${verifyN}&sources=${SOURCES.length}`);
const cache = typeof caches != "undefined" ? caches.default : null;
if (cache && !u.searchParams.has("fresh")) {
const hit = await cache.match(ck);
if (hit) return new Response(hit.body, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", ...cors(env), "x-cache": "HIT" } });
}

const erreurs = [], sources = {}, all = [];
const res = await Promise.allSettled(SOURCES.map(s => s.run({ q, km, env })));
res.forEach((r, i) => {
if (r.status == "fulfilled") { sources[SOURCES[i].nom] = r.value.length; all.push(...r.value) }
else erreurs.push(SOURCES[i].nom + " : " + ((r.reason && r.reason.message) || r.reason));
});

const seen = new Map();
for (const o of all) {
if (!o.titre || !o.url) continue;
const k = nk(o.titre) + "|" + nk(o.entreprise) + "|" + nk(o.lieu);
const p = seen.get(k);
if (!p) seen.set(k, o);
else if (!p.description && o.description) p.description = o.description;
}
const t = x => { const d = Date.parse(x.date); return isNaN(d) ? 0 : d };
const now = Date.now();
const fresh = o => { const d = Date.parse(o.date); if (!isNaN(d) && now - d > age * 864e5) return false; const e = Date.parse(o.echeance); return isNaN(e) || e + 864e5 >= now };
let liste = [...seen.values()].sort((a, b) => t(b) - t(a));
const total = liste.length;
liste = liste.filter(fresh);
let retirees = 0;
if (verifyN) {
const cand = liste.filter(o => checkable(o.url)).slice(0, verifyN), etat = await Promise.all(cand.map(o => alive(o.url))), dead = new Set();
cand.forEach((o, i) => { o.verifie = etat[i]; o.verifieLe = new Date().toISOString(); if (etat[i] === false) dead.add(o) });
retirees = dead.size; liste = liste.filter(o => !dead.has(o));
}
const offres = liste.slice(0, 1500);
const body = { offres, erreurs, sources, ecartees: { tropAnciennes: total - liste.length - retirees, retiréesEnLigne: retirees, ageMaxJours: age }, genere: new Date().toISOString() };
const headers = offres.length ? { "Cache-Control": "public, max-age=600", "x-cache": "MISS" } : { "Cache-Control": "no-store" };
const resp = out(body, env, 200, headers);
if (cache && offres.length) ctx && ctx.waitUntil && ctx.waitUntil(cache.put(ck, resp.clone()));
return resp;
}
};
