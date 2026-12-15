import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { setLeadSaved } from "./saved.js";
import { getTalent, listTalent, talentForLead, toTalent } from "./talent.js";
import { prepareApplication, upsertCandidate } from "./candidates.js";
import { loadScoringRules, picksForDay } from "@radar/db";
import { todaysPicks } from "./scout-picks.js";
import { DISMISS_LABEL, belgradeDay, type DismissReason } from "@radar/shared";
import { talentCvs } from "@radar/db";
import {
  contactMarks, contactSearches, issues, leadEvents, leads, meetings, outreachMessages, outreachReplies, projects, rawItems, sources, standups, teamAgentMessages, teamAgents, type Db,
} from "@radar/db";
import { INDUSTRIES, SERVICE_CATEGORIES, rankLeadsNow, TEAM_AGENTS, TEAM_AGENT_IDS, agentSsml, handoffLine, routeMeetingMessage, speechText, teamAgentDef, standupReports, type AgentId, type StandupFacts, type StandupReport } from "@radar/shared";
import { aiText } from "./ai-text.js";
import { cleanDomain, leadDomain, looksLikeDomain } from "@radar/contacts";
import { consentWarning, isOptedOut, optOutSet } from "@radar/outreach";
import { callFree } from "./assistant.js";
import { claudeCodeTokenFor, decryptSecret, encryptSecret, settings, type Secret } from "@radar/db";
import { createHash } from "node:crypto";
import { loadOrganization } from "./workspace.js";
import { campaignBriefs, campaignRulesFor, campaignWhere, leadsInActiveCampaigns } from "./campaigns.js";

/**
 * Faza 20 — tim agenata. Svaki agent ima ulogu, svoje alate nad bazom Scoutline-a, dodatna pravila tima i dnevni budžet
 * tokena. Razgovor ide preko Claude Agent SDK-a sa Claude Code tokenom (pretplata, isti kao za Delivery agente) i alatima
 * Scoutline-a kao MCP serverom u istom procesu; ugrađeni alati (fajlovi, komande, web) su isključeni. Bez tokena agent
 * odgovara preko besplatnih modela, bez alata. Agenti smeju samo interne radnje (beleška, podsetnik, pretraga kontakata, sakrivanje
 * leada uz razlog, NACRT poruke) — sve što ide napolje čeka odobrenje u Outreach-u.
 */
type Actor = { id: string | null; name: string; role: string };
const actorOf = (c: Context) => (c.get("actor" as never) as Actor | undefined) ?? { id: null, name: "team", role: "viewer" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL = "claude-opus-5-5";
const MAX_STEPS = 8;
const DAY = 86_400_000;

// ── Činjenice za jutarnji sastanak (iz baze, bez modela) ─────────────────────
export async function standupFacts(db: Db, now = new Date()): Promise<StandupFacts> {
  const since = new Date(now.getTime() - DAY);
  const count = async (q: Promise<Array<{ n: number }>>) => (await q)[0]?.n ?? 0;
  const c = sql<number>`count(*)::int`;
  // Najbolji od novih: isto rangiranje kao Scout-ov alat (svežina, rok, budžet), bez oglasa za posao i isteklih rokova
  const fresh = await db
    .select({ id: leads.id, title: rawItems.title, company: rawItems.companyName, score: leads.score, type: leads.leadType, status: leads.status, budgetEur: leads.budgetEur, postedAt: rawItems.postedAt, createdAt: leads.createdAt, deadline: rawItems.deadline, remoteOk: leads.remoteOk })
    .from(leads)
    .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
    .where(and(gte(leads.createdAt, since), ne(leads.status, "hidden"), isNull(leads.duplicateOf), ne(leads.leadType, "hiring_signal")))
    .orderBy(desc(leads.score))
    .limit(60);
  // Ako je Scout već izabrao za danas (Faza 24), sastanak priča o tom izboru; inače o najboljim novim
  const picked = (await picksForDay(db, belgradeDay(now).day)).filter((p) => p.status !== "dismissed").slice(0, 3);
  const top = picked.length
    ? picked.map((p) => ({ id: p.leadId, title: p.title, company: p.company, score: p.score ?? 0 }))
    : rankLeadsNow(fresh.map((r) => ({ ...r, score: r.score ?? 0 })), { now: now.getTime(), limit: 3, perCompany: 1 }).map(({ lead }) => ({ id: lead.id, title: lead.title, company: lead.company, score: lead.score }));
  const withContacts = db.select({ id: contactSearches.leadId }).from(contactSearches).where(isNotNull(contactSearches.leadId));
  const latestReply = await db
    .select({ from: outreachReplies.fromEmail, cls: outreachReplies.class, leadTitle: rawItems.title })
    .from(outreachReplies)
    .leftJoin(leads, eq(outreachReplies.leadId, leads.id))
    .leftJoin(rawItems, eq(leads.rawItemId, rawItems.id))
    .where(eq(outreachReplies.handled, false))
    .orderBy(desc(outreachReplies.receivedAt))
    .limit(1);
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const endToday = new Date(startToday.getTime() + DAY);
  return {
    scout: {
      newLeads: await count(db.select({ n: c }).from(leads).where(and(gte(leads.createdAt, since), ne(leads.status, "hidden"), isNull(leads.duplicateOf)))),
      top: top.map((t) => ({ ...t, score: t.score ?? 0 })),
      contactsFound: await count(db.select({ n: c }).from(contactSearches).where(and(gte(contactSearches.finishedAt, since), eq(contactSearches.status, "done"), sql`${contactSearches.total} > 0`))),
    },
    qualifier: {
      strongWithoutContacts: await count(db.select({ n: c }).from(leads).where(and(eq(leads.status, "new"), gte(leads.score, 70), isNull(leads.duplicateOf), sql`${leads.id} not in (${withContacts})`))),
      staleContacted: await count(db.select({ n: c }).from(leads).where(and(eq(leads.status, "contacted"), lt(leads.updatedAt, new Date(now.getTime() - 7 * DAY))))),
    },
    writer: {
      draftsWaiting: await count(db.select({ n: c }).from(outreachMessages).where(eq(outreachMessages.status, "draft"))),
      strongWithoutEmail: await count(
        db
          .select({ n: c })
          .from(leads)
          .where(and(eq(leads.status, "new"), gte(leads.score, 70), sql`${leads.id} in (select lead_id from contact_searches where status = 'done' and total > 0)`, sql`${leads.id} not in (select lead_id from outreach_messages)`)),
      ),
    },
    inbox: {
      unhandled: await count(db.select({ n: c }).from(outreachReplies).where(eq(outreachReplies.handled, false))),
      interested: await count(db.select({ n: c }).from(outreachReplies).where(and(eq(outreachReplies.handled, false), eq(outreachReplies.class, "interested")))),
      latest: latestReply[0] ?? null,
    },
    meetings: {
      lastWeek: await count(db.select({ n: c }).from(meetings).where(gte(meetings.heldAt, new Date(now.getTime() - 7 * DAY)))),
      dueFollowUps: await count(db.select({ n: c }).from(leads).where(and(gte(leads.followUpAt, startToday), lt(leads.followUpAt, endToday), ne(leads.status, "hidden")))),
      overdueFollowUps: await count(db.select({ n: c }).from(leads).where(and(lt(leads.followUpAt, startToday), inArray(leads.status, ["new", "contacted", "replied", "meeting"])))),
    },
    pm: {
      activeProjects: await count(db.select({ n: c }).from(projects).where(eq(projects.status, "active"))),
      overdueTasks: await count(db.select({ n: c }).from(issues).where(and(lt(issues.dueDate, startToday), sql`${issues.status} not in ('done','canceled')`))),
      doneYesterday: await count(db.select({ n: c }).from(issues).where(and(gte(issues.completedAt, since), eq(issues.status, "done")))),
    },
  };
}

// ── Alati agenata ──────────────────────────────────────────────────────────────
type ToolCtx = { db: Db; actor: string; agentId: AgentId };
type ToolDef = { name: string; description: string; input_schema: Record<string, unknown> };
type ToolFn = (ctx: ToolCtx, input: Record<string, unknown>) => Promise<{ result: unknown; summary: string }>;
const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const leadRow = (db: Db) =>
  db
    .select({
      id: leads.id,
      title: rawItems.title,
      company: rawItems.companyName,
      score: leads.score,
      status: leads.status,
      country: leads.country,
      type: leads.leadType,
      workFor: WORK_FOR_SQL,
      category: leads.category,
      budgetEur: leads.budgetEur,
      remoteOk: leads.remoteOk,
      source: sources.name,
      url: rawItems.url,
      postedAt: rawItems.postedAt,
      deadline: rawItems.deadline,
      followUpAt: leads.followUpAt,
      createdAt: leads.createdAt,
      fit: leads.why,
      excerpt: sql<string>`left(regexp_replace(${rawItems.body}, '\\s+', ' ', 'g'), 280)`,
    })
    .from(leads)
    .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
    .innerJoin(sources, eq(rawItems.sourceId, sources.id));

/** Za koga je posao (Faza 22): team = firma (i nepoznato), freelance, employment = stalni posao. */
const WORK_FOR_SQL = sql<"team" | "freelance" | "employment">`case when ${leads.engagement} = 'freelance' then 'freelance' when ${leads.engagement} = 'employment' or (${leads.engagement} is null and ${leads.leadType} = 'hiring_signal') then 'employment' else 'team' end`;

/** Zajednički filteri pretrage leadova (search_leads i best_leads). */
type LeadFilterResult = { where: SQL[]; note: string[] } | { error: string };
async function leadFilters(db: Db, i: Record<string, unknown>): Promise<LeadFilterResult> {
  const where: SQL[] = [ne(leads.status, "hidden"), isNull(leads.duplicateOf)];
  const note: string[] = [];
  const campaign = str(i.campaign, 120);
  if (campaign) {
    const rules = await campaignRulesFor(db, campaign);
    if (!rules) return { error: `No campaign named “${campaign}”.` };
    where.push(...campaignWhere(rules));
    note.push(`campaign ${campaign}`);
  }
  const q = str(i.query, 100);
  if (q) {
    where.push(or(ilike(rawItems.title, `%${q}%`), ilike(rawItems.companyName, `%${q}%`), ilike(rawItems.body, `%${q}%`))!);
    note.push(`“${q}”`);
  }
  const countries = Array.isArray(i.countries) ? i.countries.filter((x): x is string => typeof x === "string" && /^[a-z]{2}$/i.test(x)).map((x) => x.toUpperCase()) : [];
  if (countries.length) {
    where.push(inArray(leads.country, countries));
    note.push(countries.join(", "));
  }
  const types = (Array.isArray(i.types) ? i.types : typeof i.type === "string" ? [i.type] : []).filter((t): t is "tender" => ["tender", "project", "intent", "hiring_signal"].includes(String(t)));
  if (types.length) {
    where.push(inArray(leads.leadType, types));
    note.push(types.join("/"));
  }
  const workFor = (Array.isArray(i.workFor) ? i.workFor : typeof i.workFor === "string" ? [i.workFor] : []).filter((w): w is string => ["team", "freelance", "employment"].includes(String(w)));
  if (workFor.length) {
    where.push(or(...workFor.map((w) => sql`${WORK_FOR_SQL} = ${w}`))!);
    note.push(workFor.map((w) => (w === "team" ? "work for a company" : w === "freelance" ? "freelance" : "job ads")).join(" + "));
  }
  if (typeof i.category === "string" && (SERVICE_CATEGORIES as readonly string[]).includes(i.category)) where.push(eq(leads.category, i.category as "mobile"));
  if (typeof i.industry === "string" && (INDUSTRIES as readonly string[]).includes(i.industry)) where.push(eq(leads.industry, i.industry as "saas"));
  const source = str(i.source, 80);
  if (source) where.push(ilike(sources.name, `%${source}%`));
  if (typeof i.minScore === "number") where.push(gte(leads.score, i.minScore));
  if (typeof i.minBudget === "number" && i.minBudget > 0) {
    where.push(gte(leads.budgetEur, Math.round(i.minBudget)));
    note.push(`budget €${Math.round(i.minBudget)}+`);
  }
  if (typeof i.maxBudget === "number" && i.maxBudget > 0) {
    where.push(and(gte(leads.budgetEur, 1), lte(leads.budgetEur, Math.round(i.maxBudget)))!);
    note.push(`budget up to €${Math.round(i.maxBudget)}`);
  }
  if (i.remoteOnly === true) where.push(eq(leads.remoteOk, true));
  if (typeof i.days === "number") where.push(gte(leads.createdAt, new Date(Date.now() - Math.min(365, i.days) * DAY)));
  if (typeof i.postedDays === "number") {
    where.push(postedSince(Math.min(365, i.postedDays)));
    note.push(`last ${i.postedDays} days`);
  }
  if (i.saved === true) where.push(isNotNull(leads.savedAt));
  const personId = str(i.forPerson, 40);
  if (personId) {
    const p = UUID.test(personId) ? await getTalent(db, personId) : null;
    if (!p) return { error: "Person not found in Talent" };
    const skills = (p.skills ?? []).slice(0, 8);
    if (skills.length) where.push(or(...skills.flatMap((s) => [ilike(rawItems.title, `%${s}%`), ilike(rawItems.body, `%${s}%`)]))!);
    note.push(`for ${p.name}`);
  }
  return { where, note };
}
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
/** Oglas objavljen (ili, bez datuma objave, viđen) u poslednjih N dana. Datum ide kao tekst: izraz nema tip kolone. */
const postedSince = (days: number) => sql`coalesce(${rawItems.postedAt}, ${leads.createdAt}) >= ${new Date(Date.now() - days * DAY).toISOString()}::timestamptz`;

const TOOLS: Record<string, { def: ToolDef; run: ToolFn }> = {
  todays_picks: {
    def: {
      name: "todays_picks",
      description: "Scout's picks for today (places 1-5 are the main picks, up to 15 more follow) (chosen every morning at 07:00 with the same ranking as best_leads, never repeating a lead from the last 7 days or one the team dismissed). Each pick has its place, why now, why it fits, and what the team did with it (new, saved, dismissed with a reason, applied). Use it first in the morning meeting and when someone asks what to work on today.",
      input_schema: { type: "object", properties: {}, additionalProperties: false },
    },
    run: async ({ db }) => {
      const picks = await todaysPicks(db);
      const out = picks.map((p) => ({ place: p.place, leadId: p.leadId, title: p.title, company: p.company, country: p.country, type: p.leadType, workFor: p.engagement === "freelance" ? "freelance" : "team", score: p.score, budgetEur: p.budgetEur, deadline: p.deadline ? p.deadline.toISOString().slice(0, 10) : null, whyNow: p.reasons, whyItFits: p.fit, status: p.status, dismissed: p.dismissReason ? DISMISS_LABEL[p.dismissReason as DismissReason] : null, url: p.url }));
      return { result: { day: belgradeDay().day, picks: out }, summary: out.length ? `Today's picks: ${out.length}` : "No picks for today" };
    },
  },
  best_leads: {
    def: {
      name: "best_leads",
      description:
        "The best opportunities RIGHT NOW, already ranked: lead score plus freshness, open deadline, stated budget, contact found, active campaign; expired deadlines and leads already in progress are left out; at most two per company. Use this whenever someone asks for the best, top, newest or most worthwhile leads. All filters are optional. Each lead comes with the reasons for its place.",
      input_schema: { type: "object", properties: {}, additionalProperties: true },
    },
    run: async ({ db }, i) => {
      const f = await leadFilters(db, i);
      if ("error" in f) return { result: { error: f.error }, summary: f.error };
      const limit = Math.max(1, Math.min(15, typeof i.limit === "number" ? Math.round(i.limit) : 5));
      const where = [...f.where, gte(leads.score, typeof i.minScore === "number" ? i.minScore : 45), or(isNull(rawItems.deadline), gte(rawItems.deadline, new Date()))!];
      if (i.includeInProgress !== true) where.push(eq(leads.status, "new"));
      else where.push(inArray(leads.status, ["new", "contacted", "replied", "meeting"]));
      if (!Array.isArray(i.types) && typeof i.type !== "string") where.push(ne(leads.leadType, "hiring_signal")); // oglasi za posao samo kad se traže
      where.push(sql`${WORK_FOR_SQL} <> 'employment'`); // stalni posao nikad nije „najbolja prilika“ (Faza 22)
      if (typeof i.postedDays !== "number" && typeof i.days !== "number") where.push(postedSince(60));
      // Širi izbor kandidata (i najbolje ocenjeni i najnoviji), pa rangiranje
      const [byScore, byDate] = await Promise.all([
        leadRow(db).where(and(...where)).orderBy(desc(leads.score)).limit(150),
        leadRow(db).where(and(...where)).orderBy(sql`coalesce(${rawItems.postedAt}, ${leads.createdAt}) desc`).limit(150),
      ]);
      const pool = [...new Map([...byScore, ...byDate].map((r) => [r.id, r])).values()];
      const ids = pool.map((r) => r.id);
      const [withContacts, inCampaign] = await Promise.all([
        ids.length ? db.select({ id: contactSearches.leadId }).from(contactSearches).where(and(inArray(contactSearches.leadId, ids), eq(contactSearches.status, "done"), sql`${contactSearches.total} > 0`)) : Promise.resolve([]),
        leadsInActiveCampaigns(db, ids),
      ]);
      const contacts = new Set(withContacts.map((x) => x.id));
      const ranked = rankLeadsNow(
        pool.map((r) => ({ ...r, score: r.score ?? 0, hasContacts: contacts.has(r.id), inCampaign: inCampaign.has(r.id) })),
        { limit },
      );
      const out = ranked.map(({ lead: l, rank }, k) => ({ place: k + 1, id: l.id, title: l.title, company: l.company, country: l.country, type: l.type, workFor: l.workFor, score: l.score, budgetEur: l.budgetEur, posted: iso(l.postedAt ?? l.createdAt), deadline: iso(l.deadline), source: l.source, url: l.url, whyNow: rank.reasons, whyItFits: (l.fit ?? []).slice(0, 2), about: l.excerpt }));
      return { result: { considered: pool.length, leads: out }, summary: out.length ? `Ranked the best leads now${f.note.length ? ` (${f.note.join(", ")})` : ""} — top: ${out[0]!.company ?? out[0]!.title.slice(0, 40)}` : `No open leads match${f.note.length ? ` (${f.note.join(", ")})` : ""}` };
    },
  },
  search_leads: {
    def: {
      name: "search_leads",
      description:
        "Search and filter all Scoutline leads. Filters: text, countries, types, category, industry, source, score, budget, remote, age, status, campaign, saved, one Talent person. Sort by score, newest, budget or deadline. Leads with a passed deadline are left out unless includeExpired is set. Returns up to 20 leads with score, budget, posted date, deadline and source.",
      input_schema: { type: "object", properties: {}, additionalProperties: true },
    },
    run: async ({ db }, i) => {
      const f = await leadFilters(db, i);
      if ("error" in f) return { result: { error: f.error }, summary: f.error };
      const where = [...f.where];
      if (typeof i.status === "string") where.push(i.status === "open" ? inArray(leads.status, ["new", "contacted", "replied", "meeting"]) : eq(leads.status, i.status as "new"));
      if (i.includeExpired !== true) where.push(or(isNull(rawItems.deadline), gte(rawItems.deadline, new Date()))!);
      const order =
        i.sort === "newest"
          ? [sql`coalesce(${rawItems.postedAt}, ${leads.createdAt}) desc`]
          : i.sort === "budget"
            ? [sql`${leads.budgetEur} desc nulls last`, desc(leads.score)]
            : i.sort === "deadline"
              ? [sql`${rawItems.deadline} asc nulls last`, desc(leads.score)]
              : [desc(leads.score), sql`coalesce(${rawItems.postedAt}, ${leads.createdAt}) desc`];
      const limit = Math.max(1, Math.min(20, typeof i.limit === "number" ? Math.round(i.limit) : 15));
      const [rows, [total]] = await Promise.all([
        leadRow(db).where(and(...where)).orderBy(...order).limit(limit),
        db.select({ n: sql<number>`count(*)::int` }).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).innerJoin(sources, eq(rawItems.sourceId, sources.id)).where(and(...where)),
      ]);
      const out = rows.map((r) => ({ id: r.id, title: r.title, company: r.company, country: r.country, type: r.type, workFor: r.workFor, category: r.category, score: r.score, status: r.status, budgetEur: r.budgetEur, remoteOk: r.remoteOk, posted: iso(r.postedAt ?? r.createdAt), deadline: iso(r.deadline), source: r.source, url: r.url }));
      return { result: { total: total?.n ?? out.length, shown: out.length, leads: out }, summary: `Searched leads${f.note.length ? ` (${f.note.join(", ")})` : ""} — ${total?.n ?? out.length} match` };
    },
  },
  get_lead: {
    def: {
      name: "get_lead",
      description: "Full picture of one lead: details, description excerpt, contacts found, outreach messages, replies, meetings and recent history.",
      input_schema: { type: "object", properties: { leadId: { type: "string" } }, required: ["leadId"], additionalProperties: false },
    },
    run: async ({ db }, i) => {
      const id = str(i.leadId, 40);
      if (!UUID.test(id)) return { result: { error: "Unknown lead id" }, summary: "Lead not found" };
      const [l] = await leadRow(db).where(eq(leads.id, id)).limit(1);
      if (!l) return { result: { error: "Lead not found" }, summary: "Lead not found" };
      const [raw] = await db.select({ body: rawItems.body, pain: leads.painPoint, offer: leads.ourOffer }).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).where(eq(leads.id, id)).limit(1);
      const [search] = await db.select({ result: contactSearches.result, status: contactSearches.status }).from(contactSearches).where(eq(contactSearches.leadId, id)).orderBy(desc(contactSearches.createdAt)).limit(1);
      const contacts = ((search?.result as { contacts?: Array<{ email: string; confidence: string }> } | null)?.contacts ?? []).map((x) => ({ email: x.email, confidence: x.confidence }));
      const msgs = await db.select({ to: outreachMessages.toEmail, step: outreachMessages.step, status: outreachMessages.status, subject: outreachMessages.subject }).from(outreachMessages).where(eq(outreachMessages.leadId, id));
      const replies = await db.select({ from: outreachReplies.fromEmail, cls: outreachReplies.class, text: outreachReplies.text }).from(outreachReplies).where(eq(outreachReplies.leadId, id));
      const mtgs = await db.select({ title: meetings.title, heldAt: meetings.heldAt, result: meetings.result }).from(meetings).where(eq(meetings.leadId, id));
      const events = await db.select({ type: leadEvents.type, data: leadEvents.data, at: leadEvents.createdAt }).from(leadEvents).where(eq(leadEvents.leadId, id)).orderBy(desc(leadEvents.createdAt)).limit(8);
      return {
        result: {
          ...l, need: raw?.pain, ourOffer: raw?.offer, description: (raw?.body ?? "").slice(0, 2500), consentWarning: consentWarning(l.country),
          contactSearch: search?.status ?? "none", contacts, outreach: msgs, replies: replies.map((r) => ({ ...r, text: (r.text ?? "").slice(0, 400) })),
          meetings: mtgs.map((m) => ({ title: m.title, heldAt: m.heldAt, summary: (m.result as { summary?: string } | null)?.summary ?? null })), history: events,
        },
        summary: `Read lead “${l.title.slice(0, 60)}”`,
      };
    },
  },
  find_contacts: {
    def: {
      name: "find_contacts",
      description: "Start a contact search (published business addresses, free sources only) for a lead's company. Runs in the background for up to 4 minutes.",
      input_schema: { type: "object", properties: { leadId: { type: "string" } }, required: ["leadId"], additionalProperties: false },
    },
    run: async ({ db, actor }, i) => {
      const id = str(i.leadId, 40);
      if (!UUID.test(id)) return { result: { error: "Unknown lead id" }, summary: "Lead not found" };
      const [r] = await db.select({ company: rawItems.companyName, body: rawItems.body }).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).where(eq(leads.id, id)).limit(1);
      if (!r?.company?.trim()) return { result: { error: "The lead has no company name to search." }, summary: "No company name" };
      const [busy] = await db.select({ id: contactSearches.id }).from(contactSearches).where(and(eq(contactSearches.leadId, id), inArray(contactSearches.status, ["pending", "running"]))).limit(1);
      if (busy) return { result: { ok: true, note: "A search for this lead is already running." }, summary: "Contact search already running" };
      let domain: string | null = null;
      for (const m of (r.body ?? "").matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi)) if ((domain = leadDomain(r.company, m[0]))) break;
      if (!domain && looksLikeDomain(r.company)) domain = cleanDomain(r.company);
      await db.insert(contactSearches).values({ leadId: id, query: r.company.slice(0, 300), domain, maxPages: 40, requestedBy: actor });
      return { result: { ok: true, company: r.company, domain }, summary: `Started a contact search for ${r.company}` };
    },
  },
  add_lead_note: {
    def: {
      name: "add_lead_note",
      description: "Add a note to a lead's history (visible to the team).",
      input_schema: { type: "object", properties: { leadId: { type: "string" }, text: { type: "string" } }, required: ["leadId", "text"], additionalProperties: false },
    },
    run: async ({ db, actor }, i) => {
      const id = str(i.leadId, 40);
      const text = str(i.text, 2000);
      if (!UUID.test(id) || !text) return { result: { error: "leadId and text are required" }, summary: "Note not added" };
      await db.insert(leadEvents).values({ leadId: id, type: "note", data: { text }, actor });
      return { result: { ok: true }, summary: `Added a note to the lead` };
    },
  },
  set_follow_up: {
    def: {
      name: "set_follow_up",
      description: "Set the follow-up reminder date of a lead (the team gets a reminder that day at 9:00).",
      input_schema: { type: "object", properties: { leadId: { type: "string" }, date: { type: "string", description: "YYYY-MM-DD" } }, required: ["leadId", "date"], additionalProperties: false },
    },
    run: async ({ db, actor }, i) => {
      const id = str(i.leadId, 40);
      const date = str(i.date, 10);
      if (!UUID.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { result: { error: "leadId and date (YYYY-MM-DD) are required" }, summary: "Reminder not set" };
      const at = new Date(`${date}T09:00:00`);
      await db.update(leads).set({ followUpAt: at, followUpNotifiedAt: null, updatedAt: new Date() }).where(eq(leads.id, id));
      await db.insert(leadEvents).values({ leadId: id, type: "follow_up", data: { at: at.toISOString() }, actor });
      return { result: { ok: true }, summary: `Set a follow-up for ${date}` };
    },
  },
  list_talent: {
    def: {
      name: "list_talent",
      description: "People the agency finds work for (Talent): name, role, seniority, skills, kind of work, availability, rate and whether a CV exists. Use it before recommending someone.",
      input_schema: { type: "object", properties: { availableOnly: { type: "boolean" }, skill: { type: "string" } }, additionalProperties: false },
    },
    run: async ({ db }, i) => {
      const skill = str(i.skill, 40).toLowerCase();
      const people = (await listTalent(db, { activeOnly: true }))
        .map(toTalent)
        .filter((p) => (i.availableOnly !== true || p.availability !== "busy") && (!skill || p.skills.some((s) => s.toLowerCase().includes(skill)) || (p.headline ?? "").toLowerCase().includes(skill)))
        .map((p) => ({ id: p.id, name: p.name, headline: p.headline, seniority: p.seniority, skills: p.skills, categories: p.categories, languages: p.languages, availability: p.availability, availableFrom: p.availableFrom, rateEur: p.rateEur, hasCv: p.hasCv }));
      return { result: people, summary: `Looked at the talent list — ${people.length} ${people.length === 1 ? "person" : "people"}` };
    },
  },
  get_talent: {
    def: {
      name: "get_talent",
      description: "One person's full profile and CV text (for recommending them or tailoring their CV).",
      input_schema: { type: "object", properties: { personId: { type: "string" } }, required: ["personId"], additionalProperties: false },
    },
    run: async ({ db }, i) => {
      const id = str(i.personId, 40);
      if (!UUID.test(id)) return { result: { error: "personId is required" }, summary: "Person not found" };
      const p = await getTalent(db, id);
      if (!p) return { result: { error: "Person not found" }, summary: "Person not found" };
      return { result: { ...toTalent(p), cvText: (p.cvText ?? "").slice(0, 8000) }, summary: `Read ${p.name}'s profile` };
    },
  },
  match_talent: {
    def: {
      name: "match_talent",
      description: "Best people from Talent for a lead, with a match score (0-100) and reasons (skills the lead asks for, same kind of work, availability).",
      input_schema: { type: "object", properties: { leadId: { type: "string" } }, required: ["leadId"], additionalProperties: false },
    },
    run: async ({ db }, i) => {
      const id = str(i.leadId, 40);
      if (!UUID.test(id)) return { result: { error: "leadId is required" }, summary: "Lead not found" };
      const ranked = await talentForLead(db, id);
      if (!ranked) return { result: { error: "Lead not found" }, summary: "Lead not found" };
      const out = ranked.map(({ person, match }) => ({ id: person.id, name: person.name, headline: person.headline, availability: person.availability, rateEur: person.rateEur, hasCv: person.hasCv, match }));
      return { result: out, summary: out.length ? `Best fit: ${out[0]!.name} (${out[0]!.match.score}%)` : "No one in Talent fits this lead" };
    },
  },
  save_tailored_cv: {
    def: {
      name: "save_tailored_cv",
      description: "Save a CV you tailored for one lead (the person's real CV facts only, emphasising what this lead needs). The team reviews it in Talent before sending.",
      input_schema: { type: "object", properties: { personId: { type: "string" }, leadId: { type: "string" }, content: { type: "string" }, lang: { type: "string", enum: ["en", "de", "sr"] } }, required: ["personId", "leadId", "content"], additionalProperties: false },
    },
    run: async ({ db, actor }, i) => {
      const personId = str(i.personId, 40);
      const leadId = str(i.leadId, 40);
      const content = str(i.content, 20_000);
      if (!UUID.test(personId) || !UUID.test(leadId) || content.length < 80) return { result: { error: "personId, leadId and the CV text are required" }, summary: "CV not saved" };
      const p = await getTalent(db, personId);
      if (!p) return { result: { error: "Person not found" }, summary: "Person not found" };
      const [cv] = await db.insert(talentCvs).values({ profileId: personId, leadId, title: `${p.name} — tailored CV`, content, lang: typeof i.lang === "string" ? i.lang : "en", model: "agent", createdBy: actor }).returning({ id: talentCvs.id });
      await upsertCandidate(db, leadId, personId, { status: "cv_ready", cvId: cv!.id }, actor); // CV za lead = prijava (Faza 25)
      return { result: { ok: true, cvId: cv!.id }, summary: `Saved a tailored CV for ${p.name}` };
    },
  },
  propose_candidate: {
    def: {
      name: "propose_candidate",
      description: "Propose a person from Talent for a lead (who goes). Without personId the best available match is proposed. Use it when someone fits a lead well; the team prepares the CV later (or the Writer does with prepare_application).",
      input_schema: { type: "object", properties: { leadId: { type: "string" }, personId: { type: "string" }, note: { type: "string" } }, required: ["leadId"], additionalProperties: false },
    },
    run: async ({ db, actor }, i) => {
      const leadId = str(i.leadId, 40);
      if (!UUID.test(leadId)) return { result: { error: "leadId is required" }, summary: "Lead not found" };
      let personId = str(i.personId, 40);
      if (!UUID.test(personId)) {
        const best = (await talentForLead(db, leadId, 1))?.[0];
        if (!best) return { result: { error: "No one in Talent fits this lead." }, summary: "No one in Talent fits" };
        personId = best.person.id;
      }
      const p = await getTalent(db, personId);
      if (!p) return { result: { error: "Person not found" }, summary: "Person not found" };
      const c = await upsertCandidate(db, leadId, personId, { note: str(i.note, 500) || undefined }, actor);
      return { result: { ok: true, candidateId: c.id, person: p.name, status: c.status }, summary: `Proposed ${p.name} for the lead` };
    },
  },
  prepare_application: {
    def: {
      name: "prepare_application",
      description: "Prepare the application for a lead in one step: the person's CV tailored to this job (real CV facts only) and a short cover message, saved for the team to review and send. Without personId the best available match is used. Takes up to a minute.",
      input_schema: { type: "object", properties: { leadId: { type: "string" }, personId: { type: "string" }, lang: { type: "string", enum: ["en", "de", "sr"] } }, required: ["leadId"], additionalProperties: false },
    },
    run: async ({ db, actor }, i) => {
      const leadId = str(i.leadId, 40);
      if (!UUID.test(leadId)) return { result: { error: "leadId is required" }, summary: "Lead not found" };
      const lang = i.lang === "de" ? "de" : i.lang === "sr" ? "sr" : "en";
      const r = await prepareApplication(db, { id: null, name: actor }, leadId, UUID.test(str(i.personId, 40)) ? str(i.personId, 40) : null, lang);
      if ("error" in r) return { result: { error: r.error }, summary: "Application not prepared" };
      return { result: { ok: true, candidateId: r.candidate.id, status: r.candidate.status, message: r.candidate.message, cvExcerpt: r.cv.content.slice(0, 600) }, summary: "Prepared the CV and cover message" };
    },
  },
  save_lead: {
    def: {
      name: "save_lead",
      description: "Save a lead to the team's Saved list (worth coming back to), with a short reason. Use it when the person asks to keep or save a lead, e.g. after the morning meeting.",
      input_schema: { type: "object", properties: { leadId: { type: "string" }, reason: { type: "string" } }, required: ["leadId", "reason"], additionalProperties: false },
    },
    run: async ({ db, actor }, i) => {
      const id = str(i.leadId, 40);
      const reason = str(i.reason, 500);
      if (!UUID.test(id)) return { result: { error: "leadId is required" }, summary: "Lead not saved" };
      if ((await setLeadSaved(db, id, true, actor, reason)) === "not_found") return { result: { error: "Lead not found" }, summary: "Lead not found" };
      return { result: { ok: true }, summary: `Saved a lead${reason ? `: ${reason.slice(0, 80)}` : ""}` };
    },
  },
  hide_lead: {
    def: {
      name: "hide_lead",
      description: "Hide a lead that clearly does not fit, with a short reason (it can be restored from the lead).",
      input_schema: { type: "object", properties: { leadId: { type: "string" }, reason: { type: "string" } }, required: ["leadId", "reason"], additionalProperties: false },
    },
    run: async ({ db, actor }, i) => {
      const id = str(i.leadId, 40);
      const reason = str(i.reason, 500);
      if (!UUID.test(id) || !reason) return { result: { error: "leadId and reason are required" }, summary: "Lead not hidden" };
      const [l] = await db.select({ status: leads.status }).from(leads).where(eq(leads.id, id)).limit(1);
      if (!l) return { result: { error: "Lead not found" }, summary: "Lead not found" };
      if (l.status !== "new") return { result: { error: "Only new leads can be hidden by an agent." }, summary: "Lead is already in progress — not hidden" };
      await db.update(leads).set({ status: "hidden", updatedAt: new Date() }).where(eq(leads.id, id));
      await db.insert(leadEvents).values([
        { leadId: id, type: "status_changed", data: { from: "new", to: "hidden" }, actor },
        { leadId: id, type: "note", data: { text: `Hidden: ${reason}` }, actor },
      ]);
      return { result: { ok: true }, summary: `Hid a lead: ${reason.slice(0, 80)}` };
    },
  },
  draft_outreach: {
    def: {
      name: "draft_outreach",
      description: "Put a first email for a lead into the approval queue (Outreach → To approve). Nothing is sent: a person approves, edits or rejects it.",
      input_schema: {
        type: "object",
        properties: {
          leadId: { type: "string" },
          toEmail: { type: "string", description: "A contact found for the lead" },
          toName: { type: "string" },
          lang: { type: "string", enum: ["en", "de", "sr"] },
          subject: { type: "string" },
          body: { type: "string", description: "Plain text, 90-150 words, no signature (it is added when sent)" },
        },
        required: ["leadId", "toEmail", "lang", "subject", "body"],
        additionalProperties: false,
      },
    },
    run: async ({ db, actor }, i) => {
      const id = str(i.leadId, 40);
      const to = str(i.toEmail, 200).toLowerCase();
      if (!UUID.test(id) || !/^[a-z0-9._%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,24}$/.test(to)) return { result: { error: "Valid leadId and toEmail are required" }, summary: "Draft not created" };
      if (isOptedOut(to, await optOutSet(db))) return { result: { error: "This address asked not to be contacted." }, summary: "Address is on Do not contact" };
      const [bounced] = await db.select({ e: contactMarks.email }).from(contactMarks).where(and(eq(contactMarks.email, to), eq(contactMarks.mark, "bounced"))).limit(1);
      if (bounced) return { result: { error: "Mail to this address bounced earlier." }, summary: "Address bounced earlier" };
      const [dup] = await db.select({ id: outreachMessages.id }).from(outreachMessages).where(and(eq(outreachMessages.leadId, id), eq(outreachMessages.toEmail, to), inArray(outreachMessages.status, ["draft", "approved", "sent"]))).limit(1);
      if (dup) return { result: { error: "There is already a message to this address for this lead." }, summary: "Already has a message" };
      const lang = ["en", "de", "sr"].includes(str(i.lang)) ? str(i.lang) : "en";
      await db.insert(outreachMessages).values({ threadId: randomUUID(), leadId: id, toEmail: to, toName: str(i.toName, 120) || null, lang, subject: str(i.subject, 200), body: str(i.body, 6000), createdBy: actor });
      return { result: { ok: true, queued: "Outreach → To approve" }, summary: `Drafted an email to ${to} (waits for approval)` };
    },
  },
  list_outreach_queue: {
    def: {
      name: "list_outreach_queue",
      description: "Messages by status: draft (waiting for approval), approved (scheduled), sent.",
      input_schema: { type: "object", properties: { status: { type: "string", enum: ["draft", "approved", "sent"] } }, additionalProperties: false },
    },
    run: async ({ db }, i) => {
      const status = ["draft", "approved", "sent"].includes(str(i.status)) ? str(i.status) : "draft";
      const rows = await db.select({ id: outreachMessages.id, leadId: outreachMessages.leadId, to: outreachMessages.toEmail, step: outreachMessages.step, subject: outreachMessages.subject, sentAt: outreachMessages.sentAt }).from(outreachMessages).where(eq(outreachMessages.status, status)).orderBy(desc(outreachMessages.updatedAt)).limit(20);
      return { result: rows, summary: `Listed ${rows.length} ${status} messages` };
    },
  },
  list_replies: {
    def: {
      name: "list_replies",
      description: "Replies to our emails with their class (interested, later, not_interested, wrong_person, unsubscribe, bounce, other).",
      input_schema: { type: "object", properties: { unhandledOnly: { type: "boolean" } }, additionalProperties: false },
    },
    run: async ({ db }, i) => {
      const rows = await db
        .select({ id: outreachReplies.id, leadId: outreachReplies.leadId, from: outreachReplies.fromEmail, cls: outreachReplies.class, text: outreachReplies.text, receivedAt: outreachReplies.receivedAt, handled: outreachReplies.handled })
        .from(outreachReplies)
        .where(i.unhandledOnly === false ? undefined : eq(outreachReplies.handled, false))
        .orderBy(desc(outreachReplies.receivedAt))
        .limit(20);
      return { result: rows.map((r) => ({ ...r, text: (r.text ?? "").slice(0, 600) })), summary: `Read ${rows.length} replies` };
    },
  },
  list_meetings: {
    def: {
      name: "list_meetings",
      description: "Meetings of the last N days with summary and next steps, and leads whose follow-up is due or overdue.",
      input_schema: { type: "object", properties: { days: { type: "integer" } }, additionalProperties: false },
    },
    run: async ({ db }, i) => {
      const days = typeof i.days === "number" ? Math.min(90, Math.max(1, i.days)) : 14;
      const rows = await db.select({ id: meetings.id, leadId: meetings.leadId, title: meetings.title, heldAt: meetings.heldAt, result: meetings.result }).from(meetings).where(gte(meetings.heldAt, new Date(Date.now() - days * DAY))).orderBy(desc(meetings.heldAt)).limit(15);
      const due = await leadRow(db).where(and(lte(leads.followUpAt, new Date(Date.now() + DAY)), inArray(leads.status, ["new", "contacted", "replied", "meeting"]))).orderBy(asc(leads.followUpAt)).limit(15);
      return {
        result: {
          meetings: rows.map((m) => {
            const r = (m.result ?? {}) as { summary?: string; nextSteps?: Array<{ text: string; owner: string; due: string | null }> };
            return { id: m.id, leadId: m.leadId, title: m.title, heldAt: m.heldAt, summary: r.summary ?? null, nextSteps: r.nextSteps?.map((s) => ({ text: s.text, owner: s.owner, due: s.due })) ?? [] };
          }),
          followUpsDue: due,
        },
        summary: `Read ${rows.length} meetings and ${due.length} due follow-ups`,
      };
    },
  },
  list_projects: {
    def: { name: "list_projects", description: "Projects in Delivery with status, due date and open/done task counts.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
    run: async ({ db }) => {
      const rows = await db
        .select({
          id: projects.id, key: projects.key, name: projects.name, status: projects.status, dueDate: projects.dueDate,
          open: sql<number>`(select count(*)::int from issues i where i.project_id = ${projects.id} and i.status not in ('done','canceled'))`,
          done: sql<number>`(select count(*)::int from issues i where i.project_id = ${projects.id} and i.status = 'done')`,
        })
        .from(projects)
        .where(inArray(projects.status, ["planned", "active", "paused"]))
        .orderBy(asc(projects.dueDate))
        .limit(30);
      return { result: rows, summary: `Read ${rows.length} projects` };
    },
  },
  list_overdue_tasks: {
    def: { name: "list_overdue_tasks", description: "Open tasks whose due date has passed, with project and assignee.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
    run: async ({ db }) => {
      const rows = await db
        .select({ key: projects.key, number: issues.number, title: issues.title, status: issues.status, dueDate: issues.dueDate, project: projects.name })
        .from(issues)
        .innerJoin(projects, eq(issues.projectId, projects.id))
        .where(and(lt(issues.dueDate, new Date()), sql`${issues.status} not in ('done','canceled')`))
        .orderBy(asc(issues.dueDate))
        .limit(30);
      return { result: rows.map((r) => ({ ...r, id: `${r.key}-${r.number}` })), summary: `Found ${rows.length} overdue tasks` };
    },
  },
};

/** Ulazi alata za Agent SDK (zod). */
const leadId = z.string().describe("Lead id (uuid) from search_leads or a link");
/** Filteri koje dele search_leads i best_leads. */
const LEAD_FILTERS = {
  query: z.string().optional().describe("Words in the title, company or description"),
  countries: z.array(z.string()).optional().describe("ISO country codes, e.g. CH, DE, AT, RS"),
  types: z.array(z.enum(["tender", "project", "intent", "hiring_signal"])).optional().describe("tender = public procurement, project = freelance/contract job, intent = funding news, hiring_signal = job ad"),
  workFor: z.array(z.enum(["team", "freelance", "employment"])).optional().describe("team = work for our company (a client wants an external team, agency or vendor, incl. tenders), freelance = a bounded job or contract for one of our people, employment = permanent job ads (not an opportunity)"),
  category: z.enum(SERVICE_CATEGORIES).optional().describe("Kind of work"),
  industry: z.enum(INDUSTRIES).optional(),
  source: z.string().optional().describe("Source name, e.g. Freelancer, Codeur, TED, simap"),
  minScore: z.number().int().min(0).max(100).optional(),
  minBudget: z.number().int().min(1).optional().describe("EUR; only leads that state a budget"),
  maxBudget: z.number().int().min(1).optional().describe("EUR; for small jobs"),
  remoteOnly: z.boolean().optional(),
  postedDays: z.number().int().min(1).max(365).optional().describe("Posted in the last N days"),
  days: z.number().int().min(1).max(365).optional().describe("Added to Scoutline in the last N days"),
  campaign: z.string().optional().describe("Name of a campaign: only leads that fit its rules"),
  saved: z.boolean().optional().describe("Only leads on the team's Saved list"),
  forPerson: z.string().optional().describe("Talent person id: only leads that mention their skills"),
};
const ZOD: Record<string, Record<string, z.ZodType>> = {
  search_leads: { ...LEAD_FILTERS, status: z.enum(["open", "new", "contacted", "replied", "meeting", "won", "lost"]).optional().describe("open = not won/lost"), sort: z.enum(["score", "newest", "budget", "deadline"]).optional(), includeExpired: z.boolean().optional().describe("Also leads whose deadline has passed"), limit: z.number().int().min(1).max(20).optional() },
  todays_picks: {},
  best_leads: { ...LEAD_FILTERS, limit: z.number().int().min(1).max(15).optional().describe("How many, default 5"), includeInProgress: z.boolean().optional().describe("Also leads already contacted (default: only new)") },
  get_lead: { leadId },
  find_contacts: { leadId },
  add_lead_note: { leadId, text: z.string() },
  set_follow_up: { leadId, date: z.string().describe("YYYY-MM-DD") },
  hide_lead: { leadId, reason: z.string() },
  save_lead: { leadId, reason: z.string().describe("Why it is worth keeping, one short sentence") },
  list_talent: { availableOnly: z.boolean().optional(), skill: z.string().optional().describe("e.g. React") },
  get_talent: { personId: z.string() },
  match_talent: { leadId },
  propose_candidate: { leadId, personId: z.string().optional().describe("Talent person id; omit for the best match"), note: z.string().optional() },
  prepare_application: { leadId, personId: z.string().optional().describe("Talent person id; omit for the best match"), lang: z.enum(["en", "de", "sr"]).optional() },
  save_tailored_cv: { personId: z.string(), leadId, content: z.string().describe("The tailored CV, plain text with simple markdown headings"), lang: z.enum(["en", "de", "sr"]).optional() },
  draft_outreach: {
    leadId,
    toEmail: z.string().describe("A contact found for the lead"),
    toName: z.string().optional(),
    lang: z.enum(["en", "de", "sr"]),
    subject: z.string(),
    body: z.string().describe("Plain text, 90-150 words, no signature (it is added when sent)"),
  },
  list_outreach_queue: { status: z.enum(["draft", "approved", "sent"]).optional() },
  list_replies: { unhandledOnly: z.boolean().optional() },
  list_meetings: { days: z.number().int().min(1).max(90).optional() },
  list_projects: {},
  list_overdue_tasks: {},
};

// ── Sistemski prompt agenta ───────────────────────────────────────────────────
async function systemPrompt(db: Db, agentId: AgentId, extra: string | null, lang: "en" | "sr"): Promise<string> {
  const def = teamAgentDef(agentId)!;
  const org = await loadOrganization(db);
  const briefs = await campaignBriefs(db).catch(() => [] as string[]);
  const rules = await loadScoringRules(db);
  return [
    `You are ${def.name.en}, one of the AI teammates at ${org.name || "a small software agency"}${org.website ? ` (${org.website})` : ""}${org.about ? "." : " that builds web and mobile apps for clients, mostly in Germany, Switzerland, Austria and Serbia."}`,
    org.about ? `What the company does (from Settings → Organization; use it when you judge fit or describe us):\n${org.about}` : "",
    rules.techWeDo.length ? `Technologies we work with (Settings → Scoring): ${rules.techWeDo.join(", ")}.${rules.techWeAvoid.length ? ` We avoid: ${rules.techWeAvoid.join(", ")}.` : ""}` : "",
    `Your job: ${def.role.en}.`,
    PLAYBOOK[agentId] ?? "",
    "You work inside Scoutline, the agency's lead and project system, through the tools you have. Look things up with the tools before answering; never invent leads, numbers, contacts or replies.",
    "Talent is the list of people the agency finds work for: recommend who fits a lead (match_talent), propose them for it (propose_candidate) when the fit is strong, the Writer prepares the CV and cover message in one step (prepare_application), and narrow lead searches to one person with search_leads forPerson. When you tailor a CV, keep every fact from the real CV — never invent experience.",
    "You may only take internal actions (notes, reminders, contact searches, saving a lead to the Saved list, saving a tailored CV, hiding a clearly unfit new lead with a reason, email drafts). Nothing goes to a client without a person approving it in Outreach — say so when you draft something.",
    "Germany and Austria require prior consent for marketing emails, also B2B; when a lead is there, say it and prefer a reply to their own posting.",
    `Answer briefly, like a colleague in a stand-up: 2-6 short sentences or a short list, plain text without markdown headings. Reply in ${lang === "sr" ? "Serbian (Latin script)" : "English"} unless the person writes in another language.`,
    briefs.length ? `Active campaigns (what the agency is going after right now — prefer leads that fit them, and use search_leads with "campaign" to see them):\n${briefs.map((b) => `- ${b}`).join("\n")}` : "",
    extra ? `Team rules for you:\n${extra}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Kako agent radi svoj posao (pored opisa uloge). */
const PLAYBOOK: Partial<Record<AgentId, string>> = {
  scout: [
    "How you find leads:",
    "- In the morning meeting and for 'what should we work on today' start with todays_picks: those are your picks for today (places 1-5 are the main ones, the rest are extra options). Talk about them by place, and say which ones the team already saved or dismissed.",
    "- For 'best', 'top', 'newest', 'what should we go after' questions call best_leads first. It already ranks by score, freshness, open deadline, budget, contacts and campaigns, and leaves out expired and already-contacted leads. Pass every filter the person mentioned (countries, types, budget, source, days, category, campaign, person).",
    "- For lists, counts and specific lookups use search_leads with filters and sort; say the total it reports, not only how many you show.",
    "- If a filter returns nothing, say so and widen one filter at a time (more days, lower score, neighbouring countries), telling the person what you changed.",
    "- best_leads already returns what you need to answer (why now, why it fits, a short description): answer from it. Open get_lead only when the person asks for more about one specific lead.",
    "- For each lead you recommend give: company or title, country, score, budget if stated, deadline if any, and the one reason it is worth it now. Never recommend a lead whose deadline has passed.",
    "- Opportunities are only two kinds: work for our company (workFor team: a client wants an external team or agency, and every tender) and freelance (workFor freelance: a bounded job or contract one of our people can take). Permanent job ads (employment) are never opportunities; mention them only if asked, as a sign a company is growing.",
    "- 'For the company', 'outsourcing', 'za firmu' means workFor team; 'freelance', 'contract', 'honorarno' means workFor freelance.",
    "- 'Small jobs' or 'quick wins' means maxBudget around 3000 and workFor freelance; 'tenders' means types tender; 'Switzerland/Germany/Austria' are CH, DE, AT.",
    "- If the best lead has no contact yet, offer to run find_contacts; if someone in Talent fits, say who (match_talent).",
  ].join("\n"),
  qualifier: "Use best_leads to see what is worth checking now, and search_leads with filters and sort for the rest; leads with a passed deadline are not worth anyone's time.",
};

type Action = { tool: string; input: unknown; ok: boolean; summary: string };

/** Razgovor sa agentom: istorija + nova poruka → Claude Agent SDK sa alatima Scoutline-a, ili besplatni modeli bez alata. */
async function chat(db: Db, actor: Actor, agentId: AgentId, message: string, lang: "en" | "sr", standupId: string | null, meeting: string | null = null, handoffTo: AgentId[] = []) {
  const [cfg] = await db.select().from(teamAgents).where(eq(teamAgents.id, agentId)).limit(1);
  if (cfg && !cfg.enabled) return { error: "This agent is paused (Agents → settings)." };
  const budget = cfg?.dailyTokenBudget ?? 300_000;
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const [used] = await db.select({ n: sql<number>`coalesce(sum(${teamAgentMessages.tokensIn} + ${teamAgentMessages.tokensOut}), 0)::int` }).from(teamAgentMessages).where(and(eq(teamAgentMessages.agentId, agentId), gte(teamAgentMessages.createdAt, startToday)));
  if ((used?.n ?? 0) >= budget) return { error: `Today's budget for this agent (${budget.toLocaleString("en")} tokens) is used up. It resets at midnight, or raise it in the agent's settings.` };

  const history = (await db.select().from(teamAgentMessages).where(eq(teamAgentMessages.agentId, agentId)).orderBy(desc(teamAgentMessages.createdAt)).limit(16)).reverse();
  await db.insert(teamAgentMessages).values({ agentId, role: "user", content: message.slice(0, 4000), actor: actor.name, standupId });
  const system = await systemPrompt(db, agentId, cfg?.instructions ?? null, lang);
  const def = teamAgentDef(agentId)!;
  // Isti Claude Code token kao Delivery: lični → firme → CLAUDE_CODE_OAUTH_TOKEN na serveru (pretplata, bez API ključa).
  // Lokalni razvoj: AGENTS_LOCAL_CLAUDE=1 koristi prijavu Claude Code-a na ovom računaru (bez tokena u bazi).
  const auth = (await claudeCodeTokenFor(db, actor.id)) ?? (process.env.AGENTS_LOCAL_CLAUDE === "1" ? { token: "", owner: "local" as const } : null);
  let text = "";
  let model = "";
  let tokensIn = 0;
  let tokensOut = 0;
  const actions: Action[] = [];

  if (auth) {
    const who = `${def.name.en} (agent) for ${actor.name}`;
    // Alati ovog agenta kao MCP server u istom procesu; svaki poziv se beleži u razgovor.
    const server = createSdkMcpServer({
      name: "scoutline",
      version: "1.0.0",
      alwaysLoad: true,
      tools: def.tools.map((name) =>
        tool(name, TOOLS[name]!.def.description, ZOD[name] ?? {}, async (args) => {
          try {
            const out = await TOOLS[name]!.run({ db, actor: who, agentId }, args as Record<string, unknown>);
            const failed = !!(out.result && typeof out.result === "object" && "error" in (out.result as object));
            actions.push({ tool: name, input: args, ok: !failed, summary: out.summary });
            return { content: [{ type: "text" as const, text: JSON.stringify(out.result).slice(0, 30_000) }], ...(failed ? { isError: true } : {}) };
          } catch (e) {
            actions.push({ tool: name, input: args, ok: false, summary: `Failed: ${(e as Error).message.slice(0, 120)}` });
            return { content: [{ type: "text" as const, text: `Tool failed: ${(e as Error).message.slice(0, 300)}` }], isError: true };
          }
        }),
      ),
    });
    // Prethodni razgovor ide kao tekst u poruku (kratko i stabilno), pa nova poruka.
    const transcript = history.map((h) => `${h.role === "user" ? `${h.actor ?? "Team"}` : def.name.en}: ${h.content}`).join("\n\n");
    // Pitanje za kolegu se predaje kolegi (server ga prosleđuje), umesto odgovora „to je pitanje za…“
    const handoff = handoffTo.length
      ? `\n\nIf this is clearly meant for a colleague (they are addressed by name, or it is their job and not yours), do not answer it and do not say whose question it is. Reply with exactly one line and nothing else: HANDOFF: <id>. Colleagues: ${handoffTo.map((id) => `${id} = ${teamAgentDef(id)!.name.en} (${teamAgentDef(id)!.role.en})`).join("; ")}. Speech recognition may spell names by sound (Skaut = Scout, Rajter = Writer, Kvalifajer = Qualifier, Inboks = Inbox, Projekt lid = Project lead).`
      : "";
    const prompt = meeting
      ? `You are in the team's live morning meeting (spoken aloud). What was said so far:\n${meeting}\n\n${actor.name} now says to you:\n${message}${handoff}\n\nAnswer out loud in 1-4 short spoken sentences, no lists, no markdown. Refer to what colleagues said when it helps. If you do something with a tool, say what you did.${lang === "sr" ? " Your answer is read aloud by a Serbian voice that stumbles on English words: use only Serbian words (poruka, zadatak, rok, sastanak, potencijalni klijent, podsetnik), never English terms, and do not read out foreign-language titles — name the company instead." : " Your answer is read aloud by an English voice: avoid Serbian words and do not read out non-English titles — name the company instead."}`
      : transcript
        ? `Earlier conversation:\n${transcript}\n\nNew message from ${actor.name}:\n${message}`
        : message;
    const env: Record<string, string | undefined> = { ...process.env, ...(auth.token ? { CLAUDE_CODE_OAUTH_TOKEN: auth.token } : {}) };
    delete env.ANTHROPIC_API_KEY; // pretplata ima prednost samo kad API ključ nije postavljen
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 180_000);
    try {
      for await (const m of query({
        prompt,
        options: {
          model: MODEL,
          systemPrompt: system,
          tools: [], // bez ugrađenih alata (fajlovi, komande, web) — samo alati Scoutline-a
          mcpServers: { scoutline: server },
          allowedTools: def.tools.map((t) => `mcp__scoutline__${t}`),
          permissionMode: "dontAsk",
          maxTurns: MAX_STEPS,
          settingSources: [],
          cwd: tmpdir(),
          env,
          abortController: abort,
        },
      })) {
        if (m.type === "result") {
          model = Object.keys(m.modelUsage ?? {})[0] ?? MODEL;
          tokensIn = m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0);
          tokensOut = m.usage.output_tokens;
          text =
            m.subtype === "success"
              ? m.result
              : m.subtype === "error_max_turns"
                ? lang === "sr" ? "Stao sam posle više koraka — pitaj me za nastavak." : "I stopped after several steps — ask me to continue."
                : lang === "sr" ? "Nisam uspeo da završim ovaj zadatak." : "I couldn't finish this one.";
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } else {
    // Bez Claude ključa: besplatni modeli, bez alata, uz činjenice iz baze
    const facts = await standupFacts(db);
    const report = standupReports(facts, lang).find((r) => r.agentId === agentId);
    const out = await callFree("smart", `${system}\nYou cannot use tools right now. Facts from Scoutline:\n${report?.text ?? ""}\n${JSON.stringify(facts[agentId as keyof StandupFacts])}`, [...history.map((h) => ({ role: (h.role === "user" ? "user" : "assistant") as "user" | "assistant", content: h.content })), { role: "user" as const, content: message }], 700).catch(() => ({ text: [report?.text, report?.needsYou].filter(Boolean).join(" ") || (lang === "sr" ? "Nemam novosti." : "Nothing new from me."), model: "none", tokensIn: 0, tokensOut: 0 }));
    const note = lang === "sr" ? "Za prave odgovore i radnje treba mi Claude Code token u podešavanjima." : "For real answers and actions I need the Claude Code token in Settings.";
    text = meeting ? `${out.text} ${note}` : `${out.text}\n\n(${note} Settings → Integrations → Claude Code.)`;
    model = out.model;
    tokensIn = out.tokensIn;
    tokensOut = out.tokensOut;
  }
  const [saved] = await db.insert(teamAgentMessages).values({ agentId, role: "agent", content: text || "…", actions, model, tokensIn, tokensOut, actor: actor.name, standupId }).returning();
  return { message: saved };
}

// ── Glas agenata: ElevenLabs ili Azure Speech na serveru (isti glas za sve korisnike); bez ključa glas pregledača ──
type VoiceCfg = { provider?: "elevenlabs" | "azure"; region?: string; key?: Secret; model?: string; voices?: Partial<Record<AgentId, string>> };
type Voice = { provider: "elevenlabs"; key: string; model: string; voices: Partial<Record<AgentId, string>> } | { provider: "azure"; key: string; region: string };
const EL_MODEL = "eleven_v4_turbo"; // podržava srpski; pola kredita po znaku
const EL_API = "https://api.elevenlabs.io";
/** Kojim redom agenti dobijaju glasove: naizmenično muški i ženski kad servis navodi pol glasa. */
const VOICE_GENDER: Record<AgentId, "male" | "female"> = { scout: "male", qualifier: "female", writer: "male", inbox: "female", meetings: "female", pm: "male" };

async function voiceConfig(db: Db): Promise<Voice | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "agent_voice")).limit(1);
  const v = (row?.value ?? {}) as VoiceCfg;
  const saved = decryptSecret(v.key);
  if (v.provider !== "azure") {
    const key = (v.provider === "elevenlabs" ? saved : null) ?? process.env.ELEVENLABS_API_KEY ?? "";
    if (key) return { provider: "elevenlabs", key, model: v.model || process.env.ELEVENLABS_MODEL || EL_MODEL, voices: v.voices ?? {} };
  }
  const key = (v.provider === "azure" ? saved : null) ?? process.env.AZURE_SPEECH_KEY ?? "";
  const region = v.region || process.env.AZURE_SPEECH_REGION || "";
  return key && /^[a-z0-9]+$/.test(region) ? { provider: "azure", key, region } : null;
}

/** Glasovi sa ElevenLabs naloga → po jedan svakom agentu (po polu kad je naveden, inače redom). */
async function pickElevenVoices(key: string): Promise<Partial<Record<AgentId, string>>> {
  const res = await fetch(`${EL_API}/v2/voices?page_size=100`, { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`ElevenLabs returned HTTP ${res.status} for the voice list`);
  const list = (((await res.json()) as { voices?: Array<{ voice_id?: string; labels?: { gender?: string } }> }).voices ?? []).filter((v) => v.voice_id);
  if (!list.length) throw new Error("The ElevenLabs account has no voices");
  const pool = { male: list.filter((v) => v.labels?.gender === "male"), female: list.filter((v) => v.labels?.gender === "female") };
  const used = new Set<string>();
  const out: Partial<Record<AgentId, string>> = {};
  for (const id of TEAM_AGENT_IDS) {
    const pick = pool[VOICE_GENDER[id]].find((v) => !used.has(v.voice_id!)) ?? list.find((v) => !used.has(v.voice_id!)) ?? list[0]!;
    used.add(pick.voice_id!);
    out[id] = pick.voice_id!;
  }
  return out;
}

const ttsCache = new Map<string, Buffer>();
async function synthesize(cfg: Voice, agentId: AgentId, text: string, lang: "en" | "sr"): Promise<Buffer> {
  const clean = cfg.provider === "azure" ? agentSsml(agentId, text, lang) : speechText(text, "en"); // ElevenLabs sam izgovara engleske reči u srpskoj rečenici
  const id = createHash("sha256").update(`${cfg.provider}:${agentId}:${lang}:${clean}`).digest("hex");
  const hit = ttsCache.get(id);
  if (hit) return hit;
  let res: Response;
  if (cfg.provider === "azure") {
    res = await fetch(`https://${cfg.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": cfg.key, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "scoutline" },
      body: clean,
      signal: AbortSignal.timeout(20_000),
    });
  } else {
    const voice = cfg.voices[agentId] ?? Object.values(cfg.voices)[0];
    if (!voice) throw new Error("No ElevenLabs voice is assigned — save the key again in Agents → Voice");
    res = await fetch(`${EL_API}/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": cfg.key, "Content-Type": "application/json" },
      body: JSON.stringify({ text: clean, model_id: cfg.model, language_code: lang }),
      signal: AbortSignal.timeout(30_000),
    });
  }
  if (!res.ok) throw new Error(`Speech service returned HTTP ${res.status}${res.status === 401 ? " (key rejected)" : res.status === 429 ? " (monthly limit reached)" : ""}`);
  const audio = Buffer.from(await res.arrayBuffer());
  if (ttsCache.size > 200) ttsCache.delete(ttsCache.keys().next().value!);
  ttsCache.set(id, audio);
  return audio;
}

export function teamAgentRoutes(getDb: () => Db, a: { require: (r: "owner" | "member" | "viewer") => MiddlewareHandler }) {
  const app = new Hono();

  app.get("/agents", a.require("viewer"), async (c) => {
    const db = getDb();
    const cfg = await db.select().from(teamAgents);
    const startToday = new Date();
    startToday.setHours(0, 0, 0, 0);
    const usage = await db
      .select({ agentId: teamAgentMessages.agentId, tokens: sql<number>`coalesce(sum(${teamAgentMessages.tokensIn} + ${teamAgentMessages.tokensOut}), 0)::int`, actions: sql<number>`coalesce(sum(jsonb_array_length(coalesce(${teamAgentMessages.actions}, '[]'::jsonb))), 0)::int` })
      .from(teamAgentMessages)
      .where(gte(teamAgentMessages.createdAt, startToday))
      .groupBy(teamAgentMessages.agentId);
    const last = await db.execute(sql`select distinct on (agent_id) agent_id, content, created_at from team_agent_messages where role = 'agent' order by agent_id, created_at desc`);
    const lastBy = new Map((last as unknown as Array<{ agent_id: string; content: string; created_at: string }>).map((r) => [r.agent_id, r]));
    const auth = await claudeCodeTokenFor(db, actorOf(c).id);
    return c.json({
      claude: auth ? auth.owner : process.env.AGENTS_LOCAL_CLAUDE === "1" ? "local" : null,
      voice: (await voiceConfig(db))?.provider ?? "browser",
      agents: TEAM_AGENTS.map((d) => {
        const s = cfg.find((x) => x.id === d.id);
        const u = usage.find((x) => x.agentId === d.id);
        const l = lastBy.get(d.id);
        return { ...d, enabled: s?.enabled ?? true, instructions: s?.instructions ?? "", dailyTokenBudget: s?.dailyTokenBudget ?? 300_000, tokensToday: u?.tokens ?? 0, actionsToday: u?.actions ?? 0, last: l ? { text: l.content.slice(0, 200), at: l.created_at } : null };
      }),
    });
  });

  app.patch("/agents/:id", a.require("owner"), async (c) => {
    const id = c.req.param("id")!;
    if (!teamAgentDef(id)) return c.json({ error: "Unknown agent." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { enabled?: boolean; instructions?: string; dailyTokenBudget?: number };
    const values = {
      id,
      enabled: typeof b.enabled === "boolean" ? b.enabled : true,
      instructions: typeof b.instructions === "string" ? b.instructions.trim().slice(0, 4000) || null : null,
      dailyTokenBudget: typeof b.dailyTokenBudget === "number" ? Math.min(5_000_000, Math.max(10_000, Math.round(b.dailyTokenBudget))) : 300_000,
      updatedBy: actorOf(c).name,
      updatedAt: new Date(),
    };
    const set: Partial<typeof values> = { updatedBy: values.updatedBy, updatedAt: values.updatedAt };
    if (typeof b.enabled === "boolean") set.enabled = values.enabled;
    if (typeof b.instructions === "string") set.instructions = values.instructions;
    if (typeof b.dailyTokenBudget === "number") set.dailyTokenBudget = values.dailyTokenBudget;
    await getDb().insert(teamAgents).values(values).onConflictDoUpdate({ target: teamAgents.id, set });
    return c.json({ ok: true });
  });

  app.get("/agents/:id/messages", a.require("viewer"), async (c) => {
    const id = c.req.param("id")!;
    if (!teamAgentDef(id)) return c.json({ error: "Unknown agent." }, 404);
    const rows = await getDb().select().from(teamAgentMessages).where(eq(teamAgentMessages.agentId, id)).orderBy(desc(teamAgentMessages.createdAt)).limit(40);
    return c.json({ messages: rows.reverse() });
  });

  app.post("/agents/:id/chat", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!teamAgentDef(id)) return c.json({ error: "Unknown agent." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { message?: string; lang?: string; standupId?: string };
    const message = String(b.message ?? "").trim();
    if (!message) return c.json({ error: "Say or type something first." }, 400);
    try {
      const r = await chat(getDb(), actorOf(c), id as AgentId, message, b.lang === "sr" ? "sr" : "en", b.standupId && UUID.test(b.standupId) ? b.standupId : null);
      return "error" in r ? c.json({ error: r.error }, 429) : c.json(r);
    } catch (e) {
      console.error("[agents]", e);
      return c.json({ error: `The agent could not answer (${(e as Error).message.slice(0, 160)}). Check the Claude Code token in Settings → Integrations.` }, 502);
    }
  });

  // Today (početna stranica): isti brojevi kao jutarnji sastanak + kratka rečenica svakog agenta
  app.get("/agents/today", a.require("viewer"), async (c) => {
    const lang = c.req.query("lang") === "sr" ? "sr" : "en";
    const facts = await standupFacts(getDb());
    return c.json({ facts, reports: standupReports(facts, lang) });
  });

  // Jutarnji sastanak: izveštaj svakog agenta iz baze (bez modela), sačuvan da bi odgovori bili vezani za njega
  app.post("/agents/standup", a.require("member"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { lang?: string };
    const lang = b.lang === "sr" ? "sr" : "en";
    const db = getDb();
    const enabled = new Set((await db.select().from(teamAgents).where(eq(teamAgents.enabled, false))).map((x) => x.id));
    const reports = standupReports(await standupFacts(db), lang).filter((r) => !enabled.has(r.agentId));
    const [row] = await db.insert(standups).values({ lang, reports: reports as unknown as Array<Record<string, unknown>>, createdBy: actorOf(c).name }).returning({ id: standups.id, createdAt: standups.createdAt });
    return c.json({ standup: { id: row!.id, createdAt: row!.createdAt, lang, reports: reports.map((r, i) => ({ ...r, handoff: handoffLine(reports[i + 1], lang) })) } });
  });

  // Prirodniji sastanak: isti izveštaji (iste činjenice i brojevi), ali rečeni kao na pravom sastanku — pozdrav, kratke
  // rečenice, predaja reči kolegi. Stranica ovo traži u pozadini čim sastanak počne; ako ne stigne, ostaje osnovni tekst.
  app.post("/agents/standup/:id/natural", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Meeting not found." }, 404);
    const db = getDb();
    const [st] = await db.select().from(standups).where(eq(standups.id, id)).limit(1);
    if (!st) return c.json({ error: "Meeting not found." }, 404);
    const lang = st.lang === "sr" ? "sr" : "en";
    const base = st.reports as unknown as StandupReport[];
    const who = actorOf(c).name.split(/\s+/)[0] ?? "";
    const facts = await standupFacts(db);
    const picks = (await picksForDay(db, belgradeDay().day)).filter((p) => p.status !== "dismissed").slice(0, 3);
    const system = [
      "You write what each AI teammate says out loud in a short morning stand-up of a small software studio. It is spoken by a voice, so it must sound like people talking, not like a report being read.",
      `Language: ${lang === "sr" ? "Serbian, Latin script, everyday spoken Serbian (ti-form to the person)" : "English"}. Agent names stay in English (Scout, Qualifier, Writer, Inbox, Meetings, Project lead).`,
      "Rules:",
      lang === "sr" ? "- It is read by a Serbian voice: use Serbian words wherever a normal one exists (poruka, rok, zadatak, podsetnik, ponuda, sastanak) and keep English only for names of companies, people and technologies." : "",
      "- Keep every fact and number exactly as given; never invent leads, numbers, names or results. If something is zero or empty, say it in a few words.",
      "- 2-3 short sentences per person, at most 45 words. No lists, no markdown, no emojis, no symbols like + or /. Write numbers so they read naturally.",
      "- Each person talks in the first person about their own work, and may react in a few words to what the previous person just said when it truly connects.",
      "- Vary how people start and how they pass the word; never the same phrase twice. Do not start with the person's own name.",
      `- The first speaker has ALREADY said good morning to ${who || "the team"} a moment ago, so nobody greets again: the first speaker goes straight into their update, as if continuing.`,
      "- A person whose 'question' is not null ends with that question to the person (reworded naturally, same meaning) and does NOT pass the word to anyone.",
      "- A person whose 'question' is null ends by passing the word to the next speaker by name, in a natural way that fits what the next one does. The last speaker instead closes the meeting in one short sentence.",
      "- Big backlog numbers (hundreds of leads) are background: say them once, briefly, and put the weight on what matters today (the top picks, what needs a decision).",
      'Answer with JSON only: [{"agentId":"...","text":"...","question":"... or null"}] in the same order, one entry per speaker. "text" must NOT contain the question; put the reworded question in "question".',
    ].join("\n");
    const prompt = JSON.stringify({
      person: who || null,
      todaysTopPicks: picks.map((p) => ({ place: p.place, title: p.title, company: p.company, country: p.country, score: p.score, whyNow: p.reasons.slice(0, 2) })),
      facts,
      speakers: base.map((r, k) => ({ agentId: r.agentId, name: r.name, plainUpdate: r.text, question: r.needsYou, next: base[k + 1]?.name ?? null })),
    });
    try {
      const out = await aiText(db, actorOf(c).id, system, prompt, 1400);
      const json = JSON.parse(out.text.slice(out.text.indexOf("["), out.text.lastIndexOf("]") + 1)) as Array<{ agentId?: string; text?: string; question?: string | null }>;
      const clean = (s: unknown) => String(s ?? "").replace(/[*_#`]/g, "").replace(/\s+/g, " ").trim().slice(0, 600);
      const next = base.map((r) => {
        const n = json.find((x) => x.agentId === r.agentId);
        const text = clean(n?.text);
        if (!text) return { ...r, natural: false };
        // Pitanje ostaje samo tamo gde ga je i osnovni izveštaj imao
        return { ...r, text, needsYou: r.needsYou ? clean(n?.question) || r.needsYou : null, natural: true };
      });
      if (!next.some((r) => r.natural)) return c.json({ error: "No natural version." }, 502);
      await db.update(standups).set({ reports: next as unknown as Array<Record<string, unknown>> }).where(eq(standups.id, st.id));
      return c.json({ reports: next.map((r, i) => ({ ...r, handoff: r.natural ? "" : handoffLine(next[i + 1], lang) })) });
    } catch (e) {
      return c.json({ error: `No natural version (${(e as Error).message.slice(0, 120)}).` }, 502);
    }
  });

  // Sastanak uživo: ono što kažeš ide agentu kome je upućeno (po imenu ili temi); on zna šta je do tada rečeno
  app.post("/agents/meeting/say", a.require("member"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { standupId?: string; message?: string; to?: string; current?: string; lang?: string };
    const message = String(b.message ?? "").trim();
    if (!message) return c.json({ error: "Say something first." }, 400);
    if (!b.standupId || !UUID.test(b.standupId)) return c.json({ error: "Meeting not found." }, 404);
    const db = getDb();
    const [st] = await db.select().from(standups).where(eq(standups.id, b.standupId)).limit(1);
    if (!st) return c.json({ error: "Meeting not found." }, 404);
    const lang = b.lang === "sr" ? "sr" : "en";
    const off = new Set((await db.select().from(teamAgents).where(eq(teamAgents.enabled, false))).map((x) => x.id));
    const enabled = TEAM_AGENT_IDS.filter((id) => !off.has(id));
    const current = teamAgentDef(b.current ?? "") ? (b.current as AgentId) : null;
    const direct = !!(b.to && teamAgentDef(b.to) && !off.has(b.to)); // izabran klikom ili već prosleđeno
    const to = direct ? (b.to as AgentId) : routeMeetingMessage(message, current, enabled);
    const others = direct ? [] : enabled.filter((id) => id !== to);
    const said = await db.select().from(teamAgentMessages).where(eq(teamAgentMessages.standupId, st.id)).orderBy(asc(teamAgentMessages.createdAt)).limit(40);
    const reports = st.reports as unknown as Array<{ name: string; text: string; needsYou: string | null }>;
    const transcript = [
      ...reports.map((r) => `${r.name}: ${r.text}${r.needsYou ? ` ${r.needsYou}` : ""}`),
      ...said.map((m) => `${m.role === "user" ? (m.actor ?? "Team") : (teamAgentDef(m.agentId)?.name.en ?? m.agentId)}: ${m.content}`),
    ].join("\n");
    try {
      const r = await chat(db, actorOf(c), to, message, lang, st.id, transcript.slice(-12_000), others);
      if ("error" in r) return c.json({ error: r.error, agentId: to }, 429);
      // Agent je predao pitanje kolegi: obriši taj pokušaj iz razgovora i javi stranici kome da ga pošalje
      const next = /^\s*HANDOFF:\s*([a-z_]+)/i.exec(r.message!.content)?.[1]?.toLowerCase() as AgentId | undefined;
      if (next && others.includes(next)) {
        const [mine] = await db.select({ id: teamAgentMessages.id }).from(teamAgentMessages).where(and(eq(teamAgentMessages.standupId, st.id), eq(teamAgentMessages.agentId, to), eq(teamAgentMessages.role, "user"))).orderBy(desc(teamAgentMessages.createdAt)).limit(1);
        await db.delete(teamAgentMessages).where(inArray(teamAgentMessages.id, [r.message!.id, ...(mine ? [mine.id] : [])]));
        return c.json({ agentId: to, handoff: next });
      }
      return c.json({ agentId: to, message: r.message });
    } catch (e) {
      console.error("[agents]", e);
      return c.json({ error: `The agent could not answer (${(e as Error).message.slice(0, 160)}).`, agentId: to }, 502);
    }
  });

  // Glas: podešavanje (vlasnik) i sinteza govora za jednog agenta
  app.put("/agents/voice", a.require("owner"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { provider?: string; key?: string | null; region?: string; model?: string };
    const db = getDb();
    const [row] = await db.select().from(settings).where(eq(settings.key, "agent_voice")).limit(1);
    const value: VoiceCfg = { ...((row?.value ?? {}) as VoiceCfg) };
    if (b.provider === "elevenlabs" || b.provider === "azure") value.provider = b.provider;
    if (typeof b.region === "string") value.region = b.region.trim().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40);
    if (typeof b.model === "string") value.model = b.model.trim().replace(/[^a-z0-9_.-]/gi, "").slice(0, 60) || undefined;
    if (b.key === null) delete value.key;
    else if (b.key) value.key = encryptSecret(b.key.trim());
    const save = () => db.insert(settings).values({ key: "agent_voice", value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    await save();
    try {
      let cfg = await voiceConfig(db);
      if (!cfg) return c.json({ ok: true, voice: "browser" });
      if (cfg.provider === "elevenlabs") {
        value.voices = await pickElevenVoices(cfg.key);
        await save();
        cfg = { ...cfg, voices: value.voices };
      }
      await synthesize(cfg, "scout", "Test.", "sr");
      return c.json({ ok: true, voice: cfg.provider });
    } catch (e) {
      return c.json({ error: `Saved, but the speech service did not accept it: ${(e as Error).message}.` }, 502);
    }
  });

  app.post("/agents/tts", a.require("viewer"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { agentId?: string; text?: string; lang?: string };
    const text = String(b.text ?? "").trim();
    if (!teamAgentDef(b.agentId ?? "") || !text) return c.json({ error: "Nothing to say." }, 400);
    const cfg = await voiceConfig(getDb());
    if (!cfg) return c.json({ error: "No speech service is set up.", code: "no_voice" }, 404);
    try {
      const audio = await synthesize(cfg, b.agentId as AgentId, text, b.lang === "sr" ? "sr" : "en");
      return c.body(new Uint8Array(audio), 200, { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=3600" });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 502);
    }
  });

  return app;
}
