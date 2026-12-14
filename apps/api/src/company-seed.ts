import { eq, sql } from "drizzle-orm";
import { settings, talentProfiles, type Db } from "@radar/db";
import { DEFAULT_SCORING_RULES, normalizeScoringRules } from "@radar/shared";
import { rescoreOpenLeads } from "./scoring-settings.js";

/**
 * Jednokratno podešavanje za Moonstruck (moonstruck.io): šta firma radi → pravila ocenjivanja, i dva čoveka u Talent.
 * Radi jednom (oznaka `company_seed` u podešavanjima), pa kasnije izmene tima ostaju netaknute.
 * Pravila se upisuju samo ako tim još nije uneo svoje tehnologije; ljudi samo ako ih po imenu još nema.
 */
const SEED_KEY = "company_seed";
const SEED_VERSION = "moonstruck-1";

// Sa sajta (blockchain, AI, infrastruktura, prototipovi) + ono što Aleksa i Veljko rade. Najviše 40 pojmova.
const TECH_WE_DO = [
  "React", "Next.js", "Angular", "TypeScript", "Tailwind", "Node.js", ".NET", "C#", "Python", "FastAPI", "PHP", "Java", "Rust",
  "PostgreSQL", "MySQL", "MongoDB", "Redis", "React Native", "Expo",
  "blockchain", "Web3", "smart contracts", "Solidity", "Solana", "Ethereum", "EVM", "DeFi", "DEX", "wallet", "tokenization", "dApp",
  "OpenAI", "LLM", "RAG", "AI agents", "Docker", "AWS", "CI/CD",
];

const PEOPLE: Array<typeof talentProfiles.$inferInsert> = [
  {
    name: "Aleksa",
    headline: "Full-stack & blockchain developer (React, Node.js, .NET, Solana / EVM, AI)",
    skills: ["React", "Angular", "Next.js", "TypeScript", "Tailwind", "Node.js", ".NET", "C#", "Python", "FastAPI", "PHP", "PostgreSQL", "MySQL", "MongoDB", "Redis", "React Native", "Expo", "Solana", "EVM", "ethers", "viem", "DEX", "Web3", "wallet", "OpenAI", "RAG", "LLM", "Docker", "AWS", "Git", "CI/CD"],
    categories: ["fullstack_app", "web_frontend", "backend_api", "mobile", "ai_integration", "blockchain", "devops_deploy"],
    languages: ["Serbian", "English"],
    location: "Belgrade, Serbia",
    notes: "Frontend: React, Angular, Next.js, TypeScript, Tailwind. Backend: Node.js, .NET (C#), Python (FastAPI), PHP. Databases: PostgreSQL, MySQL, MongoDB, Redis. Mobile: React Native (Expo). Blockchain: Solana, EVM (ethers, viem), DEX integrations, crypto wallets. AI: OpenAI, RAG, LLM integrations. DevOps: Docker, AWS, Git, CI/CD.",
  },
  {
    name: "Veljko",
    headline: "Full-stack developer (React, Java, .NET, EVM, AI integrations)",
    skills: ["React", "Tailwind", "Java", ".NET", "PostgreSQL", "React Native", "Expo", "EVM", "ethers", "viem", "Web3", "wallet", "OpenAI", "LLM", "Docker", "Git", "CI/CD"],
    categories: ["fullstack_app", "web_frontend", "backend_api", "mobile", "ai_integration", "blockchain"],
    languages: ["Serbian", "English"],
    location: "Belgrade, Serbia",
    notes: "Frontend: React, Tailwind. Backend: Java, .NET. Databases: PostgreSQL. Mobile: React Native (Expo). Blockchain: EVM (ethers, viem), crypto wallets. AI: OpenAI, LLM integrations. DevOps: Docker, Git, CI/CD.",
  },
];

/** Drugi korak (kad je dodata vrsta posla „blockchain“): ljudi sa Web3 veštinama je dobijaju, jednom. */
async function ensureBlockchainCategory(db: Db): Promise<void> {
  const key = "company_seed_blockchain";
  const [done] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  if (done) return;
  await db.execute(sql`update ${talentProfiles} set categories = categories || '["blockchain"]'::jsonb
    where not categories @> '["blockchain"]'::jsonb and exists (select 1 from jsonb_array_elements_text(skills) s where lower(s) in ('web3','evm','solana','solidity','ethers','viem','blockchain','smart contracts'))`);
  // Postojeći leadovi čiji naslov jasno govori da je blockchain posao dobijaju novu vrstu posla
  await db.execute(sql`update leads l set category = 'blockchain' from raw_items r
    where r.id = l.raw_item_id and l.category is distinct from 'blockchain' and l.category is distinct from 'not_relevant'
      and r.title ~* '\\m(blockchain|web3|smart contracts?|solidity|solana|ethereum|defi|dapps?|tokeni[sz]ation)\\M'`);
  await db.insert(settings).values({ key, value: { at: new Date().toISOString() } }).onConflictDoNothing();
}

export async function ensureCompanyProfile(db: Db): Promise<void> {
  await ensureCompanyBase(db);
  await ensureBlockchainCategory(db);
}

async function ensureCompanyBase(db: Db): Promise<void> {
  const [done] = await db.select().from(settings).where(eq(settings.key, SEED_KEY)).limit(1);
  if (done) return;

  const [row] = await db.select().from(settings).where(eq(settings.key, "scoring_rules")).limit(1);
  const current = normalizeScoringRules(row?.value);
  let rulesSet = false;
  if (!current.techWeDo.length) {
    const value = normalizeScoringRules({ ...DEFAULT_SCORING_RULES, ...current, techWeDo: TECH_WE_DO });
    await db.insert(settings).values({ key: "scoring_rules", value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    rulesSet = true;
  }

  let added = 0;
  for (const p of PEOPLE) {
    const [has] = await db.select({ id: talentProfiles.id }).from(talentProfiles).where(sql`lower(${talentProfiles.name}) like ${p.name.toLowerCase() + "%"}`).limit(1);
    if (has) continue;
    await db.insert(talentProfiles).values({ ...p, createdBy: "setup" });
    added++;
  }

  await db.insert(settings).values({ key: SEED_KEY, value: { version: SEED_VERSION, at: new Date().toISOString() } }).onConflictDoNothing();
  const rescored = rulesSet ? await rescoreOpenLeads(db) : null;
  console.log(`[setup] company profile: rules ${rulesSet ? "set" : "kept"}, people added ${added}${rescored ? `, rescored ${rescored.changed} of ${rescored.considered}` : ""}`);
}
