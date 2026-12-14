import { AtSign, BarChart3, Bot, Target, CalendarCheck, Send, Building2, CircleDot, FolderKanban, Inbox, MessagesSquare, Kanban, LayoutGrid, RefreshCcw, Route, Rss, Search, Settings, Users, X } from "lucide-react";
import { useInboxCount } from "../lib/delivery";
import { onlySpace, useSessionUser } from "../lib/session";
import { useOrganization } from "../lib/org";
import type { ApiStatus } from "../lib/api";
import { prefetchHref } from "../pages";

// Meni je grupisan po tome šta radiš: prvo svakodnevni rad, pa planiranje, pa uvid
const prospecting = (leadCount: number | undefined) => [
  { group: "Find work", label: "Leads", icon: Search, count: leadCount, href: "#/", page: "leads" },
  { group: "Find work", label: "Pipeline", icon: Kanban, href: "#/pipeline", page: "pipeline" },
  { group: "Find work", label: "Contacts", icon: AtSign, href: "#/contacts", page: "contacts" },
  { group: "Find work", label: "Outreach", icon: Send, href: "#/outreach", page: "outreach" },
  { group: "Find work", label: "Meetings", icon: CalendarCheck, href: "#/meetings", page: "meetings" },
  { group: "Insights", label: "Campaigns", icon: Target, href: "#/campaigns", page: "campaigns" },
  { group: "Insights", label: "Overview", icon: LayoutGrid, href: "#/overview", page: "overview" },
  { group: "Insights", label: "Sources", icon: Rss, href: "#/sources", page: "sources" },
  { group: "AI Ops", label: "Agents", icon: Bot, href: "#/agents", page: "agents" },
  { group: "AI Ops", label: "AI Router", icon: Route, href: "#/router", page: "router" },
];
const delivery = [
  { group: "Work", label: "Projects", icon: FolderKanban, href: "#/delivery", page: "projects" },
  { group: "Work", label: "My tasks", icon: CircleDot, href: "#/delivery/issues", page: "issues" },
  { group: "Work", label: "Inbox", icon: Inbox, href: "#/delivery/inbox", page: "inbox" },
  { group: "Plan", label: "Clients", icon: Building2, href: "#/delivery/clients", page: "clients" },
  { group: "Plan", label: "Cycles", icon: RefreshCcw, href: "#/delivery/cycles", page: "cycles" },
  { group: "Insights", label: "Reports", icon: BarChart3, href: "#/delivery/reports", page: "reports" },
  { group: "Insights", label: "Assistant", icon: MessagesSquare, href: "#/delivery/assistant", page: "assistant" },
];
export const DELIVERY_PAGES = ["inbox", "issues", "projects", "project", "cycles", "clients", "reports", "assistant"];
const formatCost = (v?: number) => (v === undefined ? "—" : v > 0 && v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`);

const workspace = [
  { label: "Team", icon: Users, href: "#/team" },
  { label: "Settings", icon: Settings, href: "#/settings" },
];

function NavItem({ label, icon: Icon, count, active, href, soon }: { label: string; icon: typeof Search; count?: number; active?: boolean; href?: string; soon?: boolean }) {
  if (soon) {
    return (
      <span className="flex cursor-default items-center gap-2.5 rounded-md px-2 py-[7px] text-[13px] text-faint" title="Coming soon">
        <Icon size={16} strokeWidth={1.8} />
        {label}
        <span className="ml-auto text-[11px] uppercase tracking-wider">soon</span>
      </span>
    );
  }
  return (
    <a
      href={href}
      onMouseEnter={() => href && prefetchHref(href)}
      onFocus={() => href && prefetchHref(href)}
      onTouchStart={() => href && prefetchHref(href)}
      className={`flex items-center gap-2.5 rounded-md px-2 py-[7px] text-[13px] transition-colors ${
        active ? "bg-surface-2 text-fg ring-1 ring-line ring-inset" : "text-muted hover:bg-surface-2 hover:text-fg"
      }`}
    >
      <Icon size={16} strokeWidth={1.8} />
      {label}
      {count !== undefined && <span className={`num ml-auto text-[11px] ${active ? "text-accent" : "text-muted"}`}>{count}</span>}
    </a>
  );
}

function StatusCard({ status, aiCostUsd }: { status: ApiStatus; aiCostUsd?: number }) {
  const online = status.state === "online";
  const dot = online ? "bg-success" : status.state === "offline" ? "bg-danger" : "bg-faint";
  const title = online ? "All systems normal" : status.state === "offline" ? "Service unavailable" : "Checking status…";
  const detail = online
    ? `Response ${status.latencyMs} ms · checked just now`
    : status.state === "offline"
      ? "Reconnecting automatically"
      : "Connecting…";
  return (
    <div className="rounded-[10px] border border-line bg-surface p-3 text-xs text-muted">
      <div className="mb-1 flex items-center gap-2 font-medium text-fg">
        <span className={`size-[7px] rounded-full ${dot} ${online ? "shadow-[0_0_0_3px_var(--success-soft)]" : ""}`} />
        {title}
      </div>
      <div>{detail}</div>
    </div>
  );
}

export function Sidebar({ status, open, onClose, leadCount, aiCostUsd, page }: { status: ApiStatus; open: boolean; onClose: () => void; leadCount?: number; aiCostUsd?: number; page: string }) {
  const inbox = useInboxCount(DELIVERY_PAGES.includes(page));
  const user = useSessionUser();
  const only = onlySpace(user); // korisnik sa pristupom samo jednom delu nema prekidač
  const org = useOrganization();
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={onClose} />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col gap-5 overflow-y-auto border-r border-line bg-bg px-3 py-4 transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-2.5 px-2 font-semibold tracking-tight">
          {org?.logoUrl ? (
            <img src={org.logoUrl} alt="" className="size-[26px] shrink-0 rounded-lg object-cover" />
          ) : (
          <div className="grid size-[26px] place-items-center rounded-lg bg-gradient-to-br from-accent to-[#b4a9ff] shadow-[0_6px_18px_-6px_var(--accent)]">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
            </svg>
          </div>
          )}
          <span className="min-w-0 truncate">{org?.name || "Scoutline"}</span>
          {org?.name ? <span className="ml-auto text-[11px] font-normal text-faint max-lg:hidden">Scoutline</span> : <span className="ml-auto rounded border border-line px-1.5 text-[11px] font-normal text-faint">Beta</span>}
          <button className="-mr-1.5 ml-auto grid size-[34px] shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 lg:hidden" onClick={onClose} aria-label="Close menu">
            <X size={16} />
          </button>
        </div>
        {/* Prostor: prodaja (leadovi) ili isporuka (projekti) — kao timovi u Linear-u */}
        {!only && (
        <div className="grid grid-cols-2 rounded-lg border border-line bg-surface p-0.5 text-[13px] lg:text-[12px]" role="tablist" aria-label="Workspace area">
          {(
            [
              ["Sales", "#/", !DELIVERY_PAGES.includes(page)],
              ["Delivery", "#/delivery", DELIVERY_PAGES.includes(page)],
            ] as const
          ).map(([label, href, on]) => (
            <a key={label} href={href} onMouseEnter={() => prefetchHref(href)} onTouchStart={() => prefetchHref(href)} role="tab" aria-selected={on} className={`flex h-[34px] items-center justify-center rounded-md transition-colors lg:h-[28px] ${on ? "bg-surface-2 font-medium text-fg ring-1 ring-line ring-inset" : "text-muted hover:text-fg"}`}>
              {label}
            </a>
          ))}
        </div>
        )}
        {(() => {
          const inDelivery = DELIVERY_PAGES.includes(page);
          const items = inDelivery ? delivery.filter((i) => i.page !== "reports" || !user || user.role === "owner") : prospecting(leadCount);
          const groups = [...new Set(items.map((i) => i.group))];
          return groups.map((gname) => (
            <nav key={gname} className="flex flex-col gap-0.5">
              <div className="px-2 pb-1.5 text-[11px] uppercase tracking-wider text-faint">{gname}</div>
              {items
                .filter((i) => i.group === gname)
                .map((i) => (
                  <NavItem key={i.label} label={i.label} icon={i.icon} href={i.href} count={"count" in i ? (i.count as number | undefined) : i.page === "inbox" && inbox ? inbox : undefined} active={page === i.page || (i.page === "projects" && page === "project")} />
                ))}
            </nav>
          ));
        })()}
        <nav className="flex flex-col gap-0.5">
          <div className="px-2 pb-1.5 text-[11px] uppercase tracking-wider text-faint">Workspace</div>
          {workspace.map((i) => (
            <NavItem key={i.label} {...i} active={page === i.label.toLowerCase()} />
          ))}
        </nav>
        <div className="mt-auto">
          <StatusCard status={status} aiCostUsd={aiCostUsd} />
        </div>
      </aside>
    </>
  );
}
