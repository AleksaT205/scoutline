import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { cleanDomain, leadDomain, looksLikeDomain } from "@radar/contacts";
import { PICKS_PER_DAY, PICK_REPEAT_DAYS, belgradeDay, choosePicks, rankTalent, type TalentAvailability } from "@radar/shared";
import { contactSearches, leads, rawItems, scoutPicks, sources, talentProfiles } from "./schema.js";
import { leadsInActiveCampaigns } from "./campaign-match.js";
import type { Db } from "./index.js";

/**
 * Scout-ov dnevni izbor (Faza 24) nad bazom: kandidati (otvoreni, novi, ocena 45+, objavljeni u poslednjih 60 dana,
 * rok nije prošao, nisu već u Saved, samo posao za firmu i freelance), rangiranje kao `best_leads`, upis 5 izabranih za današnji dan.
 */
const DAY = 86_400_000;
const WORK_FOR = sql<"team" | "freelance" | "employment">`case when ${leads.engagement} = 'freelance' then 'freelance' when ${leads.engagement} = 'employment' or (${leads.engagement} is null and ${leads.leadType} = 'hiring_signal') then 'employment' else 'team' end`;

/** Pokreni pretragu kontakata za lead (ako ima ime firme i ako već ne postoji ili ne traje). */
export async function queueContactSearch(db: Db, leadId: string, actor: string): Promise<"queued" | "exists" | "no_company"> {
  const [r] = await db.select({ company: rawItems.companyName, body: rawItems.body }).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).where(eq(leads.id, leadId)).limit(1);
  if (!r?.company?.trim()) return "no_company";
  const [any] = await db.select({ id: contactSearches.id }).from(contactSearches).where(and(eq(contactSearches.leadId, leadId), inArray(contactSearches.status, ["pending", "running", "done"]))).limit(1);
  if (any) return "exists";
  let domain: string | null = null;
  for (const m of (r.body ?? "").matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi)) if ((domain = leadDomain(r.company, m[0]))) break;
  if (!domain && looksLikeDomain(r.company)) domain = cleanDomain(r.company);
  await db.insert(contactSearches).values({ leadId, query: r.company.slice(0, 300), domain, maxPages: 40, requestedBy: actor });
  return "queued";
}

export async function picksForDay(db: Db, day: string) {
  return db
    .select({
      id: scoutPicks.id,
      day: scoutPicks.day,
      place: scoutPicks.place,
      reasons: scoutPicks.reasons,
      fit: scoutPicks.fit,
      status: scoutPicks.status,
      dismissReason: scoutPicks.dismissReason,
      leadId: leads.id,
      title: rawItems.title,
      company: rawItems.companyName,
      country: leads.country,
      leadType: leads.leadType,
      engagement: leads.engagement,
      score: leads.score,
      budgetEur: leads.budgetEur,
      deadline: rawItems.deadline,
      url: rawItems.url,
      savedAt: leads.savedAt,
      leadStatus: leads.status,
    })
    .from(scoutPicks)
    .innerJoin(leads, eq(scoutPicks.leadId, leads.id))
    .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
    .where(eq(scoutPicks.day, day))
    .orderBy(asc(scoutPicks.place));
}

/** Napravi izbor za današnji dan ako ga još nema. Vraća izbor i da li je upravo napravljen. */
export async function pickToday(db: Db, opts: { now?: Date; actor?: string } = {}) {
  const now = opts.now ?? new Date();
  const { day } = belgradeDay(now);
  const existing = await picksForDay(db, day);
  // Izbor za danas postoji i pun je → gotovo. Ako je kraći (napravljen dok je izbor bio manji), dopunjava se do punog.
  const missing = PICKS_PER_DAY - existing.length;
  if (existing.length && missing <= 0) return { day, created: false, toppedUp: false, picks: existing };

  const where = [
    eq(leads.status, "new"),
    isNull(leads.duplicateOf),
    isNull(leads.savedAt), // već sačuvane tim zna — izbor donosi nešto novo
    gte(leads.score, 45),
    ne(leads.leadType, "hiring_signal"),
    sql`${WORK_FOR} <> 'employment'`,
    or(isNull(rawItems.deadline), gte(rawItems.deadline, now))!,
    sql`coalesce(${rawItems.postedAt}, ${leads.createdAt}) >= ${new Date(now.getTime() - 60 * DAY).toISOString()}::timestamptz`,
  ];
  const cols = { id: leads.id, company: rawItems.companyName, score: leads.score, type: leads.leadType, status: leads.status, budgetEur: leads.budgetEur, postedAt: rawItems.postedAt, createdAt: leads.createdAt, deadline: rawItems.deadline, remoteOk: leads.remoteOk, workFor: WORK_FOR, why: leads.why, title: rawItems.title, body: sql<string>`left(${rawItems.body}, 6000)`, category: leads.category };
  const q = () => db.select(cols).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).innerJoin(sources, eq(rawItems.sourceId, sources.id)).where(and(...where));
  const [byScore, byDate] = await Promise.all([q().orderBy(desc(leads.score)).limit(250), q().orderBy(sql`coalesce(${rawItems.postedAt}, ${leads.createdAt}) desc`).limit(250)]);
  const pool = [...new Map([...byScore, ...byDate].map((r) => [r.id, r])).values()];
  const ids = pool.map((r) => r.id);
  // Isključeno: bilo u izboru poslednjih 7 dana, ili ga je tim odbacio
  const since = belgradeDay(new Date(now.getTime() - PICK_REPEAT_DAYS * DAY)).day;
  const [recent, contacts, inCampaign, people] = await Promise.all([
    ids.length ? db.select({ id: scoutPicks.leadId }).from(scoutPicks).where(and(inArray(scoutPicks.leadId, ids), or(gte(scoutPicks.day, since), eq(scoutPicks.status, "dismissed"))!)) : Promise.resolve([]),
    ids.length ? db.select({ id: contactSearches.leadId }).from(contactSearches).where(and(inArray(contactSearches.leadId, ids), eq(contactSearches.status, "done"), sql`${contactSearches.total} > 0`)) : Promise.resolve([]),
    leadsInActiveCampaigns(db, ids),
    db.select({ name: talentProfiles.name, skills: talentProfiles.skills, categories: talentProfiles.categories, availability: talentProfiles.availability, availableFrom: talentProfiles.availableFrom, active: talentProfiles.active }).from(talentProfiles).where(eq(talentProfiles.active, true)),
  ]);
  // Ko od naših ljudi najbolje odgovara leadu — dobro poklapanje diže lead u izboru
  const team = people.map((p) => ({ ...p, availability: p.availability as TalentAvailability, availableFrom: p.availableFrom ? p.availableFrom.toISOString() : null }));
  const bestPerson = (r: { title: string; body: string | null; category: string | null }) => {
    const top = team.length ? rankTalent(team, r, 55)[0] : undefined;
    return top ? { name: top.person.name, score: top.match.score } : null;
  };
  const has = new Set(contacts.map((x) => x.id));
  const chosen = choosePicks(
    pool.map((r) => ({ ...r, score: r.score ?? 0, status: r.status, hasContacts: has.has(r.id), inCampaign: inCampaign.has(r.id), talent: bestPerson(r) })),
    { exclude: new Set([...recent.map((r) => r.id!), ...existing.map((e) => e.leadId)]), now: now.getTime(), size: existing.length ? missing : PICKS_PER_DAY },
  );
  if (chosen.length) {
    await db
      .insert(scoutPicks)
      .values(chosen.map(({ lead, rank }, k) => ({ day, leadId: lead.id, place: existing.length + k + 1, reasons: rank.reasons, fit: (lead.why ?? []).filter((w) => !/^([+−-]\d+ |Stop phrase:|Excluded country|Not what we look for)/.test(w)).slice(0, 2) })))
      .onConflictDoNothing();
    // Kontakti za izabrane (pretraga ide u red; worker je radi u pozadini)
    for (const { lead } of chosen.slice(0, Math.max(0, 10 - existing.length))) await queueContactSearch(db, lead.id, opts.actor ?? "Scout (agent)").catch(() => undefined);
  }
  return { day, created: chosen.length > 0, toppedUp: existing.length > 0, picks: await picksForDay(db, day) };
}
