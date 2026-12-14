import { leadQueryToSearch } from "@radar/shared";
import type { UiLead } from "../data/demo";
import { LEADS_KEY } from "./api";
import { load, mutate } from "./cache";
import { teamFetch } from "./team";

/** Lista sačuvanih leadova (stranica Saved, brojač u meniju): najnovije sačuvani prvi. */
export const SAVED_KEY = `/leads?${leadQueryToSearch({ status: "all", saved: true, sort: "saved", limit: 500 })}`;

/** Sačuvaj / skini lead sa liste Saved; vraća osvežen lead i osvežava listu. */
export async function setSaved(lead: UiLead, saved: boolean, note?: string): Promise<UiLead> {
  const r = await teamFetch<{ lead: UiLead }>(`/leads/${lead.id}/save`, saved ? { method: "PUT", body: JSON.stringify({ note: note ?? "" }) } : { method: "DELETE" });
  mutate<{ items?: UiLead[] }>(SAVED_KEY, (cur) => {
    const rest = (cur?.items ?? []).filter((x) => x.id !== lead.id);
    return { ...cur, items: saved ? [r.lead, ...rest] : rest };
  });
  mutate<{ items?: UiLead[] }>(LEADS_KEY, (cur) => (cur?.items ? { ...cur, items: cur.items.map((x) => (x.id === lead.id ? r.lead : x)) } : cur));
  void load(SAVED_KEY).catch(() => undefined);
  return r.lead;
}

/** „Scout (agent) for Ana“ → { name: "Scout", agent: true }. */
export function savedByLabel(by: string | null | undefined): { name: string; agent: boolean } {
  const m = by?.match(/^(.+?) \(agent\)/);
  return m ? { name: m[1]!, agent: true } : { name: by || "Someone", agent: false };
}

export function since(iso: string | null | undefined): string {
  if (!iso) return "";
  const min = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 60) return `${min}m ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}
