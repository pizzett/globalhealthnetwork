// Unpacks a course zip in memory. Pure TypeScript with no React Native imports,
// so tools/player-check can run the same code under Node.
//
// Course zips will eventually be signed platform packages (PRD CMP and BE
// requirements). For now this accepts a pptx2scorm SCORM 1.2 zip and checks
// only what keeps the phone safe: no paths that escape the course folder, and
// a size cap so a bad file cannot fill the phone.
import { unzipSync } from 'fflate';

export const MAX_UNPACKED_BYTES = 300 * 1024 * 1024;

export type UnpackedCourse = {
  /** Relative path (forward slashes) to file bytes. */
  files: Map<string, Uint8Array>;
  /** The page the player opens: the SCORM manifest's launch file. */
  launch: string;
  title: string;
  totalBytes: number;
};

export class CourseZipError extends Error {}

/** Rejects absolute paths, "..", backslashes and empty segments. */
export function safeRelativePath(name: string): string | null {
  if (name.endsWith('/')) return null; // directory entry
  if (name.includes('\\') || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) {
    throw new CourseZipError(`Unsafe path in course zip: ${name}`);
  }
  const parts = name.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) {
    throw new CourseZipError(`Unsafe path in course zip: ${name}`);
  }
  return name;
}

function attr(xml: string, tag: string, name: string): string | null {
  const m = new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`).exec(xml);
  return m ? m[1] : null;
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function unpackCourseZip(zip: Uint8Array): UnpackedCourse {
  let total = 0;
  const raw = unzipSync(zip, {
    filter: (f) => {
      total += f.originalSize;
      if (total > MAX_UNPACKED_BYTES) {
        throw new CourseZipError('Course is too large to install on this phone.');
      }
      return !f.name.endsWith('/');
    },
  });

  const files = new Map<string, Uint8Array>();
  let totalBytes = 0;
  for (const [name, bytes] of Object.entries(raw)) {
    const rel = safeRelativePath(name);
    if (!rel) continue;
    files.set(rel, bytes);
    totalBytes += bytes.length;
  }

  const manifestBytes = files.get('imsmanifest.xml');
  if (!manifestBytes) throw new CourseZipError('Not a SCORM package: imsmanifest.xml is missing.');
  const manifest = new TextDecoder().decode(manifestBytes);

  // pptx2scorm writes one SCO; its resource href is the LMS launch page.
  const launch = attr(manifest, 'resource', 'href') ?? 'index_lms.html';
  if (!files.has(launch)) throw new CourseZipError(`Launch page ${launch} is missing from the zip.`);

  const titleMatch = /<organization\b[^>]*>\s*<title>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))<\/title>/.exec(manifest);
  const title = titleMatch
    ? (titleMatch[1] ?? decodeXml(titleMatch[2] ?? '')).trim() || 'Untitled course'
    : 'Untitled course';

  return { files, launch, title, totalBytes };
}
