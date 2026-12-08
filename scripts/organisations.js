// Detects, for each article 10 avis, the organisation to which the request for
// communication was addressed (e.g. "Institut national pour le patrimoine architectural"),
// adds it to data/avis.json (field "organisation"), and writes statistics
// (number of avis per organisation, most frequent first) to data/organisations.csv.
//
// Detection is rule-based, on the introduction of the Markdown text of the avis
// (data/markdown/, produced by convert.js):
//   1. find a trigger phrase ("demande de communication ... à/au ...", "de la part de ...",
//      "décision du Ministre ...", ...) and extract the organisation name that follows;
//   2. normalise the name (acronyms, communes, spelling variants) with ALIASES;
//   3. manual overrides (scripts/organisations-overrides.json) take precedence, for the
//      few avis whose wording cannot be parsed.
// Run after convert: npm run organisations

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { basename, join } from 'path';

const AVIS_JSON = './data/avis.json';
const MD_DIR = './data/markdown';
const CSV_FILE = './data/organisations.csv';
const OVERRIDES_FILE = new URL('./organisations-overrides.json', import.meta.url);

// Same normalization as download.js / convert.js: PDF file name → local file name
function toODPNames(name) {
  name = basename(name);
  name = name.normalize('NFD').replace(/[̀-ͯ]/g, '');
  name = name.toLowerCase();
  name = name.replaceAll('\'', '').trim();
  const words = name.split(/[^[A-Za-z0-9.]+/);
  name = words.join('-');
  return name.replace(/^-+/, '');
}

// Body of the avis, whitespace and apostrophes normalised
function readBody(file) {
  const path = join(MD_DIR, `${toODPNames(file).replace(/\.pdf$/, '')}.md`);
  if (!existsSync(path)) return null;
  const text = readFileSync(path, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
  return text.replace(/['`]/g, '’').replace(/\s+/g, ' ').trim();
}

// Introduction of the avis: the organisation is named there
function intro(body) {
  const end = body.search(/La CAD a (?:examiné|pris connaissance)|Analyse de la CAD|Position d/);
  return body.slice(0, end > 300 ? end : 2500);
}

// --- Extraction -------------------------------------------------------------

// Words that start an organisation name
const HEADS = [
  'administration communale', 'Administration', 'Ministère', 'Ministre', 'Ville', 'Commune',
  'Centre', 'Commission', 'Chambre', 'Fonds', 'Institut', 'Inspection', 'Agence', 'Université',
  'Laboratoire', 'Police', 'Service', 'Direction', 'Autorité', 'Luxembourg Institute', 'Secrétariat',
  'Comité', 'Piscine', 'LUGA', 'Luxair', 'Société', 'Caisse', 'Office', 'Conseil', 'Parquet',
  'Syndicat', 'Établissement', 'Etablissement', 'Haut-Commissariat', 'Collège', 'Cour',
  'Tribunal', 'Entreprise', 'Croix-Rouge', 'Lycée', 'Ecole', 'École', 'Musée', 'Bibliothèque',
  'Archives', 'Mutualité', 'Post', 'POST', 'CFL', 'Banque', 'Luxinnovation', 'Lëtzebuerg',
  'Sudcal', 'Commissariat', 'Département', 'Maison', 'administration',
];
// Known acronyms, so that "à l’ACD portant sur" can be read
const ACRONYMS = [
  'ACD', 'ADEM', 'AED', 'AEV', 'ALVA', 'ANA', 'CHL', 'CNPD', 'CSSF', 'CTIE', 'FNS', 'INPA', 'ITM',
  'LIH', 'LIST', 'LNS', 'STATEC', 'VDL', 'CHD', 'MAEE', 'MECDD', 'PIDAL', 'CNS', 'SNCH', 'CGDIS',
  'SYVICOL', 'LUXAIRPORT', 'MinEco',
];

const HEAD_RE = `(?:${HEADS.map(h => h.replace(/[-]/g, '\\-')).join('|')}|(?:${ACRONYMS.join('|')})\\b)`;
const ARTICLE = String.raw`(?:auprès (?:de la|du|de l’|des|de) ?|adressée?s? (?:à la|au|à l’|aux|à) ?|de la part (?:de la|du|de l’|de) ?|(?:à la|au|aux|à l’|à)\s?|)`;
// Triggers after which the organisation is named
const TRIGGERS = [
  // "demande de communication datée du 3 juillet 2026 à l’Institut national ..."
  String.raw`demandes? (?:de communication|de publication|d’accès)(?: de (?:Monsieur|Madame|M\.?)\s?\[?(?:\.\.\.|…)?\]?)?(?:,? (?:datées?|du|des|réitérée|introduite|réceptionnée|reçue)[^«»()]{0,90}?)?,?\s`,
  // 2019 format: "s’est vu opposer par courrier du ... de la part de l’administration communale"
  String.raw`(?:s’est|se sont|s’était) vus? opposer[^«»()]{0,120}?(?:de la |du |de l’|de )`,
  String.raw`(?:décision|refus|courrier|courriel)(?: de refus)? (?:du|de la|de l’)\s?(?=Ministre|Ministère|administration|Administration|Commission|Direction)`,
];

// Where the organisation name ends
// "\\b" is ASCII-only in JS ("a" in "aérienne" would end a word): use an explicit word end
const W = '(?![\\wÀ-ÿ’])';
const STOP_RE = new RegExp([
  String.raw`\s?\(`, String.raw`\s?«`, String.raw`,? qui`+W, String.raw`,? portant`+W, String.raw`,? concernant`+W,
  String.raw`,? et qui`+W, String.raw`,? a fait`+W, String.raw`,? dont`+W, String.raw`,? datée?s?`+W, String.raw`,? un refus`+W,
  String.raw`,? et réceptionnée`+W, String.raw`,? réitérée`+W, String.raw`,? reçue?`+W, String.raw`,? et plus précisément`+W,
  String.raw`,? refus`, String.raw`,? en date`+W, String.raw`,? alors`+W, String.raw`,? le \d`, String.raw`,? du \d`,
  String.raw`,? par`+W, String.raw`,? en vue`+W, String.raw`,? afin`+W, String.raw`,? relative?s?`+W, String.raw`,? sur`+W,
  String.raw`,? était`+W, String.raw`,? est restée`+W, String.raw`,? n’a`+W, String.raw`,? a`+W, String.raw`,? lui`+W,
  String.raw`,? ainsi`+W, String.raw`,? dans`+W, String.raw`,? en`+W, String.raw`\.(?:\s|$)`, ';', ':',
].join('|'));

function cut(name) {
  const m = name.match(STOP_RE);
  if (m) name = name.slice(0, m.index);
  return name.replace(/[\s,.]+$/, '').trim();
}

function extract(text) {
  for (const trigger of TRIGGERS) {
    const re = new RegExp(`${trigger}${ARTICLE}(${HEAD_RE}[^]{0,200})`, 'g');
    let m;
    while ((m = re.exec(text))) {
      const name = cut(m[1]);
      if (name && !/^Commission d’accès/i.test(name)) return name;
    }
  }
  return null;
}

// --- Normalisation ----------------------------------------------------------

// Acronyms and short names → full name. Keys are matched on the whole extracted name.
const ALIASES = {
  ACD: 'Administration des contributions directes',
  ADEM: 'Agence pour le développement de l’emploi',
  AEV: 'Administration de l’environnement',
  ALVA: 'Administration luxembourgeoise vétérinaire et alimentaire',
  ANA: 'Administration de la navigation aérienne',
  CHD: 'Chambre des Députés',
  CHL: 'Centre hospitalier de Luxembourg',
  CNPD: 'Commission nationale pour la protection des données',
  CSSF: 'Commission de surveillance du secteur financier',
  CTIE: 'Centre des technologies de l’information de l’État',
  FNS: 'Fonds national de solidarité',
  INPA: 'Institut national pour le patrimoine architectural',
  ITM: 'Inspection du travail et des mines',
  LIH: 'Luxembourg Institute of Health',
  LIST: 'Luxembourg Institute of Science and Technology',
  LNS: 'Laboratoire national de santé',
  LUXAIRPORT: 'Société de l’aéroport de Luxembourg (LUXAIRPORT)',
  'Société de l’aéroport de Luxembourg': 'Société de l’aéroport de Luxembourg (LUXAIRPORT)',
  VDL: 'Administration communale de la Ville de Luxembourg',
  'Ville de Luxembourg': 'Administration communale de la Ville de Luxembourg',
  'Centre hospitalier du Luxembourg': 'Centre hospitalier de Luxembourg',
  'Ministre des Finances': 'Ministère des Finances',
  'Ministre de la Santé': 'Ministère de la Santé',
  'Ministère de l’Economie': 'Ministère de l’Économie',
  'Administration de la Navigation aérienne': 'Administration de la navigation aérienne',
  ALIA: 'Autorité luxembourgeoise indépendante de l’audiovisuel',
  'Laboratoire National de Santé': 'Laboratoire national de santé',
  'Inspection Générale de la Police': 'Inspection générale de la Police',
  // Official name (the avis write "Université de Luxembourg")
  'Université de Luxembourg': 'Université du Luxembourg',
};

// Capitalisation variants: compared case-insensitively, the first spelling met wins
// unless a canonical spelling is listed here.
const CANONICAL = [
  'Commission de surveillance du secteur financier',
  'Chambre des Députés',
  'Fonds national de solidarité',
  'Centre hospitalier de Luxembourg',
];

// Ministries change names with each government. They are counted under their current name;
// the name written in the avis is kept in the field "organisationAsWritten".
// current name → former names (the 2023 names come from the government formed in November 2023).
const MINISTRY_RENAMES = {
  'Ministère des Affaires étrangères et européennes, de la Défense, de la Coopération et du Commerce extérieur': [
    'Ministère des Affaires étrangères et européennes',
  ],
  // Successor of the Ministère de l’Intérieur and of the Ministère de la Sécurité intérieure (2023)
  'Ministère des Affaires intérieures': [
    'Ministère de l’Intérieur',
    'Ministère de la Sécurité intérieure',
  ],
  'Ministère de l’Agriculture, de l’Alimentation et de la Viticulture': [
    'Ministère de l’Agriculture, de la Viticulture et du Développement rural',
    'Ministère de l’Agriculture, de la Viticulture et de la Protection des consommateurs',
  ],
  'Ministère de l’Environnement, du Climat et de la Biodiversité': [
    'Ministère de l’Environnement, du Climat et du Développement durable',
  ],
  'Ministère de la Famille, des Solidarités, du Vivre ensemble et de l’Accueil': [
    'Ministère de la Famille, de l’Intégration et à la Grande Région',
  ],
  'Ministère de l’Égalité des genres et de la Diversité': [
    'Ministère de l’Égalité entre les femmes et les hommes',
  ],
  'Ministère du Logement et de l’Aménagement du territoire': [
    'Ministère du Logement',
  ],
  'Ministère de la Recherche et de l’Enseignement supérieur': [
    'Ministère de l’Enseignement supérieur et de la Recherche',
  ],
  'Ministère de la Santé et de la Sécurité sociale': [
    'Ministère de la Santé',
  ],
  'Ministère du Travail': [
    'Ministère du Travail, de l’Emploi et de l’Économie sociale et solidaire',
  ],
};
// Ministries whose name did not change: a ministry that is neither here nor in MINISTRY_RENAMES
// is reported, so that a new name or a new variant is noticed.
const STABLE_MINISTRIES = [
  'Ministère d’État', 'Ministère des Finances', 'Ministère de la Justice', 'Ministère des Sports',
  'Ministère de l’Économie', 'Ministère de la Fonction publique', 'Ministère de la Culture',
  'Ministère de la Mobilité et des Travaux publics', 'Ministère de la Digitalisation',
  'Ministère de l’Éducation nationale, de l’Enfance et de la Jeunesse',
];

// Key used to compare names: case, accents, apostrophes and punctuation are ignored
function foldKey(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

const RENAMED = new Map();
for (const [current, former] of Object.entries(MINISTRY_RENAMES)) {
  for (const name of [current, ...former]) RENAMED.set(foldKey(name), current);
}
const KNOWN_MINISTRIES = new Set([...RENAMED.keys(), ...STABLE_MINISTRIES.map(foldKey)]);

// Name as written → name under which the avis is counted
function currentName(name) {
  return RENAMED.get(foldKey(name)) || name;
}

function titleCommune(name) {
  // "WEISWAMPACH" → "Weiswampach"
  return name.replace(/\b([A-ZÄÉËÖÜ])([A-ZÄÉËÖÜ]+)\b/g, (_, a, b) => a + b.toLowerCase());
}

function normalise(name) {
  if (!name) return null;
  name = name.replace(/^(?:le |la |les |l’)/i, '').replace(/\s+/g, ' ').trim();
  if (ALIASES[name]) return ALIASES[name];
  if (/^Luxair\b/.test(name)) return 'Luxair, Société Luxembourgeoise de Navigation Aérienne S.A.';
  if (/^LUGA 2023\b/.test(name)) return 'LUGA 2023 a.s.b.l.';
  // A service of a ministry ("Service de la formation des adultes du Ministère de ...") → the ministry
  let s = name.match(/^(?:Service|Direction|Département)\b.*? du (Ministère .+)$/);
  if (s) return normalise(s[1]);
  // Communes: "administration communale de X", "AC de X", "Commune de X"
  let m = name.match(/^(?:administration communale|AC|commune) (?:de la |de |d’)(.+)$/i);
  if (m) {
    const commune = titleCommune(m[1]).replace(/^ville /, 'Ville ').replace(/^Ville (?:de |d’)(?!Luxembourg)/, '');
    if (ALIASES[commune]) return ALIASES[commune];
    return `Administration communale ${/^[AEIOUYÉÈ]/i.test(commune) ? 'd’' : 'de '}${commune}`;
  }
  name = name.charAt(0).toUpperCase() + name.slice(1);
  const canonical = CANONICAL.find(c => c.toLowerCase() === name.toLowerCase());
  return ALIASES[name] || canonical || name;
}

// --- Main -------------------------------------------------------------------

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function main() {
  if (!existsSync(AVIS_JSON)) {
    console.error('data/avis.json not found. Run first: npm run fetch');
    process.exit(1);
  }
  const avis = JSON.parse(readFileSync(AVIS_JSON, 'utf8'));
  const overrides = existsSync(OVERRIDES_FILE) ? JSON.parse(readFileSync(OVERRIDES_FILE, 'utf8')) : {};
  const verbose = process.argv.includes('--verbose');

  const firstSpelling = new Map(); // folded name → spelling, to merge spelling variants
  const unknownMinistries = new Set();
  const missing = [];
  for (const item of avis) {
    if (item.type !== 'art10') continue;
    let organisation = null, source = null;
    if (overrides[item.reference]) {
      organisation = overrides[item.reference];
      source = 'override';
    } else {
      const body = readBody(item.file);
      if (body === null) {
        console.warn(`  Warning: no Markdown for ${item.reference} (${item.file}), run npm run convert`);
      } else {
        organisation = normalise(extract(intro(body)));
        source = 'text';
      }
    }
    let asWritten = null;
    if (organisation) {
      // Spelling variants (case, accents: "Etat" / "État") → the first spelling met
      const key = foldKey(organisation);
      if (!firstSpelling.has(key)) firstSpelling.set(key, organisation);
      asWritten = firstSpelling.get(key);
      organisation = currentName(asWritten);
      if (/^Ministère\b/.test(asWritten) && !KNOWN_MINISTRIES.has(key)) unknownMinistries.add(asWritten);
    } else {
      missing.push(item.reference);
    }
    item.organisation = organisation;
    if (asWritten && asWritten !== organisation) item.organisationAsWritten = asWritten;
    else delete item.organisationAsWritten;
    if (verbose) console.log(`${item.reference.padEnd(10)} ${source === 'override' ? '*' : ' '} ${organisation}${item.organisationAsWritten ? `  (written: ${asWritten})` : ''}`);
  }
  writeFileSync(AVIS_JSON, JSON.stringify(avis, null, 2), 'utf8');

  // Statistics: number of avis per organisation, most frequent first,
  // with the former names that were merged into it
  const counts = new Map();
  const variants = new Map();
  for (const item of avis) {
    if (item.type !== 'art10' || !item.organisation) continue;
    counts.set(item.organisation, (counts.get(item.organisation) || 0) + 1);
    if (!variants.has(item.organisation)) variants.set(item.organisation, new Set());
    if (item.organisationAsWritten) variants.get(item.organisation).add(item.organisationAsWritten);
  }
  const rows = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
  const csv = ['organisation,count,former_names',
    ...rows.map(([o, c]) => `${csvCell(o)},${c},${csvCell([...variants.get(o)].sort().join(' | '))}`)].join('\n') + '\n';
  writeFileSync(CSV_FILE, csv, 'utf8');

  const total = avis.filter(a => a.type === 'art10').length;
  console.log(`${total - missing.length}/${total} article 10 avis with an organisation (data/avis.json)`);
  console.log(`${rows.length} organisations → ${CSV_FILE}`);
  if (unknownMinistries.size) console.warn(`Ministries not listed in MINISTRY_RENAMES / STABLE_MINISTRIES (new name or variant?): ${[...unknownMinistries].join(' ; ')}`);
  if (missing.length) console.warn(`No organisation found for: ${missing.join(', ')} (add them to scripts/organisations-overrides.json)`);
}

main();
