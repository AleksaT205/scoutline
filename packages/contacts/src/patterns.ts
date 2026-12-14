import { cyrToLat } from "./extract.js";
import { isFirstName, isStopToken, surnameLike } from "./names.js";
import { capitalize, strip } from "./text.js";

/** Obrasci adresa: prepoznavanje (ime + adresa → obrazac) — preneto iz outsourcing-leads (Patterns.php). */
export const PATTERNS = [
  "{first}.{last}", "{f}{last}", "{first}", "{first}{last}", "{f}.{last}", "{first}_{last}", "{first}-{last}",
  "{last}.{first}", "{last}{f}", "{first}{l}", "{first}.{l}", "{last}", "{last}{first}", "{last}_{first}",
  "{last}.{f}", "{f}{l}",
];
export const SINGLE_TOKEN_PATTERNS = ["{first}", "{last}"];
const CONCAT_PATTERNS = ["{first}{last}", "{last}{first}"];

export const ROLE_WORDS = new Set(
  `saradnja partnership partnerships business bd biz bizdev cooperation collaboration comm communications komunikacije general contacts
hostmaster info office contact kontakt sales prodaja marketing hr jobs job careers career posao karijera press pr media mediji support podrska
help helpdesk admin administrator billing finance finansije racunovodstvo accounting legal pravna privacy gdpr dpo noreply no-reply donotreply
webmaster hello hi team recepcija reception nabavka procurement export import izvoz uvoz logistika logistics servis service reklamacije
investor investors ir partners partner booking rezervacije mail email post posta abuse postmaster security newsletter news orders order
porudzbine shop webshop prodavnica customer customerservice korisnicki korisnici enquiries inquiries inquiry upit upiti ponude ponuda direktor
director uprava management sekretarijat sekretar kancelarija pisarnica tender tenderi komercijala racuni fakture invoices invoice it tech dev
feedback compliance zalbe prigovori events edu akademija academy obuka data zastita podataka licnost kadrovi kadrovska ljudski resursi ured
studio kooperation zusammenarbeit anfrage anfragen zentrale empfang sekretariat geschaeftsfuehrung geschaeftsleitung vertrieb verkauf einkauf
angebot angebote presse kommunikation kundenservice kundendienst personal karriere bewerbung bewerbungen datenschutz dsgvo rechnung rechnungen
buchhaltung hallo gf privatnost faktura`.split(/\s+/),
);

const TRANSLIT: Record<string, string[]> = {
  č: ["c"], ć: ["c"], š: ["s"], ž: ["z"], đ: ["dj", "d"], ü: ["u", "ue"], ö: ["o", "oe"], ä: ["a", "ae"], ß: ["ss"], ø: ["o"], å: ["a"],
  æ: ["ae"], ł: ["l"], ñ: ["n"],
};
const SHAPES: Array<[RegExp, string]> = [
  [/^[a-z]{2,}\.[a-z]{2,}$/, "{first}.{last}"],
  [/^[a-z]\.[a-z]{2,}$/, "{f}.{last}"],
  [/^[a-z]{2,}_[a-z]{2,}$/, "{first}_{last}"],
  [/^[a-z]{2,}-[a-z]{2,}$/, "{first}-{last}"],
];

const variantCache = new Map<string, string[]>();

/** 'Đorđević' → ['djordjevic', 'dordevic']. Samo slova; varijante su dosledne (svako đ → dj, ili svako đ → d). */
export function asciiVariants(name: string): string[] {
  const hit = variantCache.get(name);
  if (hit) return hit;
  const chars = [...strip(cyrToLat(name).toLowerCase())];
  const count = Math.max(1, ...chars.map((c) => TRANSLIT[c]?.length ?? 1));
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let v = "";
    for (const ch of chars) {
      const opts = TRANSLIT[ch];
      if (opts) {
        v += opts[Math.min(i, opts.length - 1)];
        continue;
      }
      const base = ch.normalize("NFKD").replace(/\p{Mn}/gu, "");
      v += /^[a-z]+$/.test(base) ? base : "";
    }
    if (v && !out.includes(v)) out.push(v);
  }
  if (variantCache.size > 5000) variantCache.clear();
  variantCache.set(name, out);
  return out;
}

export const render = (pattern: string, first: string, last: string) =>
  pattern.replace("{first}", first).replace("{last}", last).replace("{f}", first.slice(0, 1)).replace("{l}", last.slice(0, 1));

/** Sajtovi ponekad pišu „Prezime Ime“; srpska prezimena se uglavnom završavaju na -ić. */
function trueOrder(first: string, last: string): [string, string] {
  const fv = asciiVariants(first);
  const lv = asciiVariants(last);
  return fv[0]?.endsWith("ic") && lv[0] && !lv[0].endsWith("ic") ? [last, first] : [first, last];
}

export const isStop = (token: string) => isStopToken(token) || ROLE_WORDS.has(token);

/** Da li „first last“ liči na osobu, a ne na „North Macedonia“ ili „Human Resources“. */
export function plausiblePerson(first: string, last: string, pattern: string): boolean {
  const fv = asciiVariants(first);
  const lv = asciiVariants(last);
  if (!fv.length || !lv.length) return false;
  if ([...fv, ...lv].some(isStop)) return false;
  const knownFirst = fv.some(isFirstName);
  if (SINGLE_TOKEN_PATTERNS.includes(pattern)) return knownFirst;
  if (CONCAT_PATTERNS.includes(pattern)) return knownFirst || lv.some(surnameLike);
  return true;
}

/** Kad se lokalni deo može izvesti iz imena: [obrazac, ime, prezime]. */
export function matchName(local: string, first: string, last: string): [string, string, string] | null {
  local = local.toLowerCase();
  [first, last] = trueOrder(first, last);
  for (const [a, b] of [[first, last], [last, first]] as const) {
    const fv = asciiVariants(a);
    const lv = asciiVariants(b);
    for (const pattern of PATTERNS)
      for (const f of fv)
        for (const l of lv) if (f.length >= 2 && l.length >= 2 && render(pattern, f, l) === local && plausiblePerson(a, b, pattern)) return [pattern, a, b];
  }
  return null;
}

const tokens = (local: string) => local.toLowerCase().split(/[._\-+0-9]+/).filter(Boolean);

export function roleOf(local: string): string | null {
  local = local.toLowerCase();
  if (ROLE_WORDS.has(local)) return local;
  return tokens(local).find((t) => ROLE_WORDS.has(t)) ?? null;
}

/** Obrazac samo iz oblika adrese (npr. 'ana.anic') kad na sajtu nema imena. */
export function shapeOf(local: string): string | null {
  local = local.toLowerCase();
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.some(isStop)) return null;
  // „rpc.mackat“ nije osoba: treba poznato ime ili tipičan završetak prezimena (-ić, -ov, -son…)
  const lastPart = parts[parts.length - 1] ?? "";
  if (parts.length >= 2 && !(isFirstName(parts[0]!) || surnameLike(lastPart) || isFirstName(lastPart))) return null;
  return SHAPES.find(([rx]) => rx.test(local))?.[1] ?? null;
}

export const nameFromLocal = (local: string) => local.split(/[._-]+/).filter(Boolean).map(capitalize).join(" ");

export interface DetectedPattern {
  pattern: string;
  confidence: number;
  samples: number;
  basis: "names" | "shape";
  alternatives: string[];
}

/** confirmed: obrasci potvrđeni imenima na sajtu; shapes: obrasci samo iz oblika adrese. */
export function detect(confirmed: string[], shapes: string[]): DetectedPattern | null {
  for (const [items, basis, weight] of [[confirmed, "names", 1], [shapes, "shape", 0.7]] as const) {
    if (!items.length) continue;
    const counts = new Map<string, number>();
    for (const i of items) counts.set(i, (counts.get(i) ?? 0) + 1);
    const common = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const [pattern, n] = common[0]!;
    const factor = n === 1 ? 0.6 : n === 2 ? 0.8 : 1;
    return {
      pattern,
      confidence: Math.round(((weight * n) / items.length) * factor * 100) / 100,
      samples: items.length,
      basis,
      alternatives: common.slice(1, 4).map(([p]) => p),
    };
  }
  return null;
}
