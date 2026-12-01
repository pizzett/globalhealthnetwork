// Where installed courses and the learner's records live on the phone.
//
//   <documents>/courses/<id>/...        the unpacked course
//   <documents>/courses/index.json      what is installed
//   <documents>/records/<id>.json       the learner's SCORM data for that course
//
// Records stay on the device (PRD principle 3). Nothing here talks to a server.
import { Directory, File, Paths } from 'expo-file-system';
import { unpackCourseZip } from './unpack';
import { unverifiedListing, type CourseListing } from './listing';
import { PackageError, verifyPackage } from './signing';
import { ALLOW_UNSIGNED, TRUSTED_KEYS } from './trustedKeys';
import { COURSE_ID } from '../player/courseOrigin';

export type InstalledCourse = {
  id: string;
  title: string;
  launch: string;
  bytes: number;
  installedAt: string;
  /** Milliseconds to unpack and write the files (Phase 0 measurement). */
  installMs: number;
  /** What the catalogue says about it: sponsor, provenance, age rating, CPD hours. */
  listing: CourseListing;
};

export type CmiData = Record<string, string>;

const coursesDir = () => new Directory(Paths.document, 'courses');
const recordsDir = () => new Directory(Paths.document, 'records');
const indexFile = () => new File(coursesDir(), 'index.json');

function ensure(dir: Directory) {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
}

export function listInstalled(): InstalledCourse[] {
  const f = indexFile();
  if (!f.exists) return [];
  try {
    // Courses installed before listings existed get the unverified one.
    return (JSON.parse(f.textSync()) as InstalledCourse[]).map((c) => ({ ...c, listing: c.listing ?? unverifiedListing() }));
  } catch {
    return [];
  }
}

function saveIndex(list: InstalledCourse[]) {
  ensure(coursesDir());
  indexFile().writeSync(JSON.stringify(list, null, 1));
}

export function courseDir(id: string): Directory {
  return new Directory(coursesDir(), id);
}

/** file:// URI of the course's launch page, for the iOS web view. Android uses courseFileUrl. */
export function launchUri(course: InstalledCourse): string {
  return new File(courseDir(course.id), ...course.launch.split('/')).uri;
}

/**
 * Installs a course. A signed package (see signing.ts) is checked against the
 * app's trusted keys and its listing comes from the signed manifest. An
 * unsigned SCORM zip is installed only in test builds, marked unverified.
 */
export async function installFromZip(id: string, zip: Uint8Array): Promise<InstalledCourse> {
  const started = Date.now();
  const unpacked = unpackCourseZip(zip);
  const manifest = verifyPackage(unpacked.files, TRUSTED_KEYS);
  let listing: CourseListing;
  if (manifest) {
    id = manifest.courseId;
    listing = { ...manifest.listing, verified: true };
  } else if (ALLOW_UNSIGNED) {
    listing = unverifiedListing();
  } else {
    throw new PackageError('This course has not been signed by the platform, so it cannot be installed.');
  }
  // One DNS label: on Android the id is the course's web origin (courseOrigin.ts).
  if (!COURSE_ID.test(id)) throw new PackageError(`Invalid course id: ${id}`);

  // Unpack into a temporary folder, then swap it in, so a failed install
  // never leaves half a course behind.
  ensure(coursesDir());
  const tmp = new Directory(coursesDir(), `${id}.installing`);
  if (tmp.exists) tmp.delete();
  tmp.create();
  writeFiles(tmp, unpacked.files);
  const dest = courseDir(id);
  if (dest.exists) dest.delete();
  tmp.rename(id);

  // Check every file actually landed, and write any that didn't once more.
  // (File.write() is asynchronous in this expo-file-system; un-awaited writes
  // were still running when the folder was renamed, so files went missing.
  // Everything here uses writeSync, and this check catches any repeat.)
  let missing = missingFiles(dest, unpacked.files);
  if (missing.length) {
    const errors = writeFiles(dest, new Map(missing.map((m) => [m, unpacked.files.get(m)!])));
    missing = missingFiles(dest, unpacked.files);
    if (missing.length) {
      dest.delete();
      throw new PackageError(
        `${missing.length} course files couldn't be saved on this phone (first: ${missing.slice(0, 3).join(', ')}).` +
          (errors.length ? ` ${errors[0]}` : ''),
      );
    }
  }

  const course: InstalledCourse = {
    id,
    title: unpacked.title,
    launch: unpacked.launch,
    bytes: unpacked.totalBytes,
    installedAt: new Date().toISOString(),
    installMs: Date.now() - started,
    listing,
  };
  saveIndex([...listInstalled().filter((c) => c.id !== id), course]);
  return course;
}

/** Writes files under root, making folders as needed. Returns any write errors. */
function writeFiles(root: Directory, files: Map<string, Uint8Array>): string[] {
  const errors: string[] = [];
  const made = new Set<string>();
  for (const [rel, bytes] of files) {
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) {
      const sub = parts.slice(0, i).join('/');
      if (!made.has(sub)) {
        const d = new Directory(root, ...parts.slice(0, i));
        if (!d.exists) d.create({ intermediates: true, idempotent: true });
        made.add(sub);
      }
    }
    try {
      new File(root, ...parts).writeSync(bytes);
    } catch (e) {
      errors.push(`${rel}: ${String((e as Error).message ?? e)}`);
    }
  }
  return errors;
}

/** Files that are absent or the wrong size under root. */
export function missingFiles(root: Directory, files: Map<string, Uint8Array>): string[] {
  const out: string[] = [];
  for (const [rel, bytes] of files) {
    const f = new File(root, ...rel.split('/'));
    if (!f.exists || f.size !== bytes.length) out.push(rel);
  }
  return out;
}

export function removeCourse(id: string) {
  const d = courseDir(id);
  if (d.exists) d.delete();
  const r = recordFile(id);
  if (r.exists) r.delete();
  saveIndex(listInstalled().filter((c) => c.id !== id));
}

const recordFile = (id: string) => new File(recordsDir(), `${id}.json`);

export function loadRecord(id: string): CmiData {
  const f = recordFile(id);
  if (!f.exists) return {};
  try {
    return JSON.parse(f.textSync()) as CmiData;
  } catch {
    return {};
  }
}

export function saveRecord(id: string, cmi: CmiData) {
  ensure(recordsDir());
  recordFile(id).writeSync(JSON.stringify(cmi));
}

export function clearRecord(id: string) {
  const f = recordFile(id);
  if (f.exists) f.delete();
}

/** A short status line for the library, from the SCORM data. */
export function describeRecord(cmi: CmiData): string {
  const status = cmi['cmi.core.lesson_status'] || 'not attempted';
  const score = cmi['cmi.core.score.raw'];
  const label: Record<string, string> = {
    'not attempted': 'Not started',
    incomplete: 'In progress',
    completed: 'Completed',
    passed: 'Passed',
    failed: 'Not passed',
    browsed: 'Viewed',
  };
  return (label[status] ?? status) + (score ? ` · score ${score}%` : '');
}
