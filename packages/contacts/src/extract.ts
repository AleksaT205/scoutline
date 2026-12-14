import { stripBlocks, tail, unescape } from "./text.js";

/**
 * Email adrese (i imena pored njih) iz HTML-a — preneto iz outsourcing-leads (EmailExtractor.php).
 * Prepoznaje mailto, Cloudflare zaštitu, „ime [at] firma [dot] com“, ćirilična slova koja liče na latinična
 * i ćirilicu u imenima. Ništa se ne izmišlja: vraćaju se samo adrese koje stoje u tekstu.
 */
export const EMAIL = "[a-zA-Z0-9][a-zA-Z0-9._%+\\-]{0,63}@[a-zA-Z0-9][a-zA-Z0-9.\\-]{0,252}\\.[a-zA-Z]{2,24}";
const EMAIL_FULL = new RegExp(`^${EMAIL}$`);
const MAILTO = /mailto:([^"'<>\s?]+)/giu;
const CFEMAIL = /(?:data-cfemail=["']|\/cdn-cgi\/l\/email-protection#)([0-9a-fA-F]{6,})/g;
const AT_OBF = /\s*[[({<]\s*(?:at|et|@)\s*[\])}>]\s*/giu;
const DOT_OBF = /\s*[[({<]\s*(?:dot|tacka|tačka|\.)\s*[\])}>]\s*/giu;

const BAD_TLDS = new Set("png jpg jpeg gif svg webp avif ico bmp css js mjs json map woff woff2 ttf eot mp4 webm pdf php html htm".split(" "));
const BAD_DOMAINS = new Set(
  `example.com example.org example.net domain.com email.com yourdomain.com mysite.com company.com sentry.io wixpress.com
sentry-next.wixpress.com schema.org w3.org godaddy.com test.com site.com example.de example.ch example.at beispiel.de beispiel.ch beispiel.at
musterfirma.de mustermann.de domain.de ihre-domain.de ihredomain.de deine-domain.de yourcompany.com yourdomain.de sentry.wixpress.com mysite.de`.split(/\s+/),
);
const PLACEHOLDER_LOCALS = new Set(
  `ime name your you user username email mail ime.prezime john.doe first.last firstname.lastname firstname lastname vorname.nachname vorname
nachname max.mustermann mustermann erika.mustermann ihre.email ihre-email ihrname ihr.name deine.email your.name yourname name.surname jane.doe
test beispiel muster prezime ihre ihre.adresse ihre-adresse ihreadresse deine your.email youremail example sample name.nachname mail.address`.split(/\s+/),
);
const TEMPLATE_WORDS = new Set(["notset", "undefined", "null", "placeholder", "dummy", "lorem", "ipsum"]);

const UP = "A-ZČĆŽŠĐÄÖÜÉÈÊÀÂÁÍÓÚÔÛÎÇŁŃØÅ";
const LO = "a-zčćžšđäöüßéèêàâáíóúôûîçłńøåñë";
/** Ime Prezime (latinica sa srpskim i nemačkim slovima); ćirilica se prvo preslovi. */
const NAME_SRC = `(?<![${UP}${LO}])([${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?)\\s+([${UP}][${LO}]{1,25}(?:-[${UP}][${LO}]{1,25})?)(?![${LO}])`;

const CYR_TO_LAT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", ђ: "đ", е: "e", ж: "ž", з: "z", и: "i", ј: "j", к: "k", л: "l", љ: "lj", м: "m", н: "n", њ: "nj",
  о: "o", п: "p", р: "r", с: "s", т: "t", ћ: "ć", у: "u", ф: "f", х: "h", ц: "c", ч: "č", џ: "dž", ш: "š",
};
/** Ćirilična slova koja liče na latinična („оffice@“ sa ćiriličnim о) — ispravljaju se samo unutar adresa. */
const HOMOGLYPHS: Record<string, string> = {
  а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", к: "k", м: "m", т: "t", і: "i", ј: "j", ѕ: "s", һ: "h", ԁ: "d", ԛ: "q", ԝ: "w",
  А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X",
};

/** Srpska ćirilica → latinica (zadržava veliko prvo slovo). */
export function cyrToLat(text: string): string {
  if (!/[Ѐ-ӿ]/.test(text)) return text;
  let out = "";
  for (const ch of text) {
    const low = ch.toLowerCase();
    const lat = CYR_TO_LAT[low];
    if (lat === undefined) out += ch;
    else out += ch !== low ? lat.charAt(0).toUpperCase() + lat.slice(1) : lat;
  }
  return out;
}

export function fixHomoglyphs(text: string): string {
  if (!/[Ѐ-ԯ]/.test(text)) return text;
  return text.replace(/[\p{L}\p{N}_.%+-]+@[\p{L}\p{N}_.-]+\.[\p{L}\p{N}_]{2,24}/gu, (m) => {
    const fixed = [...m].map((c) => HOMOGLYPHS[c] ?? c).join("");
    return !/[^\x00-\x7F]/.test(fixed) && /[a-zA-Z]/.test(m) ? fixed : m;
  });
}

/** Cloudflare „email protection“: XOR sa prvim bajtom. */
export function decodeCfemail(hex: string): string {
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length - 1; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Normalizovana adresa, ili "" kad ne liči na pravu. */
export function clean(raw: string): string {
  let e = safeDecode(raw).trim().replace(/^[.,;:'"()[\]<>]+|[.,;:'"()[\]<>]+$/g, "").toLowerCase();
  if (e.split("@").length !== 2 || !EMAIL_FULL.test(e)) return "";
  let [local, domain] = e.split("@") as [string, string];
  const esc = /^(?:u00[0-9a-f]{2}|x[0-9a-f]{2})+(.+)$/.exec(local); // ostaci JSON/JS escape-a: "u003einfo@"
  if (esc) {
    local = esc[1]!;
    e = `${local}@${domain}`;
  }
  if (e.includes("..") || local.startsWith(".") || local.endsWith(".")) return "";
  if (BAD_TLDS.has(domain.slice(domain.lastIndexOf(".") + 1))) return "";
  if (BAD_DOMAINS.has(domain) || domain.endsWith(".wixpress.com") || domain.endsWith(".sentry.io")) return "";
  if (/^[0-9a-f]{16,}$/.test(local) || local.length > 48) return "";
  if (/^\d+(x\d+)?$/.test(local)) return "";
  if (PLACEHOLDER_LOCALS.has(local)) return "";
  if (local.split(/[._\-+]+/).some((t) => TEMPLATE_WORDS.has(t))) return "";
  return e;
}

export function htmlToText(html: string): string {
  let body = stripBlocks(html);
  // Adrese zaštićene Cloudflare-om vraćamo u tekst da bi se uparile sa imenima pored njih.
  body = body.replace(/<a[^>]+data-cfemail=["']([0-9a-fA-F]+)["'][^>]*>[\s\S]*?<\/a>/gi, (_m, hex: string) => ` ${decodeCfemail(hex)} `);
  body = unescape(body.replace(/<[^>]+>/g, " "));
  return body.replace(/\s+/gu, " ");
}

/** [first, last] kandidati za ime, po redu blizine adresi. */
export type Found = Map<string, Array<[string, string]>>;

export function extract(html: string): Found {
  const found: Found = new Map();
  const add = (raw: string) => {
    const e = clean(raw);
    if (e && !found.has(e)) found.set(e, []);
  };

  const unescaped = fixHomoglyphs(unescape(html));
  for (const m of html.matchAll(CFEMAIL)) add(decodeCfemail(m[1]!));
  for (const m of unescaped.matchAll(MAILTO)) for (const part of safeDecode(m[1]!).split(",")) add(part);
  for (const m of unescaped.matchAll(new RegExp(EMAIL, "gu"))) add(m[0]);

  const text = fixHomoglyphs(htmlToText(html));
  const deobf = text.replace(AT_OBF, "@").replace(DOT_OBF, ".");
  for (const m of deobf.matchAll(new RegExp(EMAIL, "gu"))) add(m[0]);

  // Imena pored adrese (za prepoznavanje obrasca i prikaz).
  const latin = cyrToLat(deobf);
  for (const m of latin.matchAll(new RegExp(EMAIL, "gu"))) {
    const e = clean(m[0]);
    const names = e ? found.get(e) : undefined;
    if (!names) continue;
    const before = tail(latin.slice(0, m.index), 220);
    const after = latin.slice(m.index! + m[0].length).slice(0, 120);
    const candidates: Array<[string, string]> = [];
    for (const n of [...before.matchAll(new RegExp(NAME_SRC, "gu"))].reverse()) candidates.push([n[1]!, n[2]!]);
    for (const n of after.matchAll(new RegExp(NAME_SRC, "gu"))) candidates.push([n[1]!, n[2]!]);
    for (const c of candidates.slice(0, 8)) if (!names.some(([f, l]) => f === c[0] && l === c[1])) names.push(c);
  }
  return found;
}
