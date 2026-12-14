import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Loader2, Plus, Search, Sparkles, Upload, UserRound, Wand2, X } from "lucide-react";
import { CANDIDATE_LABEL, SENIORITIES, SERVICE_CATEGORIES, fitLabel, parseSkills, type CandidateStatus, type TalentMatch, type TalentProfile } from "@radar/shared";
import { useCached } from "../lib/cache";
import { askConfirm } from "../lib/confirm";
import { canEdit, useSessionUser } from "../lib/session";
import { API_URL } from "../lib/api";
import { authHeaders, teamFetch } from "../lib/team";
import { Segmented, btnGhost, btnPrimary, btnSecondary, btnSm, field, input } from "../lib/ui";
import { CATEGORY_LABEL, ScoreRing, TypeBadge, flag } from "./ui";
import { CvModal, type CandidateRef, type TailoredCv } from "./CvModal";

/**
 * Talent: ljudi za koje tražimo posao (tim i saradnici). Profil (veštine, nivo, dostupnost, cena), CV,
 * leadovi koji im odgovaraju i CV-jevi prilagođeni leadovima. Agenti vide iste podatke i preporučuju ljude.
 */
export const TALENT_KEY = "/talent";
const AVAIL = { available: ["Available", "bg-success-soft text-success"], partly: ["Part-time", "bg-warning/15 text-warning"], busy: ["Busy", "bg-surface-2 text-muted"] } as const;
const AV_COLORS = ["bg-sky-500", "bg-violet-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-indigo-500", "bg-teal-500"];
const avColor = (name: string) => AV_COLORS[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % AV_COLORS.length]!;
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-semibold text-white ${avColor(name)}`} style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials(name)}
    </span>
  );
}
export function AvailabilityPill({ p }: { p: Pick<TalentProfile, "availability" | "availableFrom"> }) {
  const [label, cls] = AVAIL[p.availability];
  const from = p.availability === "busy" && p.availableFrom ? ` · free ${new Date(p.availableFrom).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "";
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium ${cls}`}>{label}{from}</span>;
}

type Filter = "all" | "available" | "busy";

export function TalentPage() {
  const user = useSessionUser();
  const editable = canEdit(user);
  const q = useCached<{ people: Array<TalentProfile & { applications?: { total: number; interview: number; won: number } }> }>(TALENT_KEY, { staleMs: 15_000 });
  const people = q.data?.people ?? null;
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | "new" | null>(null);
  const [firstTab, setFirstTab] = useState<Tab>("profile");
  const counts = useMemo(() => {
    const list = (people ?? []).filter((p) => p.active);
    return { all: list.length, available: list.filter((p) => p.availability !== "busy").length, busy: list.filter((p) => p.availability === "busy").length };
  }, [people]);
  const s = search.trim().toLowerCase();
  const list = (people ?? []).filter(
    (p) =>
      (filter === "all" || (filter === "available" ? p.active && p.availability !== "busy" : p.availability === "busy")) &&
      (!s || p.name.toLowerCase().includes(s) || (p.headline ?? "").toLowerCase().includes(s) || p.skills.some((k) => k.toLowerCase().includes(s))),
  );
  const reload = () => void q.reload();

  return (
    <div className="mx-auto max-w-[1200px]">
      <h1 className="sr-only">Talent</h1>
      <div className={`mb-4 flex-wrap items-center gap-2 ${people && !people.length ? "hidden" : "flex"}`}>
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            ["all", `All ${counts.all}`],
            ["available", `Available ${counts.available}`],
            ["busy", `Busy ${counts.busy}`],
          ]}
        />
        <label className="flex h-[40px] min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-faint focus-within:border-accent/55 sm:max-w-[320px]">
          <Search size={16} className="shrink-0" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or skill…" className="w-full min-w-0 bg-transparent text-[15px] text-fg outline-none placeholder:text-faint" aria-label="Search people" />
        </label>
        {editable && (
          <button className={`${btnPrimary} ml-auto`} onClick={() => setOpen("new")}>
            <Plus size={16} /> Add person
          </button>
        )}
      </div>

      {!people && <div className="h-64 animate-pulse rounded-xl bg-surface-2" aria-busy="true" />}
      {people && !people.length && (
        <div className="mx-auto max-w-[560px] rounded-2xl border border-dashed border-line bg-surface px-6 py-14 text-center">
          <span className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-accent-soft text-accent">
            <UserRound size={22} />
          </span>
          <h2 className="text-[18px] font-semibold">Add the people you find work for</h2>
          <p className="mt-1 text-[15px] text-muted">Skills, availability and a CV. Scoutline then shows which leads fit each person, and AI tailors their CV for a lead.</p>
          {editable && (
            <button className={`${btnPrimary} mt-4`} onClick={() => setOpen("new")}>
              <Plus size={16} /> Add person
            </button>
          )}
        </div>
      )}
      {people && people.length > 0 && (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <li key={p.id}>
              <button onClick={() => setOpen(p.id)} className={`flex h-full w-full flex-col rounded-xl border border-line bg-surface p-4 text-left transition-colors hover:border-line-2 hover:bg-surface-2/40 ${p.active ? "" : "opacity-60"}`}>
                <div className="flex items-start gap-3">
                  <Avatar name={p.name} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[16px] font-semibold">{p.name}</span>
                      {p.hasCv && <FileText size={14} className="shrink-0 text-faint" aria-label="Has a CV" />}
                    </div>
                    <div className="truncate text-[13px] text-muted">{[p.headline, p.seniority].filter(Boolean).join(" · ") || "No role yet"}</div>
                  </div>
                  <AvailabilityPill p={p} />
                </div>
                <div className="mt-3 flex min-h-[28px] flex-wrap gap-1.5">
                  {p.skills.slice(0, 6).map((k) => (
                    <span key={k} className="rounded-md bg-surface-2 px-2 py-0.5 text-[13px] text-muted">
                      {k}
                    </span>
                  ))}
                  {p.skills.length > 6 && <span className="px-1 py-0.5 text-[13px] text-faint">+{p.skills.length - 6}</span>}
                  {!p.skills.length && <span className="text-[13px] text-faint">No skills yet</span>}
                </div>
                <div className="mt-auto flex gap-3 pt-3 text-[13px] text-faint">
                  {p.rateEur ? <span>€{p.rateEur}/h</span> : null}
                  {p.hoursPerWeek ? <span>{p.hoursPerWeek} h/week</span> : null}
                  {p.location ? <span className="truncate">{p.location}</span> : null}
                  {!p.active && <span>Not looking now</span>}
                  {p.applications?.total ? (
                    <span className="ml-auto whitespace-nowrap text-muted">
                      {p.applications.total} {p.applications.total === 1 ? "application" : "applications"}
                      {p.applications.interview ? ` · ${p.applications.interview} interview` : ""}
                      {p.applications.won ? ` · ${p.applications.won} won` : ""}
                    </span>
                  ) : null}
                </div>
              </button>
            </li>
          ))}
          {!list.length && <li className="col-span-full rounded-xl border border-dashed border-line px-4 py-10 text-center text-[15px] text-muted">No one matches.</li>}
        </ul>
      )}
      {open && (
        <PersonPanel
          key={open}
          id={open === "new" ? null : open}
          initialTab={firstTab}
          editable={editable}
          onClose={() => (setOpen(null), setFirstTab("profile"))}
          onSaved={(id) => {
            reload();
            if (id) {
              setFirstTab("profile"); // novi čovek: CV je na vrhu profila
              setOpen(id);
            }
          }}
        />
      )}
    </div>
  );
}

type Tab = "profile" | "opportunities" | "applications";

function PersonPanel({ id, initialTab, editable, onClose, onSaved }: { id: string | null; initialTab: Tab; editable: boolean; onClose: () => void; onSaved: (id?: string) => void }) {
  const detail = useCached<{ person: TalentProfile; cvText: string }>(id ? `/talent/${id}` : null, { staleMs: 5_000 });
  const person = detail.data?.person ?? null;
  const [tab, setTab] = useState<Tab>(initialTab);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  const refresh = () => {
    void detail.reload();
    onSaved();
  };

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={person?.name ?? "New person"} className="fixed inset-x-0 bottom-0 top-8 z-50 flex flex-col rounded-t-2xl border-t border-line bg-surface shadow-float sm:inset-y-0 sm:left-auto sm:right-0 sm:top-0 sm:w-[600px] sm:rounded-none sm:border-l sm:border-t-0">
        <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
          {person ? <Avatar name={person.name} size={40} /> : <span className="grid size-10 place-items-center rounded-full bg-surface-2 text-muted"><UserRound size={18} /></span>}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[18px] font-semibold">{person?.name ?? (id ? "…" : "New person")}</div>
            {person && <div className="truncate text-[13px] text-muted">{[person.headline, person.seniority].filter(Boolean).join(" · ") || "Talent"}</div>}
          </div>
          {person && <AvailabilityPill p={person} />}
          <button className="-mr-2 grid size-[40px] place-items-center rounded-lg text-muted hover:bg-surface-2" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {id && (
          <div className="flex gap-1 overflow-x-auto border-b border-line px-4 py-2 [scrollbar-width:none]">
            {(
              [
                ["profile", "Profile"],
                ["opportunities", "Opportunities"],
                ["applications", "Applications"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`h-[36px] shrink-0 whitespace-nowrap rounded-md px-3 text-[15px] ${tab === k ? "bg-surface-2 font-medium text-fg ring-1 ring-line" : "text-muted hover:text-fg"}`}>
                {l}
              </button>
            ))}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {/* Profil i CV zajedno: CV (otpremanje, „Fill profile“) na vrhu, pa polja profila */}
          {id && tab === "profile" && person && <CvTab person={person} cvText={detail.data?.cvText ?? ""} editable={editable} onChanged={refresh} />}
          {(!id || tab === "profile") && (id && !person ? <Spinner /> : <ProfileForm person={person} editable={editable} onSaved={(p, created) => (created ? onSaved(p.id) : refresh())} onDeleted={() => (onSaved(), onClose())} />)}
          {id && tab === "opportunities" && person && <LeadsTab person={person} editable={editable} />}
          {id && tab === "applications" && person && <ApplicationsTab person={person} />}
        </div>
      </div>
    </>
  );
}

const Spinner = () => (
  <div className="grid place-items-center py-16">
    <Loader2 size={20} className="animate-spin text-muted" />
  </div>
);
const Label = ({ children }: { children: React.ReactNode }) => <div className="mb-1.5 text-[13px] font-medium text-muted">{children}</div>;

function ProfileForm({ person, editable, onSaved, onDeleted }: { person: TalentProfile | null; editable: boolean; onSaved: (p: TalentProfile, created: boolean) => void; onDeleted: () => void }) {
  const [f, setF] = useState(() => ({
    name: person?.name ?? "",
    headline: person?.headline ?? "",
    seniority: person?.seniority ?? "",
    availability: person?.availability ?? "available",
    availableFrom: person?.availableFrom?.slice(0, 10) ?? "",
    rateEur: person?.rateEur?.toString() ?? "",
    hoursPerWeek: person?.hoursPerWeek?.toString() ?? "",
    location: person?.location ?? "",
    email: person?.email ?? "",
    skills: person?.skills.join(", ") ?? "",
    languages: person?.languages.join(", ") ?? "",
    categories: new Set(person?.categories ?? []),
    notes: person?.notes ?? "",
    active: person?.active ?? true,
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const num = (v: string) => (v.trim() ? Math.max(0, Math.round(Number(v))) : null);
  const save = async () => {
    if (!f.name.trim()) return setErr("Name is required.");
    setBusy(true);
    setErr(null);
    const body = {
      name: f.name,
      headline: f.headline,
      seniority: f.seniority || null,
      availability: f.availability,
      availableFrom: f.availability === "busy" && f.availableFrom ? f.availableFrom : null,
      rateEur: num(f.rateEur),
      hoursPerWeek: num(f.hoursPerWeek),
      location: f.location,
      email: f.email,
      skills: parseSkills(f.skills),
      languages: parseSkills(f.languages),
      categories: [...f.categories],
      notes: f.notes,
      active: f.active,
    };
    try {
      const r = person ? await teamFetch<{ person: TalentProfile }>(`/talent/${person.id}`, { method: "PATCH", body: JSON.stringify(body) }) : await teamFetch<{ person: TalentProfile }>("/talent", { method: "POST", body: JSON.stringify(body) });
      onSaved(r.person, !person);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!person || !(await askConfirm({ title: `Delete ${person.name}?`, message: "Their profile, CV and tailored CVs are removed. This can't be undone.", confirmLabel: "Delete", danger: true }))) return;
    await teamFetch(`/talent/${person.id}`, { method: "DELETE" });
    onDeleted();
  };
  const skills = parseSkills(f.skills);
  const ro = !editable;

  return (
    <div className="space-y-4 px-5 py-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label>Name</Label>
          <input className={input} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ana Petrović" disabled={ro} autoFocus={!person} />
        </div>
        <div className="sm:col-span-2">
          <Label>Role</Label>
          <input className={input} value={f.headline} onChange={(e) => set({ headline: e.target.value })} placeholder="Senior React / Node developer" disabled={ro} />
        </div>
      </div>
      <div>
        <Label>Level</Label>
        <Segmented value={f.seniority || "none"} onChange={(v) => set({ seniority: v === "none" ? "" : v })} options={[["none", "—"], ...SENIORITIES.map((s) => [s, s[0]!.toUpperCase() + s.slice(1)] as const)]} />
      </div>
      <div>
        <Label>Availability</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={f.availability} onChange={(v) => set({ availability: v })} options={[["available", "Available"], ["partly", "Part-time"], ["busy", "Busy"]]} />
          {f.availability === "busy" && (
            <label className="flex items-center gap-2 text-[15px] text-muted">
              free from
              <input type="date" className={`${input} w-auto`} value={f.availableFrom} onChange={(e) => set({ availableFrom: e.target.value })} disabled={ro} />
            </label>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Rate (€ / hour)</Label>
          <input className={input} inputMode="numeric" value={f.rateEur} onChange={(e) => set({ rateEur: e.target.value.replace(/[^\d]/g, "") })} placeholder="45" disabled={ro} />
        </div>
        <div>
          <Label>Hours / week</Label>
          <input className={input} inputMode="numeric" value={f.hoursPerWeek} onChange={(e) => set({ hoursPerWeek: e.target.value.replace(/[^\d]/g, "") })} placeholder="40" disabled={ro} />
        </div>
        <div>
          <Label>Location</Label>
          <input className={input} value={f.location} onChange={(e) => set({ location: e.target.value })} placeholder="Belgrade, Serbia" disabled={ro} />
        </div>
        <div>
          <Label>Email</Label>
          <input className={input} type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} placeholder="ana@…" disabled={ro} />
        </div>
      </div>
      <div>
        <Label>Skills</Label>
        <input className={input} value={f.skills} onChange={(e) => set({ skills: e.target.value })} placeholder="React, Node.js, TypeScript, PostgreSQL" disabled={ro} />
        {skills.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {skills.map((k) => (
              <span key={k} className="rounded-md bg-surface-2 px-2 py-0.5 text-[13px] text-muted">
                {k}
              </span>
            ))}
          </div>
        )}
      </div>
      <div>
        <Label>Kind of work</Label>
        <div className="flex flex-wrap gap-1.5">
          {SERVICE_CATEGORIES.filter((c) => c !== "not_relevant").map((c) => {
            const on = f.categories.has(c);
            return (
              <button
                key={c}
                type="button"
                disabled={ro}
                aria-pressed={on}
                onClick={() => set({ categories: new Set(on ? [...f.categories].filter((x) => x !== c) : [...f.categories, c]) })}
                className={`h-[34px] rounded-md border px-2.5 text-[13px] transition-colors ${on ? "border-accent/55 bg-accent-soft font-medium text-fg" : "border-line bg-surface text-muted hover:bg-surface-2"}`}
              >
                {CATEGORY_LABEL[c]}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <Label>Languages</Label>
        <input className={input} value={f.languages} onChange={(e) => set({ languages: e.target.value })} placeholder="English, German, Serbian" disabled={ro} />
      </div>
      <div>
        <Label>Notes</Label>
        <textarea className={`${field} min-h-[80px] py-2`} value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Strong in fintech, prefers long projects…" disabled={ro} />
      </div>
      {person && (
        <label className="flex items-center gap-2 text-[15px] text-muted">
          <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={!f.active} onChange={(e) => set({ active: !e.target.checked })} disabled={ro} />
          Not looking for work now (hidden from matching)
        </label>
      )}
      {err && <p className="text-[15px] text-danger">{err}</p>}
      {editable && (
        <div className="sticky bottom-0 -mx-5 flex items-center gap-2 border-t border-line bg-surface px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {person && (
            <button className={btnGhost} onClick={remove}>
              Delete
            </button>
          )}
          <button className={`${btnPrimary} ml-auto`} onClick={save} disabled={busy}>
            {busy && <Loader2 size={16} className="animate-spin" />} {person ? "Save" : "Add person"}
          </button>
        </div>
      )}
    </div>
  );
}

function CvTab({ person, cvText, editable, onChanged }: { person: TalentProfile; cvText: string; editable: boolean; onChanged: () => void }) {
  const [text, setText] = useState(cvText);
  const [busy, setBusy] = useState<"upload" | "save" | "fill" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setText(cvText), [cvText]);
  const upload = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) return setMsg({ ok: false, text: "The CV is larger than 5 MB." });
    setBusy("upload");
    setMsg(null);
    try {
      const data = await new Promise<string>((ok, fail) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = () => fail(new Error("Couldn't read the file."));
        r.readAsDataURL(file);
      });
      const r = await teamFetch<{ cvText: string; readable: boolean }>(`/talent/${person.id}/cv`, { method: "PUT", body: JSON.stringify({ name: file.name, mime: file.type, data }) });
      setText(r.cvText);
      setMsg(r.readable ? { ok: true, text: "CV uploaded and read." } : { ok: false, text: "CV saved, but its text couldn't be read (a scanned PDF?). Paste the text below." });
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    setBusy("save");
    setMsg(null);
    try {
      await teamFetch(`/talent/${person.id}`, { method: "PATCH", body: JSON.stringify({ cvText: text }) });
      setMsg({ ok: true, text: "Saved." });
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const autofill = async () => {
    setBusy("fill");
    setMsg(null);
    try {
      const r = await teamFetch<{ filled: string[] }>(`/talent/${person.id}/autofill`, { method: "POST" });
      setMsg({ ok: true, text: r.filled.length ? `Filled from the CV: ${r.filled.join(", ")}.` : "The profile already has everything the CV says." });
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const download = async () => {
    const res = await fetch(`${API_URL}/talent/${person.id}/cv`, { headers: authHeaders() });
    if (!res.ok) return setMsg({ ok: false, text: "No CV file to download." });
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = person.cvName ?? "cv";
    a.click();
    URL.revokeObjectURL(url);
  };
  const dirty = text !== cvText;

  return (
    <div className="space-y-4 px-5 py-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line bg-bg p-4">
        <span className="grid size-10 place-items-center rounded-lg bg-surface-2 text-muted">
          <FileText size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium">{person.cvName ?? "No CV file yet"}</div>
          <div className="text-[13px] text-muted">{person.cvUpdatedAt ? `Updated ${new Date(person.cvUpdatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : "PDF, DOCX or TXT, up to 5 MB"}</div>
        </div>
        {person.cvName && (
          <button className={btnSm} onClick={download}>
            Download
          </button>
        )}
        {editable && (
          <>
            <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            <button className={btnSecondary} onClick={() => fileRef.current?.click()} disabled={!!busy}>
              {busy === "upload" ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} {person.cvName ? "Replace" : "Upload CV"}
            </button>
          </>
        )}
      </div>
      <div>
        <div className="mb-1.5 flex items-center gap-2">
          <span className="text-[13px] font-medium text-muted">CV text (what AI and agents read)</span>
          {editable && text.trim() && (
            <button className={`${btnSm} ml-auto`} onClick={autofill} disabled={!!busy || dirty} title={dirty ? "Save the text first" : "Fill empty profile fields from the CV"}>
              {busy === "fill" ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />} Fill profile
            </button>
          )}
        </div>
        <textarea className={`${field} min-h-[180px] py-2.5 leading-relaxed`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Upload a CV above, or paste its text here." disabled={!editable} />
      </div>
      {msg && <p className={`text-[15px] ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
      {editable && (
        <div className="flex justify-end">
          <button className={btnPrimary} onClick={save} disabled={!dirty || !!busy}>
            {busy === "save" && <Loader2 size={16} className="animate-spin" />} {dirty ? "Save text" : "Saved"}
          </button>
        </div>
      )}
    </div>
  );
}

type LeadHit = { id: string; title: string; company: string | null; country: string | null; score: number; budgetEur: number | null; leadType: string | null; match: TalentMatch };

function LeadsTab({ person, editable }: { person: TalentProfile; editable: boolean }) {
  const q = useCached<{ leads: LeadHit[] }>(`/talent/${person.id}/leads`, { staleMs: 30_000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<{ lead: LeadHit; cv: TailoredCv; candidate: CandidateRef } | null>(null);
  const prepare = async (l: LeadHit) => {
    setBusy(l.id);
    setErr(null);
    try {
      const r = await teamFetch<{ cv: TailoredCv; candidate: CandidateRef }>(`/leads/${l.id}/apply`, { method: "POST", body: JSON.stringify({ personId: person.id, lang: ["DE", "AT"].includes(l.country ?? "") ? "de" : "en" }) });
      setMade({ lead: l, ...r });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  if (!q.data) return <Spinner />;
  if (!q.data.leads.length)
    return <p className="px-5 py-10 text-center text-[15px] text-muted">{person.skills.length || person.categories.length ? "No open leads fit these skills right now." : "Add skills or kind of work in the profile to see matching leads."}</p>;
  return (
    <>
      <ul className="divide-y divide-line">
        {q.data.leads.map((l) => (
          <li key={l.id} className="flex items-start gap-3 px-5 py-3">
            <ScoreRing score={l.score} size={36} stroke={3} />
            <a href={`#/?lead=${l.id}`} className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <TypeBadge type={(l.leadType ?? undefined) as never} />
                <span className="truncate font-medium">{l.title}</span>
              </div>
              <div className="truncate text-[13px] text-muted">
                {flag(l.country)} {l.company ?? ""} · <span className="font-medium text-accent">{fitLabel(l.match.score)}</span> · {l.match.skills.slice(0, 4).join(", ") || l.match.reasons[0]}
              </div>
            </a>
            {editable && (
              <button className={btnSm} onClick={() => prepare(l)} disabled={!!busy} title="Write the CV and a cover message for this lead">
                {busy === l.id ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {busy === l.id ? "Writing…" : "Prepare"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {err && <p className="px-5 pb-4 text-[15px] text-danger">{err}</p>}
      {made && <CvModal personId={person.id} personName={person.name} leadId={made.lead.id} leadTitle={made.lead.title} existing={made.cv} candidate={made.candidate} onClose={() => setMade(null)} />}
    </>
  );
}

type Application = { id: string; leadId: string; status: CandidateStatus; message: string | null; updatedAt: string; title: string; company: string | null; country: string | null; leadType: string | null; engagement: string | null; cv: TailoredCv | null };

/** Za šta je čovek ponuđen (Faza 25): status prijave i CV za taj posao. */
function ApplicationsTab({ person }: { person: TalentProfile }) {
  const q = useCached<{ applications: Application[] }>(`/talent/${person.id}/applications`, { staleMs: 5_000 });
  const [open, setOpen] = useState<Application | null>(null);
  if (!q.data) return <Spinner />;
  if (!q.data.applications.length) return <p className="px-5 py-10 text-center text-[15px] text-muted">No applications yet. Press Prepare on a lead in Opportunities, or use Who goes in a lead.</p>;
  return (
    <>
      <ul className="divide-y divide-line">
        {q.data.applications.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-5 py-3">
            <span className="min-w-0 flex-1">
              <a href={`#/?lead=${a.leadId}`} className="flex min-w-0 items-center gap-1.5">
                <TypeBadge type={(a.leadType ?? undefined) as never} engagement={a.engagement} />
                <span className="truncate font-medium">{a.title}</span>
              </a>
              <span className="block truncate text-[13px] text-muted">
                {flag(a.country)} {a.company ?? ""} · {new Date(a.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-0.5 text-[12px] font-medium text-muted">{CANDIDATE_LABEL[a.status]}</span>
            {a.cv && (
              <button className={btnSm} onClick={() => setOpen(a)}>
                <FileText size={14} /> Open
              </button>
            )}
          </li>
        ))}
      </ul>
      {open?.cv && <CvModal personId={person.id} personName={person.name} leadId={open.leadId} leadTitle={open.title} existing={open.cv} candidate={{ id: open.id, status: open.status, message: open.message }} onClose={() => setOpen(null)} onChanged={() => void q.reload()} />}
    </>
  );
}
