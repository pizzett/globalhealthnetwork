// The static catalogue the app reads (APP-03). Built by tools/catalogue.
import type { CourseListing } from '../courses/listing';

export type CatalogueCourse = Omit<CourseListing, 'verified'> & {
  id: string;
  title: string;
  sizeBytes: number;
  /** SHA-256 of the package zip, checked after download. */
  sha256: string;
  /** Package path relative to the catalogue. */
  package: string;
  /** Public web page for the course, relative to the catalogue (APP-24). */
  page: string;
};

export type Catalogue = {
  format: 'ghln-catalogue/1';
  generatedAt: string;
  baseUrl: string;
  courses: CatalogueCourse[];
};

export function catalogueEntryPath(id: string, version: string): string {
  return `packages/${id}-${version.replace(/[^0-9A-Za-z.-]/g, '_')}.zip`;
}

/** Languages present, for the filter, most common first. */
export function languages(c: Catalogue): string[] {
  const n = new Map<string, number>();
  for (const x of c.courses) n.set(x.language, (n.get(x.language) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
}

export function parseCatalogue(text: string): Catalogue {
  const c = JSON.parse(text) as Catalogue;
  if (c.format !== 'ghln-catalogue/1' || !Array.isArray(c.courses)) throw new Error('Not a course catalogue.');
  return c;
}

export function formatSize(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
