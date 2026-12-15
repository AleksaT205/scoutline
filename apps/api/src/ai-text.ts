import { tmpdir } from "node:os";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { claudeCodeTokenFor, type Db } from "@radar/db";
import { callFree } from "./assistant.js";

/**
 * Jedan tekstualni odgovor od AI-ja (CV, sažetak…): Claude preko Claude Code tokena (isto kao agenti i Delivery),
 * a bez tokena besplatni modeli. Bez alata, bez pristupa fajlovima.
 */
export async function aiText(db: Db, actorId: string | null, system: string, prompt: string, maxTokens = 1800, model = "claude-opus-5-5"): Promise<{ text: string; model: string }> {
  const auth = (await claudeCodeTokenFor(db, actorId)) ?? (process.env.AGENTS_LOCAL_CLAUDE === "1" ? { token: "", owner: "local" as const } : null);
  if (auth) {
    const env: Record<string, string | undefined> = { ...process.env, ...(auth.token ? { CLAUDE_CODE_OAUTH_TOKEN: auth.token } : {}) };
    delete env.ANTHROPIC_API_KEY;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 150_000);
    try {
      for await (const m of query({
        prompt,
        options: { model, systemPrompt: system, tools: [], permissionMode: "dontAsk", maxTurns: 1, settingSources: [], cwd: tmpdir(), env, abortController: abort },
      })) {
        if (m.type === "result" && m.subtype === "success" && m.result.trim()) return { text: m.result.trim(), model: Object.keys(m.modelUsage ?? {})[0] ?? "claude" };
      }
    } catch {
      /* pređi na besplatne modele */
    } finally {
      clearTimeout(timer);
    }
  }
  const out = await callFree("smart", system, [{ role: "user", content: prompt }], maxTokens);
  return { text: out.text.trim(), model: out.model };
}
