import { decodeHTML } from "entities";

/** Male pomoćne funkcije za tekst (preneto iz outsourcing-leads, ContactFinder/Text.php). */

/** HTML entiteti → tekst (`&amp;` → `&`, `&#64;` → `@`, `&uuml;` → `ü`). */
export const unescape = (value: string) => (value.includes("&") ? decodeHTML(value) : value);

/** Python str.strip(chars). */
export function strip(value: string, chars = " \t\n\r\v\f"): string {
  let a = 0;
  let b = value.length;
  while (a < b && chars.includes(value[a]!)) a++;
  while (b > a && chars.includes(value[b - 1]!)) b--;
  return value.slice(a, b);
}

/** Python str.capitalize. */
export const capitalize = (value: string) => value.slice(0, 1).toUpperCase() + value.slice(1).toLowerCase();

/** Poslednjih n znakova (Python s[-n:]). */
export const tail = (value: string, chars: number) => (value.length > chars ? value.slice(value.length - chars) : value);

/** Uklanja <script>, <style>, <noscript> i <svg> blokove bez regex-a koji se dugo vraća. */
export function stripBlocks(html: string, tags = ["script", "style", "noscript", "svg"]): string {
  const open = new RegExp(`<(${tags.join("|")})\\b[^>]*>`, "gi");
  let out = "";
  let cursor = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    if (m.index < cursor) continue;
    const close = new RegExp(`</${m[1]!.toLowerCase()}\\s*>`, "gi");
    close.lastIndex = m.index + m[0].length;
    const c = close.exec(html);
    if (!c) continue;
    out += `${html.slice(cursor, m.index)} `;
    cursor = c.index + c[0].length;
    open.lastIndex = cursor;
  }
  return out + html.slice(cursor);
}

type TupleValue = boolean | number | string;

/** Poređenje kao Python torke (redom po elementima). */
export function compareTuples(a: TupleValue[], b: TupleValue[]): number {
  for (let i = 0; i < a.length; i++) {
    const l = a[i]!;
    const r = b[i];
    if (r === undefined) return 1;
    const res = typeof l === "string" && typeof r === "string" ? (l < r ? -1 : l > r ? 1 : 0) : Number(l) - Number(r);
    if (res !== 0) return res < 0 ? -1 : 1;
  }
  return a.length < b.length ? -1 : 0;
}

/** Stabilno sortiranje po ključu (kao Python sorted(key=...)). */
export function sortBy<T>(items: T[], key: (item: T) => TupleValue | TupleValue[]): T[] {
  return items
    .map((item, i) => ({ k: ([] as TupleValue[]).concat(key(item)), i, item }))
    .sort((x, y) => compareTuples(x.k, y.k) || x.i - y.i)
    .map((x) => x.item);
}

/** Telo odgovora → UTF-8 tekst, po charset-u iz zaglavlja ili <meta>. */
export function decodeBody(bytes: Uint8Array, contentType = ""): string {
  if (!bytes.length) return "";
  let charset = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1];
  if (!charset) {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
    charset = /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(head)?.[1];
  }
  const label = (charset ?? "utf-8").toLowerCase();
  try {
    return new TextDecoder(label === "iso-8859-1" || label === "latin1" ? "windows-1252" : label).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** Slova bez dijakritika (`Zühlke` → `Zuhlke`), kao Laravel Str::ascii za latinicu. */
export function ascii(value: string): string {
  return value
    .replace(/ß/g, "ss")
    .replace(/[đĐ]/g, (c) => (c === "đ" ? "d" : "D"))
    .replace(/[łŁ]/g, (c) => (c === "ł" ? "l" : "L"))
    .replace(/[øØ]/g, (c) => (c === "ø" ? "o" : "O"))
    .replace(/[æÆ]/g, (c) => (c === "æ" ? "ae" : "AE"))
    .normalize("NFKD")
    .replace(/\p{Mn}/gu, "");
}
