// "Report this course" (APP-22). A report holds the course, its version, the
// screen the learner was on, and their words: no name, no device id. Reports
// wait in an outbox on the phone and are sent when there's a connection.
// The moderation console (BE-08) doesn't exist yet, so for now they stay
// queued and the learner is told so.
import { File, Paths } from 'expo-file-system';

export type SafetyReport = {
  courseId: string;
  version: string;
  screen: string;
  reason: 'unsafe' | 'wrong' | 'broken' | 'other';
  text: string;
  createdAt: string;
};

/** Where reports go once the moderation console exists. */
export const REPORTS_ENDPOINT: string | null = null;

const outbox = () => new File(Paths.document, 'outbox-reports.json');

export function queuedReports(): SafetyReport[] {
  const f = outbox();
  if (!f.exists) return [];
  try {
    return JSON.parse(f.textSync()) as SafetyReport[];
  } catch {
    return [];
  }
}

export function queueReport(r: SafetyReport) {
  outbox().writeSync(JSON.stringify([...queuedReports(), r]));
}

/** Sends what's queued. Keeps anything that fails, to try again later. */
export async function sendQueuedReports(): Promise<number> {
  if (!REPORTS_ENDPOINT) return 0;
  const pending = queuedReports();
  const left: SafetyReport[] = [];
  let sent = 0;
  for (const r of pending) {
    try {
      const res = await fetch(REPORTS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(r),
      });
      if (res.ok) sent++;
      else left.push(r);
    } catch {
      left.push(r);
    }
  }
  outbox().writeSync(JSON.stringify(left));
  return sent;
}
