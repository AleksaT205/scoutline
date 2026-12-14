import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, FileDown, Loader2, Sparkles, Trash2, X } from "lucide-react";
import { askConfirm } from "../lib/confirm";
import { teamFetch } from "../lib/team";
import { Segmented, btnGhost, btnPrimary, btnSecondary, field } from "../lib/ui";

/**
 * CV prilagođen jednom leadu: AI ga piše iz pravog CV-ja (bez izmišljanja), tim ga pregleda, ispravi i pošalje
 * (kopija u mejl ili PDF preko štampe pregledača).
 */
export type TailoredCv = { id: string; leadId: string | null; title: string | null; content: string; lang: string | null; createdBy?: string | null; createdAt: string };
type Lang = "en" | "de" | "sr";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Jednostavan markdown (naslovi, liste, podebljano) → HTML za štampu. */
export function cvHtml(md: string): string {
  const lines = esc(md).split("\n");
  const out: string[] = [];
  let list = false;
  for (const raw of lines) {
    const l = raw.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    const item = /^\s*[-*•]\s+(.*)$/.exec(l);
    if (item) {
      if (!list) out.push("<ul>");
      list = true;
      out.push(`<li>${item[1]}</li>`);
      continue;
    }
    if (list) out.push("</ul>");
    list = false;
    const h = /^(#{1,3})\s+(.*)$/.exec(l);
    if (h) out.push(`<h${h[1]!.length}>${h[2]}</h${h[1]!.length}>`);
    else if (l.trim()) out.push(`<p>${l}</p>`);
  }
  if (list) out.push("</ul>");
  return out.join("\n");
}

export function printCv(title: string, md: string) {
  const w = window.open("", "_blank", "width=900,height=1100");
  if (!w) return false;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { margin: 16mm }
    body { font: 11pt/1.5 "Helvetica Neue", Arial, sans-serif; color: #111; max-width: 760px; margin: 24px auto; padding: 0 16px }
    h1 { font-size: 20pt; margin: 0 0 6px } h2 { font-size: 12pt; text-transform: uppercase; letter-spacing: .06em; border-bottom: 1px solid #ddd; padding-bottom: 3px; margin: 18px 0 8px }
    h3 { font-size: 11pt; margin: 12px 0 4px } p { margin: 4px 0 } ul { margin: 4px 0 8px; padding-left: 18px } li { margin: 2px 0 }
  </style></head><body>${cvHtml(md)}<script>window.onload=()=>{window.print()}</script></body></html>`);
  w.document.close();
  return true;
}

/** Prijava (Faza 25): čovek ponuđen za lead, sa propratnom porukom. */
export type CandidateRef = { id: string; status: string; message: string | null };

export function CvModal({ personId, personName, leadId, leadTitle, existing, candidate, onClose, onChanged }: { personId: string; personName: string; leadId?: string | null; leadTitle?: string | null; existing?: TailoredCv | null; candidate?: CandidateRef | null; onClose: () => void; onChanged?: () => void }) {
  const [cv, setCv] = useState<TailoredCv | null>(existing ?? null);
  const [text, setText] = useState(existing?.content ?? "");
  const [cand, setCand] = useState<CandidateRef | null>(candidate ?? null);
  const [message, setMessage] = useState(candidate?.message ?? "");
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [lang, setLang] = useState<Lang>("en");
  const [busy, setBusy] = useState<"write" | "save" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = prev;
    };
  }, [busy, onClose]);

  const write = async () => {
    if (!leadId) return;
    setBusy("write");
    setErr(null);
    try {
      // CV i propratna poruka jednim pozivom (prijava za ovaj lead)
      const r = await teamFetch<{ cv: TailoredCv; candidate: CandidateRef }>(`/leads/${leadId}/apply`, { method: "POST", body: JSON.stringify({ personId, lang }) });
      setCv(r.cv);
      setText(r.cv.content);
      setCand(r.candidate);
      setMessage(r.candidate.message ?? "");
      onChanged?.();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    if (!cv) return;
    setBusy("save");
    setErr(null);
    try {
      if (text !== cv.content) {
        const r = await teamFetch<{ cv: TailoredCv }>(`/talent/cvs/${cv.id}`, { method: "PATCH", body: JSON.stringify({ content: text }) });
        setCv(r.cv);
      }
      if (cand && message !== (cand.message ?? "")) {
        const r = await teamFetch<{ candidate: CandidateRef }>(`/candidates/${cand.id}`, { method: "PATCH", body: JSON.stringify({ message }) });
        setCand(r.candidate);
      }
      onChanged?.();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!cv || !(await askConfirm({ title: "Delete this CV?", message: "The tailored version is removed. The person's own CV stays.", confirmLabel: "Delete", danger: true }))) return;
    await teamFetch(`/talent/cvs/${cv.id}`, { method: "DELETE" });
    onChanged?.();
    onClose();
  };
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const dirty = (!!cv && text !== cv.content) || (!!cand && message !== (cand.message ?? ""));
  const copyMsg = async () => {
    await navigator.clipboard.writeText(message);
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 1500);
  };
  const title = cv?.title ?? `${personName}${leadTitle ? ` — ${leadTitle}` : ""}`;

  // U body: detalj leada ima svoj sloj ispod zaglavlja, pa bi prozor inače ostao ispod njega
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={() => !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Tailored CV" className="flex max-h-[92dvh] w-full max-w-[760px] flex-col rounded-t-2xl border border-line bg-surface shadow-float sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="text-[18px] font-semibold">Tailored CV</div>
            <div className="truncate text-[13px] text-muted">{title}</div>
          </div>
          <button className="-mr-2 grid size-[40px] place-items-center rounded-lg text-muted hover:bg-surface-2" onClick={onClose} aria-label="Close" disabled={!!busy}>
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {!cv ? (
            <div className="py-4 text-center">
              <span className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-accent-soft text-accent">
                <Sparkles size={22} />
              </span>
              <p className="mx-auto max-w-[440px] text-[15px] text-muted">AI rewrites {personName}'s CV for this lead, with the most relevant skills and projects first and nothing invented, and writes a short cover message.</p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Segmented value={lang} onChange={setLang} options={[["en", "English"], ["de", "German"], ["sr", "Serbian"]]} />
                <button className={btnPrimary} onClick={write} disabled={!!busy || !leadId}>
                  {busy === "write" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} {busy === "write" ? "Writing…" : "Write CV"}
                </button>
              </div>
              {busy === "write" && <p className="mt-3 text-[13px] text-faint">This takes up to a minute.</p>}
            </div>
          ) : (
            <>
              {cand && (
                <div className="mb-4">
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="text-[13px] font-medium text-muted">Cover message</span>
                    <button className="ml-auto inline-flex items-center gap-1 text-[13px] text-accent" onClick={copyMsg} disabled={!message.trim()}>
                      {copiedMsg ? <Check size={13} /> : <Copy size={13} />} {copiedMsg ? "Copied" : "Copy message"}
                    </button>
                  </div>
                  <textarea value={message} onChange={(e) => setMessage(e.target.value)} className={`${field} min-h-[120px] py-2.5 font-[inherit] leading-relaxed`} aria-label="Cover message" placeholder="A short message to send with the CV." />
                </div>
              )}
              {cand && <div className="mb-1.5 text-[13px] font-medium text-muted">CV</div>}
              <textarea value={text} onChange={(e) => setText(e.target.value)} className={`${field} min-h-[48dvh] py-2.5 font-[inherit] leading-relaxed`} aria-label="CV text" />
            </>
          )}
          {err && <p className="mt-3 text-[15px] text-danger">{err}</p>}
        </div>

        {cv && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <button className={btnGhost} onClick={remove} aria-label="Delete this CV">
              <Trash2 size={16} />
            </button>
            <div className="ml-auto flex flex-wrap gap-2">
              <button className={btnSecondary} onClick={copy}>
                {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy"}
              </button>
              <button className={btnSecondary} onClick={() => !printCv(title, text) && setErr("Allow pop-ups for this site to save the PDF.")}>
                <FileDown size={16} /> PDF
              </button>
              <button className={btnPrimary} onClick={save} disabled={!dirty || !!busy}>
                {busy === "save" ? <Loader2 size={16} className="animate-spin" /> : null} {dirty ? "Save changes" : "Saved"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
