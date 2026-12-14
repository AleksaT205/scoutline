import { Suspense, startTransition, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useDismiss } from "./lib/useDismiss";
import { ConfirmHost } from "./lib/confirm";
import { CommandPalette } from "./components/CommandPalette";
import { AgentsPage, AssistantPage, CampaignsPage, ClientsPage, ContactsPage, MeetingsPage, OutreachPage, CyclesPage, InboxPage, MyIssuesPage, OverviewPage, PipelinePage, ProjectPage, ProjectsPage, ReportsPage, RouterPage, SavedPage, SettingsPage, SourcesPage, TalentPage, TodayPage, warmUp } from "./pages";
import { BellRing, Moon, Plus, RefreshCw, Search, Sun } from "lucide-react";
import { useApiStatus, useLeads } from "./lib/api";
import { MobileNav, Sidebar } from "./components/Sidebar";
import { Kpis } from "./components/Kpis";
import { LEAD_TYPES, leadQueryToSearch } from "@radar/shared";
import { Filters, applyFilters, freshFilters, loadFilters, saveFilters, toLeadQuery, type FilterState, type LeadFacets } from "./components/Filters";
import { useCached } from "./lib/cache";
import { LeadsTable } from "./components/LeadsTable";
import { LeadDetail } from "./components/LeadDetail";
import { AddLeadDialog } from "./components/AddLeadDialog";
import { AlertsDialog } from "./components/AlertsDialog";
import { PortalPage } from "./components/PortalPage";
import { NotificationsBell } from "./components/NotificationsBell";
import { SharePage } from "./components/SharePage";
import { AcceptInvitePage, LoginPage, SetupPage } from "./components/AuthPages";
import { clearSession, getSessionToken, onlySpace, setSession, useSessionUser, type SessionUser } from "./lib/session";
import { API_URL } from "./lib/api";
import { teamFetch } from "./lib/team";
import { getHashParam, setHashParam } from "./lib/hashParams";
import type { UiLead } from "./data/demo";

type Theme = "light" | "dark";
const systemTheme = (): Theme => (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return (localStorage.getItem("theme") as Theme | null) ?? systemTheme();
    } catch {
      return systemTheme();
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* privatni režim — samo ne pamtimo */
    }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === "dark" ? "light" : "dark"))];
}

export type Page = "today" | "leads" | "saved" | "talent" | "contacts" | "outreach" | "meetings" | "agents" | "campaigns" | "router" | "sources" | "pipeline" | "overview" | "settings" | "team" | "issues" | "projects" | "project" | "clients" | "inbox" | "cycles" | "reports" | "assistant";
const PAGES: Page[] = ["today", "saved", "talent", "router", "sources", "pipeline", "contacts", "outreach", "meetings", "agents", "campaigns", "overview", "settings", "team"];
const readHash = () => window.location.hash;
function useHash(): string {
  const [hash, setHash] = useState(readHash);
  useEffect(() => {
    // Prelaz kao „transition“: stara stranica ostaje na ekranu dok nova nije spremna (bez treptanja skeletona)
    const on = () => startTransition(() => setHash(readHash()));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [hash]);
  return hash;
}
const pageOf = (hash: string): Page => {
  // Delivery (Faza 10)
  if (hash.startsWith("#/delivery/projects/")) return "project";
  if (hash.startsWith("#/delivery/clients")) return "clients";
  if (hash.startsWith("#/delivery/issues")) return "issues";
  if (hash.startsWith("#/delivery/inbox")) return "inbox";
  if (hash.startsWith("#/delivery/cycles")) return "cycles";
  if (hash.startsWith("#/delivery/reports")) return "reports";
  if (hash.startsWith("#/delivery/assistant")) return "assistant";
  if (hash.startsWith("#/delivery")) return "projects";
  if (hash === "" || hash === "#" || hash === "#/today") return "today"; // aplikacija bez adrese otvara Today; "#/" ostaje Leads
  return PAGES.find((p) => hash.startsWith(`#/${p}`)) ?? "leads";
};

/** Dok se deo stranice učitava (retko — delovi se skidaju unapred). */
function PageSkeleton() {
  return (
    <div className="animate-pulse space-y-3" aria-busy="true" aria-label="Loading">
      <div className="h-7 w-48 rounded-md bg-surface-2" />
      <div className="h-4 w-80 max-w-full rounded bg-surface-2" />
      <div className="grid gap-3 pt-2 sm:grid-cols-3">
        <div className="h-24 rounded-xl bg-surface-2" />
        <div className="h-24 rounded-xl bg-surface-2" />
        <div className="h-24 rounded-xl bg-surface-2" />
      </div>
      <div className="h-64 rounded-xl bg-surface-2" />
    </div>
  );
}

/** Ulaz u aplikaciju: javni linkovi (deljeni pregled, pozivnica), prijava, pa dashboard. */
export function App() {
  const hash = useHash();
  const user = useSessionUser();
  const [hasUsers, setHasUsers] = useState<boolean | null>(null);
  // Osveži podatke o nalogu (uloga, pristup) sa servera
  useEffect(() => {
    const token = getSessionToken();
    if (!token) return;
    fetch(`${API_URL}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { user?: SessionUser } | null) => {
        const cur = user;
        if (d?.user && (d.user.access !== cur?.access || d.user.role !== cur?.role || d.user.name !== cur?.name)) setSession(token, d.user);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    fetch(`${API_URL}/auth/state`)
      .then((r) => (r.ok ? r.json() : { hasUsers: false }))
      .then((d: { hasUsers: boolean }) => setHasUsers(d.hasUsers))
      .catch(() => setHasUsers(false));
  }, [user]);

  if (hash.startsWith("#/share/")) return <SharePage token={hash.slice("#/share/".length)} />;
  if (hash.startsWith("#/portal/")) return <PortalPage token={hash.slice("#/portal/".length)} />;
  if (hash.startsWith("#/invite/")) return <AcceptInvitePage token={hash.slice("#/invite/".length)} onDone={() => (window.location.hash = "#/")} />;
  if (hash.startsWith("#/setup")) return <SetupPage onDone={() => (window.location.hash = "#/")} />;
  if (hasUsers && !user?.id) return <LoginPage />;
  // Korisnik sa pristupom samo jednom delu aplikacije ide tamo
  const only = onlySpace(user);
  const delivery = ["issues", "projects", "project", "clients", "inbox", "cycles", "reports", "assistant"].includes(pageOf(hash));
  const salesOnlyPage = ["today", "leads", "saved", "talent", "pipeline", "sources", "overview", "router"].includes(pageOf(hash));
  if (only === "delivery" && salesOnlyPage) {
    window.location.hash = "#/delivery/issues";
    return null;
  }
  if (only === "sales" && delivery) {
    window.location.hash = "#/today";
    return null;
  }
  return <Dashboard page={pageOf(hash)} projectId={hash.startsWith("#/delivery/projects/") ? hash.slice("#/delivery/projects/".length).split(/[?/]/)[0] : undefined} needsSetup={hasUsers === false} />;
}

function Dashboard({ page, projectId, needsSetup }: { page: Page; projectId?: string; needsSetup: boolean }) {
  const user = useSessionUser();
  const [userMenu, setUserMenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  useDismiss(userMenuRef, userMenu, () => setUserMenu(false));
  const [theme, toggleTheme] = useTheme();
  const status = useApiStatus();
  const space = onlySpace(user);
  const api = useLeads(space !== "delivery");
  // Posle prvog prikaza: u pozadini skini ostale stranice i njihove podatke
  useEffect(() => {
    warmUp(space);
  }, [space]);
  const [menuOpen, setMenuOpen] = useState(false);
  // Meni na telefonu: zatvara se pri promeni stranice i na Escape
  useEffect(() => {
    setMenuOpen(false);
  }, [page]);
  useEffect(() => {
    if (!menuOpen) return;
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [menuOpen]);
  const [addOpen, setAddOpen] = useState(false);
  // ⌘K / Ctrl+K: pretraga i brze radnje
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  // „Add lead“ sa bilo koje stranice (npr. Sources) otvara prozor na mestu
  useEffect(() => {
    const open = () => setAddOpen(true);
    window.addEventListener("open-add-lead", open);
    return () => window.removeEventListener("open-add-lead", open);
  }, []);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [, forceTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => forceTick((t) => t + 1), 30_000); // osveži "Updated X ago"
    return () => clearInterval(id);
  }, []);
  const [filters, setFilters] = useState<FilterState>(() => loadFilters() ?? freshFilters());
  useEffect(() => saveFilters(filters), [filters]);
  const [selectedId, setSelectedId] = useState<string>();
  const [sheet, setSheet] = useState(false); // detalj leada na telefonu
  // ⌘K → lead: izaberi ga (na telefonu otvori detalj)
  useEffect(() => {
    const on = (e: Event) => {
      setSelectedId((e as CustomEvent<string>).detail);
      if (window.innerWidth < 1280) setSheet(true);
    };
    window.addEventListener("select-lead", on);
    return () => window.removeEventListener("select-lead", on);
  }, []);
  // Link #/?lead=<id> (klik na obaveštenje): zapamti koji lead treba otvoriti i skloni parametar iz adrese,
  // da isti link radi i drugi put
  const [wantLead, setWantLead] = useState<string | null>(null);
  useEffect(() => {
    const fromHash = () => {
      if (pageOf(window.location.hash) !== "leads") return;
      const id = getHashParam("lead");
      if (!id) return;
      setHashParam("lead", null);
      setWantLead(id);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  // Pravi leadovi iz API-ja; dok ih nema, prikazuju se primeri.
  // Bez probnih podataka: dok se učitava prikazuje se skeleton, a ne lažni brojevi
  const loading = api.leads === null;
  const allLeads = useMemo(() => api.leads ?? [], [api.leads]);
  // Kad se lista učita: otvori traženi lead; ako nije među učitanima (stariji ili slabije ocenjen), dovuci ga
  useEffect(() => {
    if (!wantLead || loading) return;
    setSelectedId(wantLead);
    if (window.innerWidth < 1280) setSheet(true);
    if (!allLeads.some((l) => l.id === wantLead))
      void teamFetch<{ lead: UiLead }>(`/leads/${wantLead}`)
        .then((d) => api.add(d.lead))
        .catch(() => undefined);
    setWantLead(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantLead, loading]);
  // Kucanje u pretrazi ostaje glatko: lista se preračuna odmah posle, bez kočenja unosa
  const deferredFilters = useDeferredValue(filters);
  // Server filtrira celu bazu (ne samo učitanih 1000); pretraga čeka da se prestane sa kucanjem
  const [typedQuery, setTypedQuery] = useState(filters.query);
  useEffect(() => {
    const t = setTimeout(() => setTypedQuery(filters.query), 300);
    return () => clearTimeout(t);
  }, [filters.query]);
  const serverQuery = useMemo(() => toLeadQuery({ ...deferredFilters, query: typedQuery }), [deferredFilters, typedQuery]);
  const onLeads = page === "leads" && space !== "delivery";
  const listed = useCached<{ items?: UiLead[] }>(onLeads ? `/leads?${leadQueryToSearch({ ...serverQuery, limit: 1000 })}` : null, { staleMs: 20_000, refreshMs: 60_000 });
  const facets = useCached<LeadFacets>(onLeads ? `/leads/facets?${leadQueryToSearch({ ...serverQuery, sort: undefined })}` : null, { staleMs: 20_000, refreshMs: 60_000 });
  const source = listed.data?.items ?? allLeads;
  const leads = useMemo(() => applyFilters(source, deferredFilters), [source, deferredFilters]);
  // Promena leada (status, beleška) odmah i u filtriranoj listi
  const updateLead = (lead: UiLead) => {
    api.update(lead);
    listed.setData((cur) => (cur?.items ? { ...cur, items: cur.items.map((x) => (x.id === lead.id ? lead : x)) } : cur));
  };
  const PAGE_SIZE = 50;
  const [pageNo, setPage] = useState(0);
  useEffect(() => setPage(0), [filters]); // novi filter/sort → prva strana
  const pages = Math.max(1, Math.ceil(leads.length / PAGE_SIZE));
  const pageLeads = useMemo(() => leads.slice(Math.min(pageNo, pages - 1) * PAGE_SIZE, (Math.min(pageNo, pages - 1) + 1) * PAGE_SIZE), [leads, pageNo, pages]);
  // Izabrani lead ostaje otvoren i kad ga filter više ne prikazuje (npr. posle „Won“ — da se vidi „Create project“)
  const selected = leads.find((l) => l.id === selectedId) ?? source.find((l) => l.id === selectedId) ?? allLeads.find((l) => l.id === selectedId) ?? pageLeads[0];

  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[240px_1fr]">
      <Sidebar status={status} open={menuOpen} onClose={() => setMenuOpen(false)} leadCount={loading ? undefined : (api.total ?? allLeads.length)} aiCostUsd={api.aiCostUsd} page={page} />

      <main className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/80 px-4 backdrop-blur-md sm:px-6">
          <div className="min-w-0 truncate text-[16px] font-semibold">
            {{ today: "Today", saved: "Saved", talent: "Talent", router: "AI Router", sources: "Sources", pipeline: "Pipeline", contacts: "Contacts", outreach: "Outreach", meetings: "Meetings", agents: "Agents", campaigns: "Campaigns", overview: "Overview", settings: "Settings", team: "Team", leads: "Leads", issues: "My tasks", projects: "Projects", project: "Project", clients: "Clients", inbox: "Inbox", cycles: "Cycles", reports: "Reports", assistant: "Assistant" }[page]}
          </div>
          <button
            onClick={() => setPaletteOpen(true)}
            className="ml-auto inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center gap-2 rounded-lg border border-line bg-surface text-[15px] text-faint hover:bg-surface-2 hover:text-fg sm:w-56 sm:justify-start sm:px-3"
            aria-label="Search (⌘K)"
            title="Search and commands (⌘K)"
          >
            <Search size={17} />
            <span className="hidden flex-1 text-left sm:inline">Search…</span>
            <kbd className="hidden rounded border border-line px-1 text-[12px] sm:inline">⌘K</kbd>
          </button>
          <button
            onClick={toggleTheme}
            className="hidden size-[40px] shrink-0 place-items-center rounded-lg border border-line bg-surface text-muted hover:bg-surface-2 hover:text-fg sm:grid"
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <NotificationsBell />
          <div className="relative" ref={userMenuRef}>
            <button
              onClick={() => setUserMenu((v) => !v)}
              aria-expanded={userMenu}
              className="grid size-[40px] place-items-center rounded-full border border-line-2 bg-gradient-to-br from-zinc-600 to-zinc-800 text-[13px] font-medium text-white"
              aria-label="Account menu"
            >
              {(user?.name ?? "Team").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
            </button>
            {userMenu && (
              <div className="absolute right-0 z-30 mt-2 w-56 rounded-xl border border-line bg-surface p-1.5 shadow-float">
                <div className="px-2.5 py-2">
                  <div className="text-[15px] font-medium">{user?.name ?? "Team password"}</div>
                  <div className="truncate text-[13px] text-muted">{user ? `${user.email} · ${user.role}` : "Not signed in"}</div>
                </div>
                <button
                  onClick={() => {
                    toggleTheme();
                    setUserMenu(false);
                  }}
                  className="block w-full rounded-md px-2.5 py-2 text-left text-[15px] text-muted hover:bg-surface-2 hover:text-fg sm:hidden"
                >
                  {theme === "dark" ? "Light mode" : "Dark mode"}
                </button>
                <a href="#/settings" onClick={() => setUserMenu(false)} className="block rounded-md px-2.5 py-1.5 text-[15px] text-muted hover:bg-surface-2 hover:text-fg">
                  Settings
                </a>
                {user && (
                  <button
                    onClick={() => {
                      clearSession();
                      setUserMenu(false);
                      window.location.hash = "#/";
                    }}
                    className="block w-full rounded-md px-2.5 py-1.5 text-left text-[15px] text-muted hover:bg-surface-2 hover:text-fg"
                  >
                    Sign out
                  </button>
                )}
              </div>
            )}
          </div>
        </header>

        <div className="mx-auto max-w-[1480px] px-4 pt-5 pb-[calc(96px+env(safe-area-inset-bottom))] sm:px-6 sm:pt-7 lg:pb-12">
          {needsSetup && (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-[15px] text-muted">
              <span className="rounded bg-accent px-1.5 py-px text-[12px] font-medium text-white">Setup</span>
              Create the owner account so your team can sign in with their own email and password.
              <a href="#/setup" className="font-medium text-accent">Create account →</a>
            </div>
          )}
          <Suspense fallback={<PageSkeleton />}>
          {page === "saved" ? (
            <SavedPage />
          ) : page === "talent" ? (
            <TalentPage />
          ) : page === "today" ? (
            <TodayPage leads={space === "delivery" ? [] : api.leads} />
          ) : page === "projects" ? (
            <ProjectsPage />
          ) : page === "project" && projectId ? (
            <ProjectPage key={projectId} id={projectId} />
          ) : page === "issues" ? (
            <MyIssuesPage />
          ) : page === "clients" ? (
            <ClientsPage />
          ) : page === "inbox" ? (
            <InboxPage />
          ) : page === "cycles" ? (
            <CyclesPage />
          ) : page === "reports" ? (
            !user || user.role === "owner" ? (
              <ReportsPage />
            ) : (
              <div className="rounded-xl border border-line bg-surface px-6 py-14 text-center">
                <div className="text-[18px] font-medium">Reports are for the workspace owner</div>
                <p className="mt-1 text-[15px] text-muted">Margins, costs and rates are visible only to the owner.</p>
              </div>
            )
          ) : page === "assistant" ? (
            <AssistantPage />
          ) : page === "settings" || page === "team" ? (
            <SettingsPage initialTab={page === "team" ? "team" : window.location.hash.startsWith("#/settings/integrations") ? "integrations" : "profile"} onOpenAlerts={() => setAlertsOpen(true)} />
          ) : page === "router" ? (
            <RouterPage />
          ) : page === "overview" ? (
            <OverviewPage />
          ) : page === "sources" ? (
            <SourcesPage />
          ) : page === "contacts" ? (
            <ContactsPage />
          ) : page === "outreach" ? (
            <OutreachPage />
          ) : page === "meetings" ? (
            <MeetingsPage />
          ) : page === "agents" ? (
            <AgentsPage />
          ) : page === "campaigns" ? (
            <CampaignsPage />
          ) : page === "pipeline" ? (
            <PipelinePage
              leads={allLeads}
              live={api.live}
              onUpdated={updateLead}
              onOpenLead={(id) => {
                setFilters(freshFilters({ types: new Set(LEAD_TYPES), minScore: 0, status: "all" }));
                setSelectedId(id);
                window.location.hash = "#/";
              }}
            />
          ) : (
          <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h1 className="sr-only">Leads</h1>
            <div className="ml-auto flex gap-2">
              <button
                onClick={api.reload}
                title={api.loadedAt ? `Updated ${Math.max(0, Math.round((Date.now() - api.loadedAt) / 60_000)) || "<1"} min ago` : undefined}
                className="grid size-[40px] place-items-center rounded-lg border border-line bg-surface text-muted hover:bg-surface-2 hover:text-fg"
                aria-label="Refresh leads"
              >
                <RefreshCw size={16} />
              </button>
              <button
                onClick={() => setAlertsOpen(true)}
                className="inline-flex h-[40px] items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[15px] font-medium hover:bg-surface-2"
              >
                <BellRing size={16} /> Alerts
              </button>
              <button
                onClick={() => setAddOpen(true)}
                className="inline-flex h-[40px] items-center gap-1.5 rounded-lg bg-fg px-3 text-[15px] font-medium text-bg hover:opacity-90"
              >
                <Plus size={16} /> Add lead
              </button>
            </div>
          </div>

          {!loading && allLeads.length === 0 && (
            <div className="mb-4 rounded-lg border border-line bg-surface px-3 py-2 text-[15px] text-muted">
              {api.live ? "No leads yet. Sources sync every 30–60 minutes." : "Can't reach the server. Retrying…"}
            </div>
          )}

          <Kpis leads={allLeads} loading={loading} />
          <Filters value={filters} onChange={setFilters} all={source} shown={leads.length} facets={facets.data} />

          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
            <div className="min-w-0">
            <LeadsTable
              leads={pageLeads}
              loading={loading}
              sort={{ by: filters.sortBy, dir: filters.sortDir }}
              onSort={(k) => setFilters({ ...filters, sortBy: k, sortDir: filters.sortBy === k ? (filters.sortDir === "desc" ? "asc" : "desc") : k === "source" ? "asc" : "desc" })}
              selectedId={selected?.id}
              onUpdated={api.live ? updateLead : undefined}
              onSelect={(id) => {
                setSelectedId(id);
                setSheet(true);
              }}
            />
            {!loading && leads.length > PAGE_SIZE && (
              <nav className="mt-3 flex flex-wrap items-center gap-2 text-[15px] text-muted" aria-label="Pagination">
                <span className="num">
                  {Math.min(pageNo, pages - 1) * PAGE_SIZE + 1}–{Math.min(leads.length, (Math.min(pageNo, pages - 1) + 1) * PAGE_SIZE)} of {leads.length}
                </span>
                <div className="ml-auto flex items-center gap-1">
                  <button disabled={pageNo === 0} onClick={() => (setPage((p) => Math.max(0, p - 1)), window.scrollTo({ top: 0, behavior: "smooth" }))} className="h-[34px] rounded-md border border-line bg-surface px-2.5 hover:bg-surface-2 disabled:opacity-40">
                    ← Prev
                  </button>
                  {Array.from({ length: pages }, (_, i) => i)
                    .filter((i) => i === 0 || i === pages - 1 || Math.abs(i - pageNo) <= 1)
                    .map((i, k, arr) => (
                      <span key={i} className="flex items-center gap-1">
                        {k > 0 && i - arr[k - 1]! > 1 && <span className="px-1 text-faint">…</span>}
                        <button onClick={() => (setPage(i), window.scrollTo({ top: 0, behavior: "smooth" }))} className={`num h-[34px] min-w-[34px] rounded-md px-2 ${i === pageNo ? "bg-fg font-medium text-bg" : "border border-line bg-surface hover:bg-surface-2"}`} aria-current={i === pageNo ? "page" : undefined}>
                          {i + 1}
                        </button>
                      </span>
                    ))}
                  <button disabled={pageNo >= pages - 1} onClick={() => (setPage((p) => Math.min(pages - 1, p + 1)), window.scrollTo({ top: 0, behavior: "smooth" }))} className="h-[34px] rounded-md border border-line bg-surface px-2.5 hover:bg-surface-2 disabled:opacity-40">
                    Next →
                  </button>
                </div>
              </nav>
            )}
            </div>
            {selected && (
              <div className="hidden xl:block">
                <LeadDetail lead={selected} live={api.live} onUpdated={updateLead} />
              </div>
            )}
          </div>
          {/* Telefon / tablet: detalj leada kao panel preko ekrana */}
          {selected && sheet && (
            <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] xl:hidden" onClick={() => setSheet(false)}>
              <div className="absolute inset-x-0 bottom-0 top-10 overflow-y-auto rounded-t-2xl border-t border-line bg-bg px-3 pb-8 pt-2 sm:inset-x-auto sm:right-0 sm:top-0 sm:w-[460px] sm:rounded-none sm:border-l sm:border-t-0" onClick={(e) => e.stopPropagation()}>
                <div className="sticky top-0 z-10 -mx-3 mb-2 flex items-center bg-bg/90 px-3 py-2 backdrop-blur">
                  <span className="mx-auto h-1 w-10 rounded-full bg-line-2 sm:hidden" />
                  <button onClick={() => setSheet(false)} className="absolute right-3 rounded-md px-2 py-1 text-[15px] text-muted hover:text-fg">
                    Close
                  </button>
                </div>
                <LeadDetail lead={selected} live={api.live} onUpdated={updateLead} />
              </div>
            </div>
          )}
          </>
          )}
          </Suspense>
        </div>
      </main>
      <MobileNav page={page} onMenu={() => setMenuOpen(true)} />
      <AlertsDialog open={alertsOpen} onClose={() => setAlertsOpen(false)} />
      <ConfirmHost />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onToggleTheme={toggleTheme} />
      <AddLeadDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(lead) => {
          api.add(lead);
          setFilters(freshFilters({ types: new Set(LEAD_TYPES), minScore: 0 }));
          setSelectedId(lead.id);
          setPage(0);
          if (page !== "leads") setSheet(true); // na drugoj stranici: ostani tu, lead se vidi na Leads
        }}
      />
    </div>
  );
}
