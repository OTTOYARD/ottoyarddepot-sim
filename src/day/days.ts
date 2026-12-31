// The recorded days this page can play: public/days/<name>.json, written by otto-q-core
// lab/research/p4_max_throughput/record_day.py. The first one opens by default (/day.html), any other by its
// button on the page or by ?day=<name>.
//
// A day fit to show is a finished day of a run from committed files, with its score. A day that was patched while it ran is for
// tests only (__fixtures__).
export interface DayEntry { name: string; words: string }

export const DAYS: readonly DayEntry[] = [
  { name: "friday-450", words: "Mild Friday, 450 cars" },
  { name: "saturday-450", words: "Mild Saturday, 450 cars" },
  { name: "friday-450-no-plan", words: "The same Friday, 450 cars, without the planner" },
];

export const dayFromSearch = (search: string): string | null => new URLSearchParams(search).get("day");
