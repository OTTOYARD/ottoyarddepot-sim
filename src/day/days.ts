// The recorded days this page can play: public/days/<name>.json, written by otto-q-core
// lab/research/p4_max_throughput/record_day.py. The first one opens by default (/day.html), any other by ?day=<name>.
//
// Empty until the lab has a day fit to show: a finished run from committed files, with its score. A day that was patched
// while it ran is for tests only (__fixtures__).
export interface DayEntry { name: string; words: string }

export const DAYS: readonly DayEntry[] = [];

export const dayFromSearch = (search: string): string | null => new URLSearchParams(search).get("day");
