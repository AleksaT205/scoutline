/// <reference path="./nodemailer.d.ts" />
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import type { OutreachSettings } from "./rules.js";

/**
 * Slanje i čitanje za posebno sanduče za javljanje (SMTP + IMAP istog naloga). Samo običan tekst, bez praćenja otvaranja
 * i bez slika. Lozinka stiže dešifrovana iz podešavanja i nigde se ne loguje.
 */
export interface MailAccount extends OutreachSettings {
  password: string;
}

const transport = (a: MailAccount) =>
  nodemailer.createTransport({ host: a.smtpHost, port: a.smtpPort, secure: a.smtpSecure, auth: { user: a.user, pass: a.password }, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });

/** Provera prijave na SMTP i IMAP (ništa se ne šalje). */
export async function verifyAccount(a: MailAccount): Promise<{ smtp: string | null; imap: string | null }> {
  const out = { smtp: null as string | null, imap: null as string | null };
  const t = transport(a);
  try {
    await t.verify();
  } catch (e) {
    out.smtp = (e as Error).message.slice(0, 200);
  } finally {
    t.close();
  }
  const client = new ImapFlow({ host: a.imapHost, port: a.imapPort, secure: true, auth: { user: a.user, pass: a.password }, logger: false, socketTimeout: 30_000 });
  try {
    await client.connect();
    await client.logout();
  } catch (e) {
    out.imap = (e as Error).message.slice(0, 200);
  }
  return out;
}

export function newMessageId(fromEmail: string): string {
  const domain = fromEmail.split("@")[1] || "scoutline.local";
  return `<${randomUUID()}@${domain}>`;
}

/** Šalje jednu poruku; za podsetnik se šalje u isti razgovor (In-Reply-To / References). */
export async function sendMessage(
  a: MailAccount,
  m: { to: string; subject: string; text: string; messageId: string; inReplyTo?: string | null; references?: string[] },
): Promise<{ ok: true } | { ok: false; error: string; permanent: boolean }> {
  const t = transport(a);
  try {
    const info = await t.sendMail({
      from: a.fromName ? `"${a.fromName.replace(/"/g, "")}" <${a.fromEmail}>` : a.fromEmail,
      to: m.to,
      subject: m.subject,
      text: m.text,
      messageId: m.messageId,
      ...(m.inReplyTo ? { inReplyTo: m.inReplyTo, references: m.references?.length ? m.references : [m.inReplyTo] } : {}),
      headers: { "List-Unsubscribe": `<mailto:${a.fromEmail}?subject=unsubscribe>` },
    });
    if (info.rejected.length) return { ok: false, error: `Rejected by the mail server: ${info.response}`.slice(0, 300), permanent: true };
    return { ok: true };
  } catch (e) {
    const err = e as Error & { responseCode?: number };
    // 5xx = trajna greška (npr. nepostojeća adresa), ostalo se može pokušati ponovo
    return { ok: false, error: err.message.slice(0, 300), permanent: (err.responseCode ?? 0) >= 500 };
  } finally {
    t.close();
  }
}

export interface IncomingMail {
  uid: number;
  from: string;
  subject: string;
  text: string;
  date: Date;
  messageId: string;
  inReplyTo: string | null;
  references: string[];
  headers: Record<string, string>;
}

/** Nepročitane poruke iz INBOX-a sanduča za javljanje; posle obrade se označavaju kao pročitane. */
export async function readNewMail(a: MailAccount, handle: (m: IncomingMail) => Promise<void>, max = 40): Promise<number> {
  const client = new ImapFlow({ host: a.imapHost, port: a.imapPort, secure: true, auth: { user: a.user, pass: a.password }, logger: false, socketTimeout: 60_000 });
  await client.connect();
  let n = 0;
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const uids = ((await client.search({ seen: false }, { uid: true })) || []).slice(0, max);
      for (const uid of uids) {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        try {
          const mail = await simpleParser(msg.source);
          const headers: Record<string, string> = {};
          for (const [k, v] of mail.headers) headers[k] = typeof v === "string" ? v : JSON.stringify(v);
          const refs = mail.references ? (Array.isArray(mail.references) ? mail.references : [mail.references]) : [];
          await handle({
            uid,
            from: mail.from?.value[0]?.address?.toLowerCase() ?? "",
            subject: mail.subject ?? "",
            text: (mail.text ?? "").slice(0, 20_000),
            date: mail.date ?? new Date(),
            messageId: mail.messageId ?? `${uid}`,
            inReplyTo: mail.inReplyTo ?? null,
            references: refs,
            headers,
          });
          n++;
        } catch (e) {
          console.warn(`[outreach] mejl ${uid} nije obrađen: ${(e as Error).message}`);
        }
        await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
  return n;
}
