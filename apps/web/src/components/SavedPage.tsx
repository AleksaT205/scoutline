import { useEffect, useMemo, useState } from "react";
import { Bookmark, Bot, User } from "lucide-react";
import type { UiLead } from "../data/demo";
import { useCached } from "../lib/cache";
import { SAVED_KEY, savedByLabel, since } from "../lib/saved";
import { Segmented } from "../lib/ui";
import { LeadDetail } from "./LeadDetail";
import { ScoutPicksHistory } from "./ScoutPicks";
import { useHashParam } from "../lib/hashParams";
import { SaveButton } from "./SaveButton";
import { ScoreRing, TypeBadge, flag } from "./ui";

/**
 * Saved: leadovi sačuvani za kasnije — dugmetom Save ili od agenta (npr. posle jutarnjeg sastanka).
 * Levo lista (ko je sačuvao, kada i zašto), desno detalj leada; na telefonu detalj ide preko ekrana.
 */
type Who = "all" | "agents" | "people";

export function SavedPage() {
  const [view, setView] = useHashParam<"saved" | "picks">("tab", "saved", ["saved", "picks"]);
  return (
    <>
      <h1 className="sr-only">Saved</h1>
      <div className="mb-4">
        <Segmented value={view} onChange={setView} options={[["saved", "Saved"], ["picks", "Scout's picks"]]} />
      </div>
      {view === "picks" ? <ScoutPicksHistory /> : <SavedList />}
    </>
  );
}

function SavedList() {
  const q = useCached<{ items?: UiLead[] }>(SAVED_KEY, { staleMs: 15_000, refreshMs: 60_000 });
  const items = q.data?.items ?? null;
  const [who, setWho] = useState<Who>("all");
  const [selectedId, setSelectedId] = useState<string>();
  const [sheet, setSheet] = useState(false);
  const counts = useMemo(() => {
    const agents = (items ?? []).filter((l) => savedByLabel(l.savedBy).agent).length;
    return { all: items?.length ?? 0, agents, people: (items?.length ?? 0) - agents };
  }, [items]);
  const list = (items ?? []).filter((l) => who === "all" || (who === "agents") === savedByLabel(l.savedBy).agent);
  const selected = list.find((l) => l.id === selectedId) ?? list[0];
  const update = (lead: UiLead) => {
    q.setData((cur) => {
      const rest = cur?.items ?? [];
      return { ...cur, items: lead.savedAt ? rest.map((x) => (x.id === lead.id ? lead : x)) : rest.filter((x) => x.id !== lead.id) };
    });
    if (!lead.savedAt && lead.id === selectedId) setSheet(false);
  };
  useEffect(() => {
    if (!sheet) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [sheet]);

  if (!items) return <div className="h-64 animate-pulse rounded-xl bg-surface-2" aria-busy="true" />;
  if (!items.length)
    return (
      <div className="mx-auto max-w-[560px] rounded-2xl border border-dashed border-line bg-surface px-6 py-14 text-center">
        <span className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-accent-soft text-accent">
          <Bookmark size={22} />
        </span>
        <h2 className="text-[18px] font-semibold">Nothing saved yet</h2>
        <p className="mt-1 text-[15px] text-muted">
          Tap <Bookmark size={14} className="inline align-[-2px]" /> on a lead to keep it here. In the morning meeting you can also ask an agent: “save that lead”.
        </p>
        <a href="#/" className="mt-4 inline-flex h-[40px] items-center rounded-lg bg-fg px-4 text-[15px] font-medium text-bg">
          Go to leads
        </a>
      </div>
    );

  return (
    <>
      <div className="mb-4">
        <Segmented
          value={who}
          onChange={setWho}
          options={[
            ["all", `All ${counts.all}`],
            ["agents", `By agents ${counts.agents}`],
            ["people", `By people ${counts.people}`],
          ]}
        />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <ul className="space-y-2">
          {list.map((l) => {
            const by = savedByLabel(l.savedBy);
            const on = l.id === selected?.id;
            return (
              <li key={l.id} className="relative">
                <button
                  onClick={() => (setSelectedId(l.id), setSheet(true))}
                  className={`w-full rounded-xl border bg-surface p-3.5 pr-12 text-left transition-colors ${on ? "border-accent/60 xl:bg-accent-soft" : "border-line hover:bg-surface-2"}`}
                >
                  <div className="flex items-start gap-3">
                    <ScoreRing score={l.score} size={40} stroke={3} />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <TypeBadge type={l.leadType} engagement={l.engagement} />
                        <span className="truncate font-medium">{l.title}</span>
                      </div>
                      <div className="mt-0.5 truncate text-[13px] text-muted">
                        {flag(l.country)} {l.company}
                        {l.budgetEur > 0 ? ` · ${l.budgetLabel}` : ""}
                      </div>
                      <div className="mt-2 flex items-start gap-1.5 text-[13px] text-muted">
                        {by.agent ? <Bot size={14} className="mt-px shrink-0 text-accent" /> : <User size={14} className="mt-px shrink-0" />}
                        <span className="min-w-0">
                          <b className="font-medium text-fg">{by.name}</b> · {since(l.savedAt)}
                          {l.savedNote && <span className="text-muted"> — {l.savedNote}</span>}
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
                <SaveButton lead={l} onUpdated={update} icon className="absolute right-2 top-2.5" />
              </li>
            );
          })}
          {!list.length && <li className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-[15px] text-muted">Nothing saved {who === "agents" ? "by agents" : "by people"} yet.</li>}
        </ul>
        {selected && (
          <div className="hidden xl:block">
            <LeadDetail lead={selected} live onUpdated={update} />
          </div>
        )}
      </div>
      {selected && sheet && (
        <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] xl:hidden" onClick={() => setSheet(false)}>
          <div className="absolute inset-x-0 bottom-0 top-10 overflow-y-auto rounded-t-2xl border-t border-line bg-bg px-3 pb-8 pt-2 sm:inset-x-auto sm:right-0 sm:top-0 sm:w-[460px] sm:rounded-none sm:border-l sm:border-t-0" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 -mx-3 mb-2 flex items-center bg-bg/90 px-3 py-2 backdrop-blur">
              <span className="mx-auto h-1 w-10 rounded-full bg-line-2 sm:hidden" />
              <button onClick={() => setSheet(false)} className="absolute right-3 rounded-md px-2 py-1 text-[15px] text-muted hover:text-fg">
                Close
              </button>
            </div>
            <LeadDetail lead={selected} live onUpdated={update} />
          </div>
        </div>
      )}
    </>
  );
}
