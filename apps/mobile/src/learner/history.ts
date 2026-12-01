// The learning record (APP-07): one entry each time a course is completed or
// passed, with the date, score and CPD hours. Kept only on this phone.
// The SCORM data in records/<id>.json is the course's working state; this is
// the learner's lasting record, and survives "Reset progress" and removing
// the course.
import { File, Paths } from 'expo-file-system';
import type { CmiData } from '../courses/store';
import type { CourseListing } from '../courses/listing';

export type Achievement = {
  courseId: string;
  title: string;
  sponsor: string;
  version: string;
  result: 'completed' | 'passed';
  /** Percentage, if the course has a scored assessment. */
  score: number | null;
  cpdHours: number;
  completedAt: string;
};

const file = () => new File(Paths.document, 'learning-record.json');

export function loadHistory(): Achievement[] {
  const f = file();
  if (!f.exists) return [];
  try {
    return JSON.parse(f.textSync()) as Achievement[];
  } catch {
    return [];
  }
}

function saveHistory(list: Achievement[]) {
  file().writeSync(JSON.stringify(list));
}

/** The result a SCORM record shows, if it is a finished one. */
export function finishedResult(cmi: CmiData): Achievement['result'] | null {
  const s = cmi['cmi.core.lesson_status'];
  return s === 'passed' || s === 'completed' ? s : null;
}

/**
 * Adds an achievement when a course's SCORM record first shows it finished in
 * this attempt. Called on every save; returns the new entry, if any.
 * A course finished again after "Reset progress" adds a new entry.
 */
export function noteIfFinished(
  course: { id: string; title: string; listing: CourseListing },
  before: CmiData,
  after: CmiData,
  now = new Date(),
): Achievement | null {
  const result = finishedResult(after);
  if (!result || finishedResult(before)) return null;
  const raw = Number(after['cmi.core.score.raw']);
  const entry: Achievement = {
    courseId: course.id,
    title: course.title,
    sponsor: course.listing.sponsor,
    version: course.listing.version,
    result,
    score: after['cmi.core.score.raw'] !== undefined && Number.isFinite(raw) ? raw : null,
    cpdHours: course.listing.cpdHours,
    completedAt: now.toISOString(),
  };
  saveHistory([...loadHistory(), entry]);
  return entry;
}

export function totalCpdHours(list: Achievement[]): number {
  return list.reduce((n, a) => n + (a.cpdHours || 0), 0);
}
