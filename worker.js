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
   Variable facultative : ALLOWED_ORIGIN (ex. https://monpseudo.github.io), "*" par défaut. */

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
    const j = await http("https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobs?" + p, { headers: { "X-API-Key": "jobboerse-jobsuche", "User-Agent": "Jobsuche/2.9.2 (de.arbeitsagentur.jobboerse; build:1077; iOS 15.1.0) Alamofire/5.4.4" } });
    return ((j && j.stellenangebote) || []).map(o => {
      const a = o.arbeitsort || {}, c = a.koordinaten || {}, g = (c.lat && c.lon) ? [c.lat, c.lon] : geo(a.ort);
      if (g && hav(HOME.lat, HOME.lon, g[0], g[1]) > km) return null;
      return {
        titre: o.titel || o.beruf || "", entreprise: o.arbeitgeber || "", lieu: a.ort || "", lat: g && g[0], lon: g && g[1],
        typeContrat: contrat(o.titel || ""), duree: "", salaire: "", exp: "",
        date: o.aktuelleVeroeffentlichungsdatum || o.modifikationsTimestamp || "",
        description: [o.beruf, a.plz && a.ort ? a.plz + " " + a.ort : ""].filter(Boolean).join(" — "),
        url: o.externeUrl || (o.refnr ? "https://www.arbeitsagentur.de/jobsuche/jobdetail/" + o.refnr : ""),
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
    const gg = TOWNS.strasbourg;
    out.push({
      titre, entreprise: "Ville et Eurométropole de Strasbourg", lieu: "Strasbourg", lat: gg[0], lon: gg[1],
      typeContrat: /temporaire|vacataire|saisonnier/i.test(type) ? "CDD" : /apprentissage/i.test(type) ? "Alternance" : "",
      duree: [type, tps].filter(Boolean).join(" · "), salaire: "", exp: "", date: "",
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

const SOURCES = [
  { nom: "Bundesagentur", run: bundesagentur },
  { nom: "Arbeitnow", run: arbeitnow },
  { nom: "Eurométropole de Strasbourg", run: kiosk },
  { nom: "JobPublic", run: jobpublic }
];

const cors = env => ({ "Access-Control-Allow-Origin": (env && env.ALLOWED_ORIGIN) || "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" });
const out = (body, env, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...cors(env), ...extra } });

export default {
  async fetch(req, env, ctx) {
    env = env || {};
    const u = new URL(req.url);
    if (req.method == "OPTIONS") return new Response(null, { status: 204, headers: cors(env) });
    if (u.pathname == "/" || u.pathname == "/health")
      return out({ ok: true, sources: Object.fromEntries(SOURCES.map(s => [s.nom, "active (sans clé)"])) }, env);
    if (u.pathname != "/search") return out({ erreur: "Route inconnue" }, env, 404);

    const q = (u.searchParams.get("q") || "").trim().slice(0, 80);
    const km = Math.min(50, Math.max(5, parseInt(u.searchParams.get("km")) || 20));
    const ck = new Request(`https://cache.bjobs/s?q=${encodeURIComponent(q.toLowerCase())}&km=${km}`);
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
    const offres = [...seen.values()].sort((a, b) => t(b) - t(a)).slice(0, 1500);
    const body = { offres, erreurs, sources, genere: new Date().toISOString() };
    const headers = offres.length ? { "Cache-Control": "public, max-age=600", "x-cache": "MISS" } : { "Cache-Control": "no-store" };
    const resp = out(body, env, 200, headers);
    if (cache && offres.length) ctx && ctx.waitUntil && ctx.waitUntil(cache.put(ck, resp.clone()));
    return resp;
  }
};
