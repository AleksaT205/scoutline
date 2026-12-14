import { ArrowRight, CalendarClock, MessageSquareReply, Send, Sunrise } from "lucide-react";
import type { StandupFacts, StandupReport } from "@radar/shared";
import type { UiLead } from "../data/demo";
import { useCached } from "../lib/cache";
import { useSessionUser } from "../lib/session";
import { ScoreRing, flag } from "./ui";

/**
 * Početna stranica „Today“: prvo ono što čeka tebe (poruke, odgovori, podsetnici), pa najbolji novi leadovi i tim
 * agenata sa ulazom u jutarnji sastanak. Brojevi su isti kao na sastanku (GET /agents/today).
 */
const AGENT_COLOR: Record<string, string> = { scout: "bg-sky-500", qualifier: "bg-amber-500", writer: "bg-violet-500", inbox: "bg-emerald-500", meetings: "bg-rose-500", pm: "bg-slate-500" };

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Todo({ icon, tone, value, label, cta, href }: { icon: React.ReactNode; tone: string; value: number | undefined; label: string; cta: string; href: string }) {
  return (
    <a href={href} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-2 sm:flex-col sm:items-start sm:gap-1 sm:p-5">
      <span className={`grid size-11 shrink-0 place-items-center rounded-xl sm:mb-1 sm:size-10 ${tone}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[26px] leading-tight font-semibold tracking-tight tabular-nums sm:text-[30px]">{value ?? "–"}</span>
        <span className="block text-[15px] text-muted">{label}</span>
      </span>
      <span className="hidden items-center gap-1 text-[15px] font-medium text-accent sm:mt-2 sm:inline-flex">
        {cta} <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
      </span>
      <ArrowRight size={18} className="shrink-0 text-faint sm:hidden" aria-label={cta} />
    </a>
  );
}

export function TodayPage({ leads }: { leads: UiLead[] | null }) {
  const user = useSessionUser();
  const today = useCached<{ facts: StandupFacts; reports: StandupReport[] }>("/agents/today", { staleMs: 30_000, refreshMs: 60_000 });
  const f = today.data?.facts;
  const dayAgo = Date.now() - 86_400_000;
  // Samo prilike (firma i freelance) — oglasi za stalni posao ne ulaze (Faza 22)
  const open = (leads ?? []).filter((l) => l.status !== "hidden" && l.leadType !== "hiring_signal" && l.engagement !== "employment");
  const fresh = open.filter((l) => (l.createdAt ? Date.parse(l.createdAt) >= dayAgo : (l.postedMinutesAgo ?? 1e9) < 1440));
  const best = [...(fresh.length >= 3 ? fresh : open)].sort((a, b) => b.score - a.score).slice(0, 5);
  const first = user?.name?.split(" ")[0];
  const date = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="mx-auto max-w-[1120px] space-y-5">
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight sm:text-[28px]">
          {greeting()}
          {first ? `, ${first}` : ""}
        </h1>
        <p className="mt-0.5 text-[15px] text-muted">
          {date}
          {f ? ` · ${f.scout.newLeads.toLocaleString("en")} new leads since yesterday` : ""}
        </p>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
        <Todo icon={<Send size={18} />} tone="bg-accent-soft text-accent" value={f?.writer.draftsWaiting} label="messages wait for your approval" cta="Review and send" href="#/outreach" />
        <Todo icon={<MessageSquareReply size={18} />} tone="bg-success-soft text-success" value={f?.inbox.unhandled} label={f?.inbox.interested ? `new replies, ${f.inbox.interested} interested` : "new replies"} cta="Open replies" href="#/outreach?tab=replies" />
        <Todo icon={<CalendarClock size={18} />} tone="bg-warning/15 text-warning" value={f ? f.meetings.dueFollowUps + f.meetings.overdueFollowUps : undefined} label={f?.meetings.overdueFollowUps ? `follow-ups due, ${f.meetings.overdueFollowUps} overdue` : "follow-ups due today"} cta="See who" href="#/pipeline" />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="rounded-2xl border border-line bg-surface">
          <div className="flex items-center px-4 pt-4 pb-2 sm:px-5">
            <h2 className="text-[16px] font-semibold">Best new leads</h2>
            <a href="#/" className="ml-auto text-[15px] font-medium text-accent">
              All leads
            </a>
          </div>
          {!leads && <div className="m-4 h-40 animate-pulse rounded-xl bg-surface-2" />}
          <ul>
            {best.map((l) => (
              <li key={l.id}>
                <a href={`#/?lead=${l.id}`} className="flex items-center gap-3 border-t border-line px-4 py-3 hover:bg-surface-2 sm:px-5">
                  <ScoreRing score={l.score} size={40} stroke={3} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{l.title}</span>
                    <span className="block truncate text-[13px] text-muted">
                      {flag(l.country)} {l.company}
                    </span>
                  </span>
                  {l.budgetEur > 0 && <span className="num hidden shrink-0 text-[15px] text-muted sm:block">{l.budgetLabel}</span>}
                </a>
              </li>
            ))}
          </ul>
          {leads && !best.length && <p className="px-5 pb-5 text-[15px] text-muted">No new leads yet today.</p>}
        </section>

        <section className="flex flex-col rounded-2xl border border-line bg-surface">
          <div className="flex items-center px-4 pt-4 pb-1 sm:px-5">
            <h2 className="text-[16px] font-semibold">Your team</h2>
            <a href="#/agents" className="ml-auto text-[15px] font-medium text-accent">
              Agents
            </a>
          </div>
          <ul className="flex-1 space-y-3 px-4 py-3 sm:px-5">
            {(today.data?.reports ?? []).slice(0, 4).map((r) => (
              <li key={r.agentId} className="flex gap-3">
                <span className={`grid size-9 shrink-0 place-items-center rounded-full text-[14px] font-semibold text-white ${AGENT_COLOR[r.agentId] ?? "bg-slate-500"}`}>{r.name.slice(0, 1)}</span>
                <span className="min-w-0">
                  <span className="block font-medium">{r.name}</span>
                  <span className="line-clamp-2 text-[14px] text-muted">{r.text}</span>
                </span>
              </li>
            ))}
            {!today.data && <li className="h-32 animate-pulse rounded-xl bg-surface-2" />}
          </ul>
          <a href="#/agents?meeting=1" className="m-4 mt-1 flex items-center gap-3 rounded-xl bg-gradient-to-br from-accent to-[#a195ff] p-4 text-white sm:m-5 sm:mt-1">
            <Sunrise size={20} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Morning meeting</span>
              <span className="block text-[14px] opacity-85">All agents report, you answer by voice</span>
            </span>
            <span className="rounded-lg bg-white px-3 py-1.5 text-[15px] font-medium text-[#33279c]">Join</span>
          </a>
        </section>
      </div>
    </div>
  );
}
