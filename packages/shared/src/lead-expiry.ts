/**
 * Kad oglas više ne važi: rok je prošao, ili je bez roka i dovoljno star da je skoro sigurno zatvoren.
 * Takvi novi leadovi se sklanjaju iz liste (status hidden, sa razlogom) — worker to radi jednom dnevno.
 * Leadovi koje je tim sačuvao ili već obrađuje se ne diraju.
 */
export const EXPIRY_DAYS = { freelanceBoard: 14, project: 30, job: 30, intent: 45, tender: 60 } as const;
/** Izvori gde se poslovi zatvaraju za nekoliko dana (ponude stižu odmah). */
const FREELANCE_BOARDS = /^(freelancer|codeur|email-(upwork|pph|malt|freelancer|guru|contra))$/;
const DAY = 86_400_000;

export interface ExpiryInput {
  leadType: string | null; // tender | project | intent | hiring_signal
  source: string | null;
  deadline: Date | null;
  postedAt: Date | null;
  createdAt: Date;
}

/** Razlog zašto lead više ne važi, ili null ako još važi. */
export function expiryReason(l: ExpiryInput, now = Date.now()): string | null {
  if (l.deadline) return l.deadline.getTime() < now - DAY ? `Deadline passed on ${l.deadline.toISOString().slice(0, 10)}` : null;
  const age = Math.floor((now - (l.postedAt ?? l.createdAt).getTime()) / DAY);
  const limit = l.leadType === "tender" ? EXPIRY_DAYS.tender : l.leadType === "intent" ? EXPIRY_DAYS.intent : l.leadType === "hiring_signal" ? EXPIRY_DAYS.job : FREELANCE_BOARDS.test(l.source ?? "") ? EXPIRY_DAYS.freelanceBoard : EXPIRY_DAYS.project;
  return age > limit ? `Posted ${age} days ago with no deadline — most likely closed` : null;
}
