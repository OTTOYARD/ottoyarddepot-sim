// The way from the cockpit to the recorded lab days: one link for each, in a window of its own, because a recording is not
// the live depot. It stands on the Capacity tab, which the days belong to, and on the Runs tab, where a person looks for a day
// to play again. The flask and the words say what they are before one is opened; no finding is drawn here.
import { ExternalLink, FlaskConical } from "lucide-react";
import { DAYS } from "./days";

export function RecordedDays({ className = "" }: { className?: string }) {
  if (!DAYS.length) return null;
  return (
    <nav aria-label="Recorded lab days" className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11.5px] leading-4 text-ink ${className}`}>
      <span className="inline-flex w-full items-start gap-1.5">
        <FlaskConical size={12} aria-hidden className="mt-0.5 shrink-0 text-amber-300" />
        <span>Watch a recorded lab day in the yard, with its charts. Simulated. Not live.</span>
      </span>
      {DAYS.map((d) => (
        <a key={d.name} href={`/day.html?day=${encodeURIComponent(d.name)}`} target="_blank" rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded border border-white/20 px-2.5 py-1.5 font-medium text-ink hover:border-white/45">
          {d.words} <ExternalLink size={12} aria-hidden />
        </a>
      ))}
    </nav>
  );
}
