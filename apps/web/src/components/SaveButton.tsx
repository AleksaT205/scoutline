import { useState } from "react";
import { Bookmark, Loader2 } from "lucide-react";
import type { UiLead } from "../data/demo";
import { setSaved } from "../lib/saved";
import { canEdit, useSessionUser } from "../lib/session";

/**
 * Dugme „Save“ (zastavica): lead ide na stranicu Saved. `icon` = samo ikonica (red u tabeli, kartica), inače sa natpisom.
 */
export function SaveButton({ lead, onUpdated, icon, className = "" }: { lead: UiLead; onUpdated: (l: UiLead) => void; icon?: boolean; className?: string }) {
  const user = useSessionUser();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  if (!canEdit(user)) return null;
  const on = !!lead.savedAt;
  const toggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setErr(false);
    try {
      onUpdated(await setSaved(lead, !on));
    } catch {
      setErr(true);
    } finally {
      setBusy(false);
    }
  };
  const label = err ? "Couldn't save — try again" : on ? "Saved" : "Save";
  if (icon)
    return (
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        aria-label={on ? "Remove from Saved" : "Save lead"}
        title={on ? "Remove from Saved" : "Save lead"}
        className={`grid size-[36px] shrink-0 place-items-center rounded-lg transition-colors ${on ? "text-accent hover:bg-accent-soft" : "text-faint hover:bg-surface-2 hover:text-fg"} ${err ? "text-danger" : ""} ${className}`}
      >
        {busy ? <Loader2 size={17} className="animate-spin" /> : <Bookmark size={18} fill={on ? "currentColor" : "none"} />}
      </button>
    );
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      className={`inline-flex h-[36px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[15px] font-medium transition-colors ${on ? "border-accent/50 bg-accent-soft text-accent" : "border-line bg-surface text-muted hover:bg-surface-2 hover:text-fg"} ${err ? "border-danger/50 text-danger" : ""} ${className}`}
    >
      {busy ? <Loader2 size={15} className="animate-spin" /> : <Bookmark size={15} fill={on ? "currentColor" : "none"} />}
      {label}
    </button>
  );
}
