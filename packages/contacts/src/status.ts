/** Statusi pretrage i poruke za korisnika (zajedničko za worker, API i web). */
export const MESSAGES: Record<string, string> = {
  pending: "Waiting to start…",
  running: "Searching…",
  needs_choice: "Several websites match this name. Choose one.",
  domain_busy: "Another search for this website is running; this one starts after it.",
  done: "Done.",
  time_limit: "Stopped at the time limit — partial result.",
  unreachable: "The website could not be opened and no other source had an address.",
  no_domain: "Nothing found for this name. Try the company’s website, e.g. company.com.",
  open_data_only: "No website — addresses from OpenStreetMap / Wikidata. Check that it is the right company.",
  invalid_domain: "This is not a public website.",
  interrupted: "The search stopped before it finished.",
  error: "The search failed.",
};

/** Vrednost izbora „nema sajta — koristi adrese iz otvorenih podataka“. */
export const NO_WEBSITE = "no-website";
export const DEPTHS = { quick: 20, normal: 40, thorough: 80 } as const;
export const BATCH_MAX_PAGES = 30;
export const BATCH_LIMIT = 100;
export const MAX_ACTIVE_PER_USER = 3;
/** Rok pretrage u sekundama; prikupljanje staje FINALIZE sekundi ranije da bi rezultat stigao da se sačuva. */
export const DEADLINE_SECONDS = 240;
export const FINALIZE_SECONDS = 25;

export interface SearchState {
  status: string;
  diagnostic: string | null;
}

export const isTerminal = (s: SearchState) => ["done", "blocked", "failed"].includes(s.status) || (s.status === "pending" && s.diagnostic === "needs_choice");

export function statusLabel(s: SearchState): string {
  if (s.status === "pending" && s.diagnostic === "needs_choice") return "Choose website";
  if (s.status === "done" && s.diagnostic === "time_limit") return "Done · time limit";
  if (s.status === "done" && s.diagnostic === "open_data_only") return "Done · no website";
  return { pending: "Pending", running: "Running", done: "Done", blocked: "Blocked", failed: "Failed" }[s.status] ?? s.status;
}

export const statusMessage = (s: SearchState) => MESSAGES[s.diagnostic ?? s.status] ?? MESSAGES.error!;
