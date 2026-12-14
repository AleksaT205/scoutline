import { promises as dns } from "node:dns";

/** DNS upiti za pretragu kontakata (A/AAAA i MX). Testovi daju sopstvenu implementaciju interfejsa. */
export interface Dns {
  addresses(host: string): Promise<string[]>;
  /** MX hostovi po prioritetu; prazno = domen ne prima poštu (ili ne postoji). */
  mx(domain: string): Promise<string[]>;
}

const settle = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

export const nodeDns: Dns = {
  async addresses(host) {
    const [v4, v6] = await Promise.all([settle(dns.resolve4(host), [] as string[]), settle(dns.resolve6(host), [] as string[])]);
    return [...new Set([...v4, ...v6])];
  },
  async mx(domain) {
    const records = await settle(dns.resolveMx(domain), []);
    return records
      .sort((a, b) => a.priority - b.priority || a.exchange.localeCompare(b.exchange))
      .map((r) => r.exchange.toLowerCase().replace(/\.$/, ""))
      .filter((h) => h && h !== ".");
  },
};

const PROVIDERS: Array<[string, string]> = [
  ["google.com", "Google Workspace"], ["googlemail.com", "Google Workspace"], ["outlook.com", "Microsoft 365"], ["office365", "Microsoft 365"],
  ["zoho.", "Zoho Mail"], ["pphosted.com", "Proofpoint"], ["mimecast", "Mimecast"], ["barracuda", "Barracuda"], ["yandex", "Yandex"],
  ["protonmail", "Proton Mail"], ["messagelabs", "Symantec/Broadcom"], ["secureserver.net", "GoDaddy"], ["ovh.net", "OVH"], ["mailgun", "Mailgun"],
  ["amazonaws", "Amazon SES/WorkMail"], ["icloud", "iCloud"], ["fastmail", "Fastmail"], ["hostinger", "Hostinger"], ["titan.email", "Titan"],
  ["iphmx.com", "Cisco IronPort"], ["mailcontrol", "Forcepoint"], ["sophos", "Sophos"], ["hornetsecurity", "Hornetsecurity"], ["ionos", "IONOS"],
  ["kundenserver.de", "IONOS"], ["hostpoint.ch", "Hostpoint"], ["infomaniak", "Infomaniak"], ["strato", "Strato"], ["one.com", "one.com"],
  ["retarus", "Retarus"],
];

/** Pružalac pošte iz MX zapisa. Mail serveru se ništa ne šalje (SMTP provera adresa je zabranjena specifikacijom). */
export function mailProvider(mx: string[]): string {
  const joined = mx.join(" ");
  return PROVIDERS.find(([needle]) => joined.includes(needle))?.[1] ?? (mx.length ? "Own / other mail server" : "No MX records");
}
