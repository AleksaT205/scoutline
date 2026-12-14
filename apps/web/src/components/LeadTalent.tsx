import { useState } from "react";
import { Sparkles } from "lucide-react";
import { fitLabel, type TalentMatch, type TalentProfile } from "@radar/shared";
import { useCached } from "../lib/cache";
import { canEdit, useSessionUser } from "../lib/session";
import { CvModal } from "./CvModal";

/** U detalju leada: ko iz Talenta najbolje odgovara (veštine, vrsta posla, dostupnost) i CV za ovaj lead jednim klikom. */
const AV = ["bg-sky-500", "bg-violet-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-indigo-500", "bg-teal-500"];
const avColor = (name: string) => AV[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % AV.length]!;

export function LeadTalent({ leadId, leadTitle }: { leadId: string; leadTitle: string }) {
  const user = useSessionUser();
  const q = useCached<{ matches: Array<{ person: TalentProfile; match: TalentMatch }> }>(`/leads/${leadId}/talent`, { staleMs: 60_000 });
  const [cvFor, setCvFor] = useState<TalentProfile | null>(null);
  const matches = q.data?.matches.slice(0, 3) ?? [];
  if (!matches.length) return null;
  return (
    <div className="mt-[18px]">
      <div className="mb-2 flex items-center">
        <span className="text-[12px] font-medium uppercase tracking-wider text-faint">People for this lead</span>
        <a href="#/talent" className="ml-auto text-[13px] text-accent">
          Talent
        </a>
      </div>
      <ul className="space-y-1.5">
        {matches.map(({ person, match }) => (
          <li key={person.id} className="flex items-center gap-2.5 rounded-lg border border-line bg-bg px-2.5 py-2">
            <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-semibold text-white ${avColor(person.name)}`}>{person.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[15px] font-medium">{person.name}</span>
                <span className="shrink-0 text-[13px] font-medium text-accent">{fitLabel(match.score)}</span>
              </span>
              <span className="block truncate text-[13px] text-muted">{match.reasons.join(" · ")}</span>
            </span>
            {canEdit(user) && (
              <button className="inline-flex h-[32px] shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2 text-[13px] font-medium hover:bg-surface-2" onClick={() => setCvFor(person)} title={`Write ${person.name}'s CV for this lead`}>
                <Sparkles size={13} /> CV
              </button>
            )}
          </li>
        ))}
      </ul>
      {cvFor && <CvModal personId={cvFor.id} personName={cvFor.name} leadId={leadId} leadTitle={leadTitle} onClose={() => setCvFor(null)} />}
    </div>
  );
}
