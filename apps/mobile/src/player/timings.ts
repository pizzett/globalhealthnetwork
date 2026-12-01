// Phase 0 performance log, kept on the phone and shared by the tester.
// Compared against the PRD targets: cold start under 5 s, screen change under 1 s.
import { File, Paths } from 'expo-file-system';

export type Timing = {
  kind: 'appStart' | 'install' | 'firstScreen' | 'pageChange';
  /** What the learner waits: from the tap (or app launch) to the screen showing. */
  ms: number;
  /** For course screens, the part measured inside the web page alone. */
  inPageMs?: number;
  location?: string;
  courseId?: string;
  platform: string;
  at: string;
};

export const TARGETS = { appStart: 5000, firstScreen: 5000, pageChange: 1000 } as const;

const logFile = () => new File(Paths.document, 'timings.json');

export function readTimings(): Timing[] {
  const f = logFile();
  if (!f.exists) return [];
  try {
    return JSON.parse(f.textSync()) as Timing[];
  } catch {
    return [];
  }
}

export function recordTiming(t: Timing) {
  const all = readTimings();
  all.push(t);
  logFile().writeSync(JSON.stringify(all.slice(-2000)));
}

export function clearTimings() {
  const f = logFile();
  if (f.exists) f.delete();
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

function p90(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.9) - 1)];
}

/** Plain-text summary for sharing, one line per kind of timing. */
export function summarise(all: Timing[]): string {
  const kinds: Timing['kind'][] = ['appStart', 'install', 'firstScreen', 'pageChange'];
  const names = { appStart: 'App start', install: 'Install course', firstScreen: 'Open course', pageChange: 'Page change' };
  const lines = kinds
    .map((k) => {
      const xs = all.filter((t) => t.kind === k).map((t) => t.ms);
      if (!xs.length) return null;
      const target = (TARGETS as Record<string, number>)[k];
      const verdict = target ? (p90(xs) <= target ? ' · meets target' : ` · misses ${target} ms target`) : '';
      return `${names[k]}: median ${median(xs)} ms, 90th percentile ${p90(xs)} ms, n=${xs.length}${verdict}`;
    })
    .filter(Boolean);
  return lines.length ? lines.join('\n') : 'No timings yet.';
}
