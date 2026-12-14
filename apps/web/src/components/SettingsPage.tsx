import { useCallback, useEffect, useState } from "react";
import { BellRing, Check, Copy, Link2, Loader2, Trash2, UserPlus } from "lucide-react";
import { getSessionUser, setSession, useSessionUser, type SessionUser } from "../lib/session";
import { teamFetch } from "../lib/team";
import { IntegrationsSettings } from "./IntegrationsSettings";
import { useHashParam } from "../lib/hashParams";
import { askConfirm } from "../lib/confirm";
import { OrganizationSettings } from "./OrganizationSettings";
import { input, Select } from "../lib/ui";
import { SystemSettings } from "./SystemSettings";
import { SetupSettings } from "./SetupSettings";
import { ScoringSettings } from "./ScoringSettings";
type Tab = "profile" | "organization" | "team" | "shares" | "alerts" | "integrations" | "system" | "setup" | "scoring";
interface Member { id: string; email: string; name: string; role: SessionUser["role"]; lastLoginAt: string | null }
interface Invite { id: string; email: string | null; role: string; expiresAt: string }
interface Share { id: string; label: string; minScore: number; expiresAt: string | null; lastViewedAt: string | null; createdAt: string }

const base = () => `${window.location.origin}${window.location.pathname}`;
const field = input;
const ROLE_HINT: Record<string, string> = { owner: "Everything, incl. team", member: "Work with leads, router, settings", viewer: "Read only" };

function CopyBox({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-lg border border-line bg-bg px-3 py-2">
      <code className="num min-w-0 flex-1 truncate text-[15px]">{value}</code>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
        className="inline-flex h-[34px] shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2 text-[13px] text-muted hover:text-fg"
      >
        {done ? <Check size={12} className="text-success" /> : <Copy size={12} />} {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      <div className="mb-4">
        <div className="text-[16px] font-medium">{title}</div>
        {sub && <div className="text-[15px] text-muted">{sub}</div>}
      </div>
      {children}
    </section>
  );
}

function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  return msg ? <div className={`mt-3 rounded-lg border px-3 py-2 text-[15px] ${msg.ok ? "border-success/40 bg-success-soft text-success" : "border-danger/40 bg-danger/10 text-danger"}`}>{msg.text}</div> : null;
}

function Profile() {
  const user = useSessionUser();
  const [name, setName] = useState(user?.name ?? "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!user?.id) return <Card title="Profile" sub="You're using the team password. Create the owner account to get a personal profile." children={null} />;
  return (
    <Card title="Profile" sub={`${user.email} · ${user.role}`}>
      <form
        className="max-w-md space-y-2.5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMsg(null);
          try {
            const res = await teamFetch<{ user: SessionUser; token: string }>("/auth/me", { method: "PATCH", body: JSON.stringify({ name, currentPassword: current, newPassword: next || undefined }) });
            setSession(res.token, res.user);
            setCurrent("");
            setNext("");
            setMsg({ ok: true, text: next ? "Saved. Other devices were signed out." : "Saved." });
          } catch (err) {
            setMsg({ ok: false, text: (err as Error).message });
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="block text-[13px] text-faint">Name</label>
        <input className={field} value={name} onChange={(e) => setName(e.target.value)} />
        <label className="block pt-2 text-[13px] text-faint">Change password (optional)</label>
        <input className={field} type="password" autoComplete="current-password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        <input className={field} type="password" autoComplete="new-password" placeholder="New password (min. 8)" value={next} onChange={(e) => setNext(e.target.value)} />
        <button disabled={busy} className="mt-1 inline-flex h-[40px] items-center gap-1.5 rounded-lg bg-fg px-4 text-[15px] font-medium text-bg disabled:opacity-40">
          {busy && <Loader2 size={13} className="animate-spin" />} Save
        </button>
        <Msg msg={msg} />
      </form>
    </Card>
  );
}

function Team() {
  const me = useSessionUser();
  const isOwner = me?.role === "owner";
  const [data, setData] = useState<{ users: Member[]; invites: Invite[] } | null>(null);
  const [role, setRole] = useState("member");
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [demo, setDemo] = useState<{ email: string; password: string } | null>(null);
  const hasDemo = !!data?.users.some((u) => u.email === "demo@scoutline.demo");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => teamFetch<{ users: Member[]; invites: Invite[] }>("/team").then(setData, (e) => setMsg({ ok: false, text: (e as Error).message })), []);
  useEffect(() => void load(), [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setMsg(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <div className="space-y-4">
      <Card title="Team members" sub="Everyone signs in with their own email and password.">
        <ul className="divide-y divide-line rounded-lg border border-line">
          {(data?.users ?? []).map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
              <div className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent">{u.name.slice(0, 2).toUpperCase()}</div>
              <div className={`min-w-0 flex-1 ${isOwner && u.id !== me?.id ? "basis-[calc(100%-6rem)] sm:basis-0" : ""}`}>
                <div className="text-[16px] font-medium">
                  {u.name} {u.id === me?.id && <span className="text-[13px] font-normal text-faint">(you)</span>}
                </div>
                <div className="truncate text-[13px] text-muted">{u.email}</div>
              </div>
              {isOwner && u.id !== me?.id ? (
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <Select value={u.role} onChange={(e) => act(() => teamFetch(`/team/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ role: e.target.value }) }))} className="h-[40px] w-[96px] shrink-0 rounded-lg border border-line bg-bg px-2 text-[13px] sm:h-[34px] sm:w-auto">
                    <option value="owner">Owner</option>
                    <option value="member">Member</option>
                    <option value="viewer">Viewer</option>
                  </Select>
                  {u.role !== "owner" && (
                    <Select
                      value={(u as { access?: string }).access ?? "all"}
                      onChange={(e) => act(() => teamFetch(`/team/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ access: e.target.value }) }))}
                      className="h-[40px] min-w-0 flex-1 rounded-lg border border-line bg-bg px-2 text-[13px] sm:h-[34px] sm:flex-none"
                      title="Which part of the app this person can use"
                      aria-label={`${u.name} access`}
                    >
                      <option value="all">Sales + Delivery</option>
                      <option value="sales">Sales only</option>
                      <option value="delivery">Delivery only</option>
                    </Select>
                  )}
                  <button onClick={async () => (await askConfirm(`Remove ${u.name} from the team?`)) && act(() => teamFetch(`/team/users/${u.id}`, { method: "DELETE" }))} className="grid size-[40px] shrink-0 place-items-center rounded-lg text-faint hover:bg-surface-2 hover:text-danger sm:size-[34px]" aria-label={`Remove ${u.name}`}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ) : (
                <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[13px] capitalize text-muted ring-1 ring-line ring-inset">{u.role}</span>
              )}
            </li>
          ))}
          {!data && <li className="px-3 py-3"><div className="h-4 animate-pulse rounded bg-surface-2" /></li>}
        </ul>
        <Msg msg={msg} />
      </Card>

      {isOwner && (
        <Card title="Demo login" sub="A ready account so someone can sign in and try everything — Sales and Delivery, as a Member (no Reports, team or integration settings, can't delete projects).">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                act(async () => {
                  if (hasDemo && !await askConfirm("Set a new demo password? Anyone signed in with the old one is signed out.")) return;
                  setDemo(await teamFetch<{ email: string; password: string }>("/team/demo", { method: "POST", body: "{}" }));
                })
              }
              className="inline-flex h-[40px] items-center gap-1.5 rounded-lg bg-fg px-3.5 text-[15px] font-medium text-bg"
            >
              <UserPlus size={14} /> {hasDemo ? "New demo password" : "Create demo login"}
            </button>
            {hasDemo && !demo && <span className="text-[15px] text-muted">Demo account exists. Remove it in the list above when you're done.</span>}
          </div>
          {demo && (
            <div className="mt-3 space-y-2">
              <div className="grid gap-2 sm:grid-cols-[110px_1fr] sm:items-center">
                <span className="text-[15px] text-muted">App</span>
                <CopyBox value={base()} />
                <span className="text-[15px] text-muted">Email</span>
                <CopyBox value={demo.email} />
                <span className="text-[15px] text-muted">Password</span>
                <CopyBox value={demo.password} />
              </div>
              <p className="text-[13px] text-faint">Shown once — copy it now. Tip: open Projects → “Sample project” to give the demo a started project.</p>
            </div>
          )}
        </Card>
      )}

      {isOwner && (
        <Card title="Invite a teammate" sub="Creates a one-time link valid for 7 days. Send it on Slack, email or Telegram.">
          <div className="flex flex-wrap gap-2">
            <input className={`${field} max-w-xs flex-1`} type="email" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Select value={role} onChange={(e) => setRole(e.target.value)} className="h-[40px] rounded-lg border border-line bg-bg px-2 text-[15px]" title={ROLE_HINT[role]}>
              <option value="member">Member — {ROLE_HINT.member}</option>
              <option value="viewer">Viewer — {ROLE_HINT.viewer}</option>
              <option value="owner">Owner — {ROLE_HINT.owner}</option>
            </Select>
            <button
              onClick={() =>
                act(async () => {
                  const res = await teamFetch<{ token: string }>("/team/invites", { method: "POST", body: JSON.stringify({ email, role }) });
                  setLink(`${base()}#/invite/${res.token}`);
                  setEmail("");
                })
              }
              className="inline-flex h-[40px] items-center gap-1.5 rounded-lg bg-fg px-3.5 text-[15px] font-medium text-bg"
            >
              <UserPlus size={14} /> Create invite link
            </button>
          </div>
          {link && (
            <div className="mt-3">
              <CopyBox value={link} />
              <p className="mt-1 text-[13px] text-faint">Shown once — copy it now.</p>
            </div>
          )}
          {!!data?.invites.length && (
            <ul className="mt-4 space-y-1 text-[15px] text-muted">
              {data.invites.map((i) => (
                <li key={i.id} className="flex items-center gap-2">
                  Pending: {i.email ?? "anyone with the link"} · {i.role} · expires {new Date(i.expiresAt).toLocaleDateString()}
                  <button onClick={() => act(() => teamFetch(`/team/invites/${i.id}`, { method: "DELETE" }))} className="text-faint hover:text-danger">
                    cancel
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}

function Shares() {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [label, setLabel] = useState("");
  const [minScore, setMinScore] = useState("60");
  const [days, setDays] = useState("30");
  const [link, setLink] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => teamFetch<{ shares: Share[] }>("/team/shares").then((d) => setShares(d.shares), (e) => setMsg({ ok: false, text: (e as Error).message })), []);
  useEffect(() => void load(), [load]);

  return (
    <Card title="View-only links" sub="Share leads with anyone — no account needed. They see scores and posts, not your notes, emails or pipeline.">
      <div className="flex flex-wrap items-center gap-2">
        <input className={`${field} max-w-[220px]`} placeholder="Label (e.g. For Marko)" value={label} onChange={(e) => setLabel(e.target.value)} />
        <label className="inline-flex items-center gap-1.5 text-[15px] text-muted">
          Min score
          <input className="h-[40px] w-16 rounded-lg border border-line bg-bg px-2 text-[15px]" type="number" min={0} max={100} value={minScore} onChange={(e) => setMinScore(e.target.value)} />
        </label>
        <Select value={days} onChange={(e) => setDays(e.target.value)} className="h-[40px] rounded-lg border border-line bg-bg px-2 text-[15px]">
          <option value="7">Expires in 7 days</option>
          <option value="30">Expires in 30 days</option>
          <option value="0">Never expires</option>
        </Select>
        <button
          onClick={async () => {
            setMsg(null);
            try {
              const res = await teamFetch<{ token: string }>("/team/shares", { method: "POST", body: JSON.stringify({ label, minScore: Number(minScore), days: Number(days) }) });
              setLink(`${base()}#/share/${res.token}`);
              setLabel("");
              await load();
            } catch (e) {
              setMsg({ ok: false, text: (e as Error).message });
            }
          }}
          className="inline-flex h-[40px] items-center gap-1.5 rounded-lg bg-fg px-3.5 text-[15px] font-medium text-bg"
        >
          <Link2 size={14} /> Create link
        </button>
      </div>
      {link && (
        <div className="mt-3">
          <CopyBox value={link} />
          <p className="mt-1 text-[13px] text-faint">Shown once — copy it now.</p>
        </div>
      )}
      <Msg msg={msg} />
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line text-[15px]">
        {(shares ?? []).map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{s.label}</div>
              <div className="text-[13px] text-muted">
                Score ≥ {s.minScore} · {s.expiresAt ? `expires ${new Date(s.expiresAt).toLocaleDateString()}` : "no expiry"} · {s.lastViewedAt ? `last viewed ${new Date(s.lastViewedAt).toLocaleDateString()}` : "not viewed yet"}
              </div>
            </div>
            <button
              onClick={async () => {
                if (!await askConfirm(`Revoke “${s.label}”? The link stops working immediately.`)) return;
                await teamFetch(`/team/shares/${s.id}`, { method: "DELETE" });
                await load();
              }}
              className="text-[15px] text-faint hover:text-danger"
            >
              Revoke
            </button>
          </li>
        ))}
        {shares?.length === 0 && <li className="px-3 py-4 text-center text-[15px] text-faint">No active links.</li>}
      </ul>
    </Card>
  );
}

export function SettingsPage({ initialTab = "profile", onOpenAlerts }: { initialTab?: Tab; onOpenAlerts: () => void }) {
  const [tab, setTab] = useHashParam<Tab>("tab", initialTab, ["profile", "organization", "team", "scoring", "integrations", "shares", "alerts", "system", "setup"]);
  useEffect(() => {
    if (initialTab !== "profile") setTab(initialTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);
  const role = getSessionUser()?.role;
  const tabs: Array<[Tab, string]> = [
    ...(role === "owner" ? ([["setup", "Setup"]] as Array<[Tab, string]>) : []),
    ["profile", "Profile"],
    ["organization", "Organization"],
    ["team", "Team"],
    ...(role === "viewer" ? [] : ([["scoring", "Scoring"]] as Array<[Tab, string]>)),
    ["integrations", "Integrations"],
    ["shares", "View-only links"],
    ["alerts", "Notifications"],
    ...(role === "owner" ? ([["system", "System"]] as Array<[Tab, string]>) : []),
  ];
  return (
    <>
      <h1 className="sr-only">Settings</h1>
      <div className="mb-4 flex max-w-full overflow-x-auto"><div className="inline-flex shrink-0 rounded-lg border border-line bg-surface p-0.5 text-[13px]">
        {tabs.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`h-[34px] whitespace-nowrap rounded-md px-3 ${tab === k ? "bg-surface-2 text-fg ring-1 ring-line" : "text-muted hover:text-fg"}`}>
            {label}
          </button>
        ))}
      </div>
      </div>
      <div className={tab === "system" || tab === "integrations" || tab === "setup" || tab === "scoring" ? "max-w-[980px]" : "max-w-[760px]"}>
      {tab === "profile" && <Profile />}
      {tab === "integrations" && <IntegrationsSettings />}
      {tab === "system" && role === "owner" && <SystemSettings />}
      {tab === "setup" && role === "owner" && <SetupSettings />}
      {tab === "organization" && <OrganizationSettings />}
      {tab === "scoring" && role !== "viewer" && <ScoringSettings />}
      {tab === "team" && (role === "viewer" ? <Card title="Team" sub="Only owners and members can see the team." children={null} /> : <Team />)}
      {tab === "shares" && (role === "viewer" ? <Card title="View-only links" sub="Viewers can't create links." children={null} /> : <Shares />)}
      {tab === "alerts" && (
        <Card title="Telegram notifications" sub="Choose which new leads are sent to Telegram.">
          <button onClick={onOpenAlerts} className="inline-flex h-[40px] items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[15px] font-medium hover:bg-surface-2">
            <BellRing size={14} /> Open alert settings
          </button>
        </Card>
      )}
      </div>
    </>
  );
}
