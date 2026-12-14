import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, RefreshCw, X } from "lucide-react";
import { COUNTRY_GROUPS, LEARN_MIN_OUTCOMES, RULE_LANGUAGES, SERVICE_CATEGORIES, WORK_FOR, type OutcomeBoost, type ScoringRules } from "@radar/shared";
import { useSessionUser } from "../lib/session";
import { teamFetch } from "../lib/team";
import { Card, btnPrimary, btnSecondary, input } from "../lib/ui";
import { countryName } from "./Filters";
import { CATEGORY_LABEL, WORK_FOR_META, flag } from "./ui";

/**
 * Settings → Scoring (Faza 23): šta tim radi i šta ne. Ocena leada = osnovna ocena + ova pravila.
 * „Preview“ pokazuje efekat bez izmena; „Save and rescore“ primenjuje pravila na otvorene leadove iz poslednjih 60 dana.
 */
type Move = { id: string; title: string; company: string | null; from: number; to: number; reasons: string[] };
type Preview = { considered: number; changed: number; above70: { before: number; after: number }; up: Move[]; down: Move[] };

/** Države za izbor (ISO), sortirane po imenu. */
const COUNTRIES = [...new Set([...COUNTRY_GROUPS.flatMap((g) => g.countries), "US", "CA", "GB", "IE", "CH", "NO", "IS", "AU", "NZ", "SG", "AE", "IL", "IN", "CN", "RU", "BY", "UA", "TR", "BR", "MX", "ZA", "NG", "EG", "PK", "BD", "PH", "VN", "ID", "MY", "TH", "JP", "KR", "HK", "TW", "SA", "QA", "KW", "AR", "CL", "CO", "PE", "UY"])]
  .map((c) => ({ code: c, name: countryName(c) }))
  .sort((a, b) => a.name.localeCompare(b.name));

function Chips({ items, onRemove, render = (x) => x, disabled }: { items: string[]; onRemove: (x: string) => void; render?: (x: string) => React.ReactNode; disabled: boolean }) {
  if (!items.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {items.map((x) => (
        <span key={x} className="inline-flex h-[30px] items-center gap-1 rounded-full bg-surface-2 pl-2.5 pr-1.5 text-[13px]">
          {render(x)}
          {!disabled && (
            <button type="button" onClick={() => onRemove(x)} className="grid size-5 place-items-center rounded-full text-muted hover:bg-line hover:text-fg" aria-label={`Remove ${x}`}>
              <X size={12} />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

/** Upis reči/izraza: Enter ili zarez dodaje. */
function TagInput({ value, onChange, placeholder, disabled }: { value: string[]; onChange: (v: string[]) => void; placeholder: string; disabled: boolean }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const parts = draft.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length) onChange([...new Set([...value, ...parts])]);
    setDraft("");
  };
  return (
    <div>
      {!disabled && (
        <input
          className={input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === ",") && (e.preventDefault(), add())}
          onBlur={add}
          placeholder={placeholder}
        />
      )}
      <Chips items={value} onRemove={(x) => onChange(value.filter((v) => v !== x))} disabled={disabled} />
      {disabled && !value.length && <p className="text-[15px] text-faint">None</p>}
    </div>
  );
}

/** Izbor država: pretraga po imenu + grupe (EU, DACH…). */
function CountryList({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled: boolean }) {
  const [q, setQ] = useState("");
  const hits = q.trim() ? COUNTRIES.filter((c) => !value.includes(c.code) && (c.name.toLowerCase().includes(q.toLowerCase()) || c.code === q.toUpperCase())).slice(0, 6) : [];
  return (
    <div>
      {!disabled && (
        <>
          <div className="relative">
            <input className={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a country…" />
            {hits.length > 0 && (
              <div className="absolute inset-x-0 z-20 mt-1 rounded-lg border border-line bg-surface p-1 shadow-float">
                {hits.map((c) => (
                  <button key={c.code} type="button" onClick={() => (onChange([...value, c.code]), setQ(""))} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[15px] hover:bg-surface-2">
                    <span>{flag(c.code)}</span> {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {COUNTRY_GROUPS.slice(0, 8).map((g) => (
              <button key={g.id} type="button" onClick={() => onChange([...new Set([...value, ...g.countries])])} className="h-[28px] rounded-md px-2 text-[13px] text-muted hover:bg-surface-2 hover:text-fg">
                + {g.label}
              </button>
            ))}
          </div>
        </>
      )}
      <Chips items={value} onRemove={(x) => onChange(value.filter((v) => v !== x))} render={(c) => `${flag(c)} ${countryName(c)}`} disabled={disabled} />
      {disabled && !value.length && <p className="text-[15px] text-faint">None</p>}
    </div>
  );
}

const Field = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <div>
    <div className="mb-1.5 flex items-baseline gap-2">
      <span className="text-[15px] font-medium">{title}</span>
      {hint && <span className="text-[13px] text-faint">{hint}</span>}
    </div>
    {children}
  </div>
);

function MoveList({ title, items, up }: { title: string; items: Move[]; up: boolean }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="mb-1 text-[13px] font-medium text-muted">{title}</div>
      <ul className="space-y-1">
        {items.map((m) => (
          <li key={m.id}>
            <a href={`#/?lead=${m.id}`} className="flex items-start gap-2 rounded-md px-1 py-1 hover:bg-surface-2">
              <span className={`num inline-flex shrink-0 items-center gap-0.5 text-[13px] font-medium ${up ? "text-success" : "text-danger"}`}>
                {up ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                {m.from}→{m.to}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px]">{m.title}</span>
                <span className="block truncate text-[13px] text-muted">{m.reasons.join(" · ")}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ScoringSettings() {
  const user = useSessionUser();
  const owner = !user || user.role === "owner";
  const [saved, setSaved] = useState<ScoringRules | null>(null);
  const [r, setR] = useState<ScoringRules | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"preview" | "save" | "rescore" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [learned, setLearned] = useState<OutcomeBoost | null>(null);
  const [learning, setLearning] = useState(false);
  useEffect(() => {
    void teamFetch<{ rules: ScoringRules; learned: OutcomeBoost | null }>("/settings/scoring").then((d) => (setSaved(d.rules), setR(d.rules), setLearned(d.learned)));
  }, []);
  const learnNow = async () => {
    setLearning(true);
    try {
      setLearned((await teamFetch<{ learned: OutcomeBoost }>("/settings/scoring/learn", { method: "POST" })).learned);
    } finally {
      setLearning(false);
    }
  };
  const dirty = useMemo(() => !!r && !!saved && JSON.stringify(r) !== JSON.stringify(saved), [r, saved]);
  useEffect(() => setPreview(null), [r]);
  if (!r) return <div className="h-64 animate-pulse rounded-xl bg-surface-2" aria-busy="true" />;
  const set = (p: Partial<ScoringRules>) => setR({ ...r, ...p });
  const ro = !owner;

  const runPreview = async () => {
    setBusy("preview");
    setMsg(null);
    try {
      setPreview(await teamFetch<Preview>("/settings/scoring/preview", { method: "POST", body: JSON.stringify(r) }));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const save = async (rescore: boolean) => {
    setBusy(rescore ? "rescore" : "save");
    setMsg(null);
    try {
      const d = await teamFetch<{ rules: ScoringRules }>("/settings/scoring", { method: "PUT", body: JSON.stringify(r) });
      setSaved(d.rules);
      setR(d.rules);
      if (rescore) {
        const x = await teamFetch<{ considered: number; changed: number }>("/settings/scoring/rescore", { method: "POST" });
        setMsg({ ok: true, text: `Saved. ${x.changed.toLocaleString("en")} of ${x.considered.toLocaleString("en")} open leads got a new score.` });
      } else setMsg({ ok: true, text: "Saved. New leads use these rules; press Save and rescore to apply them to open leads too." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4 pb-24">
      <Card title="What we look for">
        <div className="flex flex-wrap gap-1.5">
          {WORK_FOR.map((w) => {
            const on = r.wanted[w];
            return (
              <button key={w} type="button" disabled={ro} aria-pressed={on} title={WORK_FOR_META[w].hint} onClick={() => set({ wanted: { ...r.wanted, [w]: !on } })} className={`h-[36px] rounded-md border px-3 text-[15px] transition-colors ${on ? "border-accent/55 bg-accent-soft font-medium" : "border-line text-muted hover:bg-surface-2"}`}>
                {WORK_FOR_META[w].label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[13px] text-faint">What is switched off scores at most 30.</p>
      </Card>

      <Card title="Countries">
        <div className="grid gap-5 md:grid-cols-3">
          <Field title="Target" hint="+8">
            <CountryList value={r.targetCountries} onChange={(v) => set({ targetCountries: v })} disabled={ro} />
          </Field>
          <Field title="Only these" hint="others −15">
            <CountryList value={r.allowedCountries} onChange={(v) => set({ allowedCountries: v })} disabled={ro} />
          </Field>
          <Field title="Never" hint="score 0">
            <CountryList value={r.excludedCountries} onChange={(v) => set({ excludedCountries: v })} disabled={ro} />
          </Field>
        </div>
      </Card>

      <Card title="Budget" sub="Only when the lead states a budget; below the minimum −10.">
        <div className="grid grid-cols-2 gap-3 sm:max-w-[420px]">
          <Field title="Company work">
            <input className={input} inputMode="numeric" disabled={ro} value={r.minBudgetTeam || ""} placeholder="€ 0" onChange={(e) => set({ minBudgetTeam: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
          </Field>
          <Field title="Freelance">
            <input className={input} inputMode="numeric" disabled={ro} value={r.minBudgetFreelance || ""} placeholder="€ 0" onChange={(e) => set({ minBudgetFreelance: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
          </Field>
        </div>
      </Card>

      <Card title="Technologies">
        <div className="grid gap-5 md:grid-cols-2">
          <Field title="We work with" hint="+3 each, up to +10">
            <TagInput value={r.techWeDo} onChange={(v) => set({ techWeDo: v })} placeholder="React, Node.js, Flutter…" disabled={ro} />
          </Field>
          <Field title="We don't do" hint="−15 in the title, −8 in the text">
            <TagInput value={r.techWeAvoid} onChange={(v) => set({ techWeAvoid: v })} placeholder="SAP, Salesforce, .NET…" disabled={ro} />
          </Field>
        </div>
      </Card>

      <Card title="Kind of work" sub="Leads of other kinds −10. None selected = all kinds.">
        <div className="flex flex-wrap gap-1.5">
          {SERVICE_CATEGORIES.filter((c) => c !== "not_relevant").map((c) => {
            const on = r.categories.includes(c);
            return (
              <button key={c} type="button" disabled={ro} aria-pressed={on} onClick={() => set({ categories: on ? r.categories.filter((x) => x !== c) : [...r.categories, c] })} className={`h-[34px] rounded-md border px-2.5 text-[13px] ${on ? "border-accent/55 bg-accent-soft font-medium" : "border-line text-muted hover:bg-surface-2"}`}>
                {CATEGORY_LABEL[c]}
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Stop phrases" sub="A lead that says this scores at most 10.">
          <TagInput value={r.stopPhrases} onChange={(v) => set({ stopPhrases: v })} placeholder="on-site only, security clearance…" disabled={ro} />
        </Card>
        <Card title="Languages we work in" sub="A lead asking for fluent other languages −15. None = no check.">
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(RULE_LANGUAGES).map(([code, l]) => {
              const on = r.languages.includes(code);
              return (
                <button key={code} type="button" disabled={ro} aria-pressed={on} onClick={() => set({ languages: on ? r.languages.filter((x) => x !== code) : [...r.languages, code] })} className={`h-[34px] rounded-md border px-2.5 text-[13px] ${on ? "border-accent/55 bg-accent-soft font-medium" : "border-line text-muted hover:bg-surface-2"}`}>
                  {l.label}
                </button>
              );
            })}
          </div>
        </Card>
      </div>

      <Card
        title="What we learned"
        sub="Leads like the ones you win, meet or reply to move up; leads like the ones you drop move down. At most ±10, and only from groups with enough outcomes."
        actions={
          <button className={btnSecondary} onClick={learnNow} disabled={learning} title="Recompute from today's outcomes">
            {learning ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} Recompute
          </button>
        }
      >
        <label className="mb-3 flex items-center gap-2 text-[15px]">
          <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={r.learning} disabled={ro} onChange={(e) => set({ learning: e.target.checked })} />
          Use what we learned in scores
        </label>
        {!learned ? (
          <p className="text-[15px] text-muted">Nothing computed yet. It runs every day; press Recompute to do it now.</p>
        ) : learned.segments.length ? (
          <ul className="divide-y divide-line">
            {learned.segments.slice(0, 12).map((g) => (
              <li key={`${g.dimension}:${g.value}`} className="flex items-center gap-3 py-2">
                <span className={`num w-10 shrink-0 text-right text-[15px] font-semibold ${g.boost > 0 ? "text-success" : "text-danger"}`}>{g.boost > 0 ? `+${g.boost}` : `−${Math.abs(g.boost)}`}</span>
                <span className="min-w-0 flex-1 truncate text-[15px]">{g.label}</span>
                <span className="shrink-0 text-[13px] text-faint">{g.n} outcomes</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] text-muted">
            Not enough outcomes yet: a group needs {LEARN_MIN_OUTCOMES} (the largest has {learned.largest}). Every Won, Lost, reply, meeting, interview and “Not for us” counts — {learned.outcomes} so far.
          </p>
        )}
        {learned && <p className="mt-2 text-[13px] text-faint">Computed {new Date(learned.computedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · applies to new leads, and to open leads after Save and rescore.</p>}
      </Card>

      {preview && (
        <Card title="Preview" sub={`Open leads from the last 60 days: ${preview.considered.toLocaleString("en")}. Nothing has changed yet.`}>
          <div className="mb-3 text-[15px]">
            Leads at 70+: <b className="num">{preview.above70.before.toLocaleString("en")}</b> → <b className="num">{preview.above70.after.toLocaleString("en")}</b>
            <span className="text-muted"> · {preview.changed.toLocaleString("en")} change score</span>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <MoveList title="Biggest rises" items={preview.up} up />
            <MoveList title="Biggest drops" items={preview.down} up={false} />
          </div>
          {!preview.changed && <p className="text-[15px] text-muted">These rules don't change any open lead.</p>}
        </Card>
      )}

      <div className="sticky bottom-[calc(72px+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface/95 p-3 shadow-float backdrop-blur lg:bottom-4">
        {msg ? <span className={`min-w-0 flex-1 text-[15px] ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</span> : <span className="min-w-0 flex-1 text-[15px] text-muted">{ro ? "Only the owner can change scoring rules." : dirty ? "Unsaved changes" : "Saved"}</span>}
        <button className={btnSecondary} onClick={runPreview} disabled={!!busy}>
          {busy === "preview" && <Loader2 size={16} className="animate-spin" />} Preview
        </button>
        {owner && (
          <>
            <button className={btnSecondary} onClick={() => save(false)} disabled={!!busy || !dirty}>
              {busy === "save" && <Loader2 size={16} className="animate-spin" />} Save
            </button>
            <button className={btnPrimary} onClick={() => save(true)} disabled={!!busy}>
              {busy === "rescore" && <Loader2 size={16} className="animate-spin" />} Save and rescore
            </button>
          </>
        )}
      </div>
    </div>
  );
}
