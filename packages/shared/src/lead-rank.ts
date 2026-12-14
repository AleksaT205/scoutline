/**
 * „Najbolji leadovi u ovom trenutku“ — rangiranje koje koristi Scout (i jutarnji sastanak).
 * Ocena leada je osnova, a na nju utiče ono što se menja iz dana u dan: koliko je oglas svež, da li rok još traje,
 * da li je naveden budžet, da li već imamo kontakt i da li je lead već u obradi. Svaki poen ima razlog koji se vidi.
 */
export interface RankInput {
  score: number; // 0–100, ocena leada
  type: string | null; // tender | project | intent | hiring_signal
  status: string; // new | contacted | …
  budgetEur: number | null;
  postedAt: Date | string | null; // kad je oglas objavljen
  createdAt: Date | string; // kad smo ga mi videli
  deadline: Date | string | null;
  remoteOk?: boolean | null;
  hasContacts?: boolean;
  inCampaign?: boolean;
  /** Najbolje poklapanje sa nekim iz Talent (ime i ocena 0–100) */
  talent?: { name: string; score: number } | null;
}
export interface RankResult {
  points: number; // za redosled (veće = bolje)
  reasons: string[]; // kratko, za čoveka
  expired: boolean; // rok prošao — ne nudi se
}

const DAY = 86_400_000;
const ms = (d: Date | string | null | undefined) => (d ? (d instanceof Date ? d.getTime() : Date.parse(d)) : NaN);
const eur = (n: number) => (n >= 1000 ? `€${Math.round(n / 1000)}k` : `€${n}`);

export function rankLeadNow(l: RankInput, now = Date.now()): RankResult {
  const reasons: string[] = [];
  let p = l.score;
  // Svežina: po datumu objave; ako ga nema, po tome kad smo ga videli
  const seen = Number.isNaN(ms(l.postedAt)) ? ms(l.createdAt) : ms(l.postedAt);
  const ageDays = Math.max(0, (now - seen) / DAY);
  if (ageDays <= 1) (p += 10), reasons.push("posted today");
  else if (ageDays <= 3) (p += 7), reasons.push(`posted ${Math.round(ageDays)} days ago`);
  else if (ageDays <= 7) (p += 3), reasons.push(`posted ${Math.round(ageDays)} days ago`);
  else if (ageDays > 30) (p -= 12), reasons.push(`old: posted ${Math.round(ageDays)} days ago`);
  else if (ageDays > 14) (p -= 5), reasons.push(`posted ${Math.round(ageDays)} days ago`);
  // Rok
  const left = Number.isNaN(ms(l.deadline)) ? null : (ms(l.deadline) - now) / DAY;
  const expired = left !== null && left < 0;
  if (left !== null && !expired) {
    if (left < 3) (p -= 15), reasons.push(`deadline in ${Math.max(0, Math.round(left))} days — too tight`);
    else if (left < 7) (p -= 4), reasons.push(`deadline in ${Math.round(left)} days`);
    else if (left <= 30) (p += 4), reasons.push(`deadline in ${Math.round(left)} days`);
    else reasons.push(`deadline in ${Math.round(left)} days`);
  }
  // Budžet
  if (l.budgetEur && l.budgetEur > 0) {
    p += l.budgetEur >= 20_000 ? 6 : l.budgetEur >= 3_000 ? 4 : 2;
    reasons.push(`budget ${eur(l.budgetEur)}`);
  }
  if (l.type === "hiring_signal") (p -= 15), reasons.push("job ad, weak signal");
  if (l.remoteOk === true) p += 2;
  if (l.remoteOk === false) (p -= 10), reasons.push("not remote");
  if (l.hasContacts) (p += 4), reasons.push("contact found");
  if (l.inCampaign) (p += 5), reasons.push("fits an active campaign");
  if (l.talent && l.talent.score >= 75) (p += 6), reasons.push(`${l.talent.name} is a strong fit`);
  else if (l.talent && l.talent.score >= 55) (p += 3), reasons.push(`${l.talent.name} is a good fit`);
  if (l.status !== "new") (p -= 20), reasons.push(`already ${l.status}`);
  return { points: Math.round(p), reasons, expired };
}

/** Rang liste: istekli se izbacuju, najviše `perCompany` po firmi (da jedna firma ne zauzme vrh). */
export function rankLeadsNow<T extends RankInput & { company?: string | null }>(list: T[], opts: { now?: number; limit?: number; perCompany?: number } = {}): Array<{ lead: T; rank: RankResult }> {
  const { now = Date.now(), limit = 5, perCompany = 2 } = opts;
  const ranked = list
    .map((lead) => ({ lead, rank: rankLeadNow(lead, now) }))
    .filter((x) => !x.rank.expired)
    .sort((a, b) => b.rank.points - a.rank.points || b.lead.score - a.lead.score);
  const seen = new Map<string, number>();
  const out: typeof ranked = [];
  for (const x of ranked) {
    const key = (x.lead.company ?? "").trim().toLowerCase();
    if (key) {
      const n = seen.get(key) ?? 0;
      if (n >= perCompany) continue;
      seen.set(key, n + 1);
    }
    out.push(x);
    if (out.length >= limit) break;
  }
  return out;
}
