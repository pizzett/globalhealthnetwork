// Android serves each course from its own web origin (APP-05):
//
//   https://<course id>.course.invalid/<path>  ->  <documents>/courses/<course id>/<path>
//
// The app's patched web view (patches/react-native-webview+14.0.1.patch,
// CourseFiles.java) answers those requests from that folder only and refuses
// anything outside it, so the web view needs no file access and a course's
// scripts can't read other courses or the learner's records. ".invalid" can
// never resolve, so these requests can't reach the network.
//
// iOS keeps opening courses from file://, where WKWebView already limits
// reads to the course folder (allowingReadAccessToURL).

/** Course ids, as checked on install. One DNS label, so at most 63 characters. */
export const COURSE_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function courseOrigin(id: string): string {
  if (!COURSE_ID.test(id)) throw new Error(`Invalid course id: ${id}`);
  return `https://${id}.course.invalid`;
}

/** The URL of a file in the course, from its path inside the package. */
export function courseFileUrl(id: string, path: string): string {
  return `${courseOrigin(id)}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** True if url is a file of this course (its own origin, any path). */
export function isCourseUrl(url: string, id: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return u.origin === courseOrigin(id);
}
