import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import zlib from "node:zlib";
import type { Readable } from "node:stream";
import type { Deadline } from "./deadline.js";
import { decodeBody } from "./text.js";

/**
 * Odlazni HTTP za hostove koje bira korisnik (preneto iz outsourcing-leads, FinderHttp.php). Svaki URL i svaki korak
 * preusmerenja se proverava: samo http(s) na podrazumevanom portu, bez korisničkog imena, javno ime hosta. DNS odgovor se
 * proverava u trenutku povezivanja (lookup), pa drugi upit ne može da prebaci zahtev na privatnu adresu. Preusmerenja se
 * prate ručno (najviše 5), veličina tela je ograničena, timeout ne prelazi rok pretrage, a između zahteva ka istom hostu
 * je kratka pauza. Proxy se ne koristi.
 */
export const USER_AGENT = "Mozilla/5.0 (compatible; ScoutlineContactFinder/1.0; internal research tool)";
export const ROBOTS_TOKEN = "scoutlinecontactfinder";
export const DEFAULT_MAX_BYTES = 3_000_000;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

export interface FetchResult {
  url: string;
  status: number;
  contentType: string;
  body: string;
  /** Sirovi bajtovi, samo uz opciju `raw` (npr. WARC iz Common Crawl-a). */
  bytes?: Uint8Array;
  error: string | null;
}
export interface FetchOptions {
  timeout?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
  raw?: boolean;
  /** Pauza između zahteva ka istom hostu (podrazumevano da). */
  delay?: boolean;
}
export interface Http {
  get(url: string, options?: FetchOptions): Promise<FetchResult>;
  many(urls: string[], options?: FetchOptions): Promise<FetchResult[]>;
  withDeadline(deadline: Deadline | null): void;
}

export const failure = (url: string, error: string): FetchResult => ({ url, status: 0, contentType: "", body: "", error });
export const ok = (r: FetchResult) => r.error === null && r.status === 200;
export const failed = (r: FetchResult) => r.error !== null;
export const isHtml = (r: FetchResult, fallback = "") => (r.contentType || fallback).toLowerCase().includes("html");
export function json(r: FetchResult): unknown {
  try {
    return JSON.parse(r.body);
  } catch {
    return null;
  }
}

const V4_BLOCKED: Array<[number, number]> = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24],
  [0xc0000200, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24], [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
];

/** Samo javne adrese: bez privatnih, lokalnih, rezervisanih, multicast i dokumentacionih opsega. */
export function publicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const n = ip.split(".").reduce((a, o) => a * 256 + Number(o), 0);
    return !V4_BLOCKED.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
  }
  if (v === 6) {
    const a = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
    if (mapped) return publicAddress(mapped[1]!);
    const first = parseInt(a.split(":")[0] || "0", 16);
    // Javne unicast adrese su 2000::/3; dokumentacioni opseg 2001:db8::/32 nije javan.
    return first >= 0x2000 && first <= 0x3fff && !a.startsWith("2001:db8:") && !a.startsWith("2001:0db8:");
  }
  return false;
}

/** Ime sa tačkom, izvan lokalnih sufiksa; poslednji deo nije broj (10.0.0.01 bi se čitalo kao adresa). */
export function publicHostName(host: string): boolean {
  if (!host.includes(".") || host.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(host) || /\.[0-9]+$/.test(host)) return false;
  return ![".local", ".localhost", ".internal", ".lan", ".home.arpa", ".intranet", ".corp"].some((s) => host.endsWith(s));
}

/** Provera URL-a pre zahteva: URL ili kod greške. */
export function checkUrl(raw: string): URL | string {
  if (/[\x00-\x20\x7f\\]/.test(raw)) return "unsafe_url";
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "unsafe_url";
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || u.port) return "unsafe_url";
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host)) return publicAddress(host) ? u : "unsafe_address";
  return publicHostName(host) ? u : "unsafe_url";
}

class UnsafeAddress extends Error {
  code = "UNSAFE_ADDRESS";
}

/** DNS upit pri povezivanju: odbija ime čija je bilo koja adresa privatna. */
export const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address))) return callback(new UnsafeAddress("unsafe_address"), "", 4);
    if (options.all) (callback as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

type Raw = { status: number; headers: http.IncomingHttpHeaders; bytes: Uint8Array } | string;

export class NodeHttp implements Http {
  private deadline: Deadline | null = null;
  private last = new Map<string, number>();

  constructor(private readonly opts: { delayMs?: number; acceptLanguage?: string; lookup?: LookupFunction } = {}) {}

  withDeadline(deadline: Deadline | null) {
    this.deadline = deadline;
  }

  get(url: string, options: FetchOptions = {}) {
    return this.fetchOne(url, options);
  }

  many(urls: string[], options: FetchOptions = {}) {
    return Promise.all(urls.map((u) => this.fetchOne(u, options)));
  }

  private async polite(host: string) {
    const delay = this.opts.delayMs ?? 200;
    if (delay <= 0) return;
    let wait = (this.last.get(host) ?? 0) + delay - Date.now();
    if (this.deadline) wait = Math.min(wait, Math.max(0, this.deadline.remaining() * 1000));
    this.last.set(host, Date.now() + Math.max(0, wait));
    await sleep(wait);
  }

  private async fetchOne(url: string, options: FetchOptions): Promise<FetchResult> {
    let current = url;
    for (let hop = 0; ; hop++) {
      const target = checkUrl(current);
      if (typeof target === "string") return failure(current, target);
      let timeout = options.timeout ?? 12;
      if (this.deadline) timeout = this.deadline.cap(timeout);
      if (timeout < 0.5) return failure(current, "deadline");
      if (options.delay ?? true) await this.polite(target.hostname);
      const max = options.maxBytes ?? DEFAULT_MAX_BYTES;
      const res = await this.request(target, options, timeout, max);
      if (typeof res === "string") return failure(current, res);
      const location = res.headers.location;
      if (REDIRECTS.has(res.status) && location) {
        if (hop >= MAX_REDIRECTS) return failure(current, "too_many_redirects");
        let next: string;
        try {
          next = new URL(location, current).toString().split("#")[0]!;
        } catch {
          return failure(current, "too_many_redirects");
        }
        current = next;
        continue;
      }
      const contentType = String(res.headers["content-type"] ?? "");
      return {
        url: current,
        status: res.status,
        contentType,
        body: options.raw ? "" : decodeBody(res.bytes, contentType),
        ...(options.raw ? { bytes: res.bytes } : {}),
        error: null,
      };
    }
  }

  private request(u: URL, options: FetchOptions, timeoutSec: number, maxBytes: number): Promise<Raw> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v: Raw) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(v);
        }
      };
      const lib = u.protocol === "https:" ? https : http;
      const req = lib.request(
        u,
        {
          method: "GET",
          agent: false,
          lookup: this.opts.lookup ?? safeLookup,
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "text/html,*/*;q=0.8",
            "Accept-Language": this.opts.acceptLanguage ?? "en",
            "Accept-Encoding": options.raw ? "identity" : "gzip, deflate, br",
            ...options.headers,
          },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (REDIRECTS.has(status)) {
            res.resume();
            return finish({ status, headers: res.headers, bytes: new Uint8Array() });
          }
          if (Number(res.headers["content-length"] ?? 0) > maxBytes && !res.headers["content-encoding"]) {
            req.destroy();
            return finish("too_large");
          }
          const enc = options.raw ? "" : String(res.headers["content-encoding"] ?? "").toLowerCase();
          let stream: Readable = res;
          if (enc === "gzip" || enc === "x-gzip") stream = res.pipe(zlib.createGunzip());
          else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
          else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());
          const chunks: Buffer[] = [];
          let size = 0;
          stream.on("data", (c: Buffer) => {
            size += c.length;
            if (size > maxBytes) {
              req.destroy();
              finish("too_large");
            } else chunks.push(c);
          });
          stream.on("end", () => finish({ status, headers: res.headers, bytes: Buffer.concat(chunks) }));
          stream.on("error", () => finish("connection"));
        },
      );
      const timer = setTimeout(() => {
        req.destroy();
        finish("timeout");
      }, timeoutSec * 1000);
      req.on("error", (e: NodeJS.ErrnoException) => {
        finish(e.code === "UNSAFE_ADDRESS" ? "unsafe_address" : e.code === "ENOTFOUND" || e.code === "EAI_AGAIN" ? "dns" : "connection");
      });
      req.end();
    });
  }
}
