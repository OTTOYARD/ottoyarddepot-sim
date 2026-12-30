// The recorded days this page can play: public/days/<name>.json, written by otto-q-core
// lab/research/p4_max_throughput/record_day.py. The first one opens by default (/day.html), any other by its
// button on the page or by ?day=<name>.
//
// A day fit to show is a finished run from committed files, with its score. A day that was patched while it ran is for
// tests only (__fixtures__).
export interface DayEntry { name: string; words: string }

export const DAYS: readonly DayEntry[] = [
  { name: "weekday-625", words: "Mild weekday, 625 cars" },
  { name: "saturday-550", words: "Mild Saturday, 550 cars" },
];

export const dayFromSearch = (search: string): string | null => new URLSearchParams(search).get("day");
