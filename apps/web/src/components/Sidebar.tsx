import { useState } from "react";
import {
  AtSign, BarChart3, Bookmark, Bot, Contact, Building2, CalendarCheck, ChevronDown, CircleDot, FolderKanban, Home, Inbox, Kanban, LayoutGrid, Menu, MessagesSquare, RefreshCcw, Route, Rss, Search, Send, Settings, Target, Users, X,
} from "lucide-react";
import { useCached } from "../lib/cache";
import { useInboxCount } from "../lib/delivery";
import { onlySpace, useSessionUser } from "../lib/session";
import { useOrganization } from "../lib/org";
import type { ApiStatus } from "../lib/api";
import { prefetchHref } from "../pages";
import { SAVED_KEY } from "../lib/saved";

/**
 * Meni: Sales (svakodnevni rad sa leadovima) i Delivery (projekti). Glavne stavke su uvek vidljive, retko korišćene
 * su pod „More“. Na telefonu je donja traka sa pet najvažnijih stranica, a „Menu“ otvara ceo meni.
 */
type Item = { label: string; icon: typeof Search; href: string; page: string; count?: number; quiet?: boolean };

const SALES: Item[] = [
  { label: "Today", icon: Home, href: "#/today", page: "today" },
  { label: "Leads", icon: Search, href: "#/", page: "leads" },
  { label: "Saved", icon: Bookmark, href: "#/saved", page: "saved" },
  { label: "Talent", icon: Contact, href: "#/talent", page: "talent" },
  { label: "Pipeline", icon: Kanban, href: "#/pipeline", page: "pipeline" },
  { label: "Outreach", icon: Send, href: "#/outreach", page: "outreach" },
  { label: "Meetings", icon: CalendarCheck, href: "#/meetings", page: "meetings" },
  { label: "Campaigns", icon: Target, href: "#/campaigns", page: "campaigns" },
  { label: "Agents", icon: Bot, href: "#/agents", page: "agents" },
];
const SALES_MORE: Item[] = [
  { label: "Contacts", icon: AtSign, href: "#/contacts", page: "contacts" },
  { label: "Overview", icon: LayoutGrid, href: "#/overview", page: "overview" },
  { label: "Sources", icon: Rss, href: "#/sources", page: "sources" },
  { label: "AI Router", icon: Route, href: "#/router", page: "router" },
];
const DELIVERY: Item[] = [
  { label: "Projects", icon: FolderKanban, href: "#/delivery", page: "projects" },
  { label: "My tasks", icon: CircleDot, href: "#/delivery/issues", page: "issues" },
  { label: "Inbox", icon: Inbox, href: "#/delivery/inbox", page: "inbox" },
  { label: "Clients", icon: Building2, href: "#/delivery/clients", page: "clients" },
  { label: "Cycles", icon: RefreshCcw, href: "#/delivery/cycles", page: "cycles" },
  { label: "Assistant", icon: MessagesSquare, href: "#/delivery/assistant", page: "assistant" },
];
const DELIVERY_MORE: Item[] = [{ label: "Reports", icon: BarChart3, href: "#/delivery/reports", page: "reports" }];
const WORKSPACE: Item[] = [
  { label: "Team", icon: Users, href: "#/team", page: "team" },
  { label: "Settings", icon: Settings, href: "#/settings", page: "settings" },
];
export const DELIVERY_PAGES = ["inbox", "issues", "projects", "project", "cycles", "clients", "reports", "assistant"];
const byPage = (list: Item[], page: string) => list.find((i) => i.page === page)!;
const isActive = (i: Item, page: string) => page === i.page || (i.page === "projects" && page === "project");

/** Broj sačuvanih leadova (meni). */
function useSavedCount(enabled: boolean) {
  const q = useCached<{ items?: unknown[] }>(enabled ? SAVED_KEY : null, { staleMs: 30_000, refreshMs: 120_000 });
  return q.data?.items?.length || undefined;
}

/** Poruke koje čekaju odobrenje (brojač na Outreach-u). */
function useDraftCount(enabled: boolean) {
  const q = useCached<{ counts?: { draft?: number } }>(enabled ? "/outreach/queue?status=draft" : null, { staleMs: 30_000, refreshMs: 60_000 });
  return q.data?.counts?.draft || undefined;
}

function NavItem({ item, active, onNavigate }: { item: Item; active: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <a
      href={item.href}
      onClick={onNavigate}
      onMouseEnter={() => prefetchHref(item.href)}
      onFocus={() => prefetchHref(item.href)}
      onTouchStart={() => prefetchHref(item.href)}
      aria-current={active ? "page" : undefined}
      className={`flex h-[42px] items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium transition-colors lg:h-[38px] ${active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg"}`}
    >
      <Icon size={18} strokeWidth={1.8} />
      {item.label}
      {item.count ? <span className={`num ml-auto grid h-[22px] min-w-[22px] place-items-center rounded-full px-1.5 text-[12px] font-medium ${item.quiet ? "text-faint" : "bg-accent text-white"}`}>{item.count}</span> : null}
    </a>
  );
}

function StatusDot({ status }: { status: ApiStatus }) {
  const online = status.state === "online";
  const label = online ? "All systems normal" : status.state === "offline" ? "Service unavailable — reconnecting" : "Connecting…";
  return (
    <div className="flex items-center gap-2 px-3 text-[13px] text-muted" title={online ? `Response ${status.latencyMs} ms` : undefined}>
      <span className={`size-2 rounded-full ${online ? "bg-success" : status.state === "offline" ? "bg-danger" : "bg-faint"}`} />
      {label}
    </div>
  );
}

export function Sidebar({ status, open, onClose, page }: { status: ApiStatus; open: boolean; onClose: () => void; leadCount?: number; aiCostUsd?: number; page: string }) {
  const user = useSessionUser();
  const only = onlySpace(user);
  const org = useOrganization();
  const inDelivery = only === "delivery" || (only !== "sales" && DELIVERY_PAGES.includes(page));
  const inboxCount = useInboxCount(inDelivery);
  const drafts = useDraftCount(!inDelivery);
  const saved = useSavedCount(!inDelivery);
  const main = inDelivery ? DELIVERY.map((i) => (i.page === "inbox" ? { ...i, count: inboxCount || undefined } : i)) : SALES.map((i) => (i.page === "outreach" ? { ...i, count: drafts } : i.page === "saved" ? { ...i, count: saved, quiet: true } : i));
  const more = inDelivery ? DELIVERY_MORE.filter((i) => i.page !== "reports" || !user || user.role === "owner") : SALES_MORE;
  const moreActive = more.some((i) => isActive(i, page));
  const [moreOpen, setMoreOpen] = useState(false);
  const showMore = moreOpen || moreActive;
  return (
    <>
      {open && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={onClose} />}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col gap-4 overflow-y-auto border-r border-line bg-surface px-3 pt-4 pb-[max(16px,env(safe-area-inset-bottom))] transition-transform lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-[240px] lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
        aria-label="Main menu"
      >
        <div className="flex items-center gap-2.5 px-2">
          <a href="#/today" onClick={onClose} className="flex min-w-0 items-center gap-2.5 font-semibold tracking-tight">
            {org?.logoUrl ? (
              <img src={org.logoUrl} alt="" className="size-[30px] shrink-0 rounded-[9px] object-cover" />
            ) : (
              <span className="grid size-[30px] shrink-0 place-items-center rounded-[9px] bg-gradient-to-br from-accent to-[#a195ff]">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                </svg>
              </span>
            )}
            <span className="truncate text-[16px]">{org?.name || "Scoutline"}</span>
          </a>
          <button className="-mr-1 ml-auto grid size-[40px] shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 lg:hidden" onClick={onClose} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        {!only && (
          <div className="grid grid-cols-2 rounded-[10px] bg-surface-2 p-1 text-[15px]" role="tablist" aria-label="Workspace area">
            {(
              [
                ["Sales", "#/today", !inDelivery],
                ["Delivery", "#/delivery", inDelivery],
              ] as const
            ).map(([label, href, on]) => (
              <a key={label} href={href} onClick={onClose} onMouseEnter={() => prefetchHref(href)} role="tab" aria-selected={on} className={`flex h-[36px] items-center justify-center rounded-lg font-medium transition-colors lg:h-[32px] ${on ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"}`}>
                {label}
              </a>
            ))}
          </div>
        )}

        <nav className="flex flex-col gap-0.5">
          {main.map((i) => (
            <NavItem key={i.page} item={i} active={isActive(i, page)} onNavigate={onClose} />
          ))}
          {more.length > 0 && (
            <>
              <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-expanded={showMore} className="flex h-[42px] items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium text-muted hover:bg-surface-2 hover:text-fg lg:h-[38px]">
                <ChevronDown size={18} strokeWidth={1.8} className={`transition-transform ${showMore ? "" : "-rotate-90"}`} />
                More
              </button>
              {showMore && more.map((i) => <NavItem key={i.page} item={i} active={isActive(i, page)} onNavigate={onClose} />)}
            </>
          )}
        </nav>

        <div className="mt-auto flex flex-col gap-0.5 border-t border-line pt-3">
          {WORKSPACE.map((i) => (
            <NavItem key={i.page} item={i} active={isActive(i, page)} onNavigate={onClose} />
          ))}
          <div className="pt-2">
            <StatusDot status={status} />
          </div>
        </div>
      </aside>
    </>
  );
}

/** Donja traka na telefonu: četiri najvažnije stranice dela u kome si + Menu (ceo meni). */
export function MobileNav({ page, onMenu }: { page: string; onMenu: () => void }) {
  const user = useSessionUser();
  const only = onlySpace(user);
  const inDelivery = only === "delivery" || (only !== "sales" && DELIVERY_PAGES.includes(page));
  const drafts = useDraftCount(!inDelivery);
  const inboxCount = useInboxCount(inDelivery);
  const items: Item[] = inDelivery
    ? [byPage(DELIVERY, "projects"), byPage(DELIVERY, "issues"), { ...byPage(DELIVERY, "inbox"), count: inboxCount || undefined }, byPage(DELIVERY, "assistant")]
    : [byPage(SALES, "today"), byPage(SALES, "leads"), { ...byPage(SALES, "outreach"), count: drafts }, byPage(SALES, "agents")];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface/95 px-1 pt-1.5 pb-[max(8px,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden" aria-label="Quick navigation">
      {items.map((i) => {
        const Icon = i.icon;
        const on = isActive(i, page);
        return (
          <a key={i.page} href={i.href} aria-current={on ? "page" : undefined} className={`relative flex h-[52px] flex-col items-center justify-center gap-1 rounded-lg text-[12px] font-medium ${on ? "text-accent" : "text-muted"}`}>
            <Icon size={22} strokeWidth={on ? 2.1 : 1.8} />
            {i.label}
            {i.count ? <span className="num absolute top-0.5 left-[55%] grid h-[17px] min-w-[17px] place-items-center rounded-full bg-danger px-1 text-[11px] text-white">{i.count}</span> : null}
          </a>
        );
      })}
      <button type="button" onClick={onMenu} className="flex h-[52px] flex-col items-center justify-center gap-1 rounded-lg text-[12px] font-medium text-muted" aria-label="Open menu">
        <Menu size={22} strokeWidth={1.8} />
        Menu
      </button>
    </nav>
  );
}
