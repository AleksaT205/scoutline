/**
 * Talent: ljudi za koje tražimo posao. Poklapanje čoveka i leada je jednostavno i objašnjivo:
 * veštine koje se pominju u leadu, ista vrsta posla (kategorija) i dostupnost. Isto koriste stranica, server i agenti.
 */
export const TALENT_AVAILABILITY = ["available", "partly", "busy"] as const;
export type TalentAvailability = (typeof TALENT_AVAILABILITY)[number];
export const SENIORITIES = ["junior", "mid", "senior", "lead"] as const;

export interface TalentProfile {
  id: string;
  name: string;
  headline: string | null;
  seniority: string | null;
  skills: string[];
  categories: string[];
  languages: string[];
  location: string | null;
  rateEur: number | null;
  hoursPerWeek: number | null;
  availability: TalentAvailability;
  availableFrom: string | null;
  email: string | null;
  notes: string | null;
  hasCv: boolean;
  cvName: string | null;
  cvUpdatedAt: string | null;
  active: boolean;
  createdAt: string;
}

export interface TalentMatch {
  score: number; // 0–100
  skills: string[]; // veštine koje se pominju u leadu
  reasons: string[];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Veština kao reč: „node.js“ hvata i „Node“, „next.js“ i „Next“, „c#“ i „.net“ ostaju tačni. */
export function skillPattern(skill: string): RegExp | null {
  const s = skill.trim().toLowerCase();
  if (s.length < 2) return null;
  const variants = new Set([s]);
  if (s.endsWith(".js")) variants.add(s.slice(0, -3));
  if (s.endsWith("js") && !s.endsWith(".js") && s.length > 4) variants.add(`${s.slice(0, -2)}.js`);
  const alts = [...variants].map(esc).join("|");
  return new RegExp(`(^|[^a-z0-9+#])(${alts})(?=$|[^a-z0-9+#])`, "i");
}

const AVAIL: Record<TalentAvailability, [number, string]> = { available: [20, "Available now"], partly: [10, "Part-time available"], busy: [0, "Busy"] };

/** Koliko čovek odgovara leadu (tekst leada = naslov + opis, kategorija posla iz ocene). */
export function matchTalent(person: Pick<TalentProfile, "skills" | "categories" | "availability" | "availableFrom">, lead: { title: string; body?: string | null; category?: string | null }, now = Date.now()): TalentMatch {
  const text = `${lead.title}\n${(lead.body ?? "").slice(0, 6000)}`;
  const skills = [...new Set(person.skills.map((s) => s.trim()).filter(Boolean))].filter((s) => skillPattern(s)?.test(text));
  const inTitle = skills.filter((s) => skillPattern(s)?.test(lead.title)).length;
  let score = Math.min(50, skills.length * 10 + inTitle * 5);
  const reasons: string[] = [];
  if (skills.length) reasons.push(`Skills: ${skills.slice(0, 5).join(", ")}`);
  const sameKind = !!lead.category && person.categories.includes(lead.category);
  if (sameKind) {
    score += 25;
    reasons.push("Same kind of work");
  }
  const soon = person.availableFrom ? Date.parse(person.availableFrom) - now <= 14 * 86_400_000 : false;
  const [bonus, label] = person.availability === "busy" && soon ? [10, "Free within two weeks"] : AVAIL[person.availability];
  score += bonus;
  reasons.push(label);
  if (!skills.length && !sameKind) score = Math.min(score, 15); // bez veština i vrste posla nema poklapanja
  return { score: Math.max(0, Math.min(100, score)), skills, reasons };
}

/** Ocena rečima (procenat lako zavara): jako / dobro / moguće poklapanje. */
export function fitLabel(score: number): "Strong fit" | "Good fit" | "Possible fit" {
  return score >= 75 ? "Strong fit" : score >= 55 ? "Good fit" : "Possible fit";
}

/** Rang ljudi za lead: najbolji prvi; neaktivni i bez poklapanja se preskaču. */
export function rankTalent<P extends Pick<TalentProfile, "skills" | "categories" | "availability" | "availableFrom" | "active">>(people: P[], lead: { title: string; body?: string | null; category?: string | null }, min = 30): Array<{ person: P; match: TalentMatch }> {
  return people
    .filter((p) => p.active)
    .map((person) => ({ person, match: matchTalent(person, lead) }))
    .filter((x) => x.match.score >= min)
    .sort((a, b) => b.match.score - a.match.score);
}

/** Slobodan tekst („React, Node.js; TypeScript“) → lista veština bez duplikata. */
export function parseSkills(input: string | string[]): string[] {
  const list = Array.isArray(input) ? input : input.split(/[,;\n]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const s = raw.trim().replace(/\s+/g, " ").slice(0, 40);
    if (s.length < 2 || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  return out.slice(0, 40);
}

/** Prijava čoveka za posao (Faza 25). */
export const CANDIDATE_STATUSES = ["proposed", "cv_ready", "sent", "interview", "won", "rejected"] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];
export const CANDIDATE_LABEL: Record<CandidateStatus, string> = { proposed: "Proposed", cv_ready: "CV ready", sent: "Sent", interview: "Interview", won: "Won", rejected: "Rejected" };
/** Redosled napretka: priprema CV-ja ne vraća prijavu koja je već poslata ili dalje. */
export const candidateRank = (s: string) => Math.max(0, CANDIDATE_STATUSES.indexOf(s as CandidateStatus));
