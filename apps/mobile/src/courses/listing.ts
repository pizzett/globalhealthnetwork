// What the catalogue says about a course, kept with the installed copy.
// Pure TypeScript so tools can share it.

export type Provenance = { kind: 'original' } | { kind: 'adapted'; adaptedBy: string; originalSponsor: string };

export type CourseListing = {
  /** Who authored and pays for the course (APP-06). */
  sponsor: string;
  provenance: Provenance;
  version: string;
  language: string;
  /** Youngest learner the sponsor rates the course for, 0 for everyone (APP-23). */
  minAge: number;
  /** Continuing professional development hours awarded on completion (APP-07). */
  cpdHours: number;
  /** False for a zip installed from a link during testing: nothing vouches for it. */
  verified: boolean;
};

/** Listing for a zip installed from a web link in the prototype. */
export function unverifiedListing(): CourseListing {
  return {
    sponsor: 'Unknown (installed from a link)',
    provenance: { kind: 'original' },
    version: '0',
    language: 'en',
    minAge: 0,
    cpdHours: 0,
    verified: false,
  };
}

/** One line for the provenance banner. */
export function provenanceLine(l: CourseListing): string {
  if (!l.verified) return `${l.sponsor} · not checked by the platform`;
  if (l.provenance.kind === 'adapted') {
    return `Adapted by ${l.provenance.adaptedBy} from ${l.provenance.originalSponsor}'s course`;
  }
  return `By ${l.sponsor} · original course`;
}

/** Whole years between a birth year and today, or null if not given. */
export function ageFromBirthYear(birthYear: number | null, now = new Date()): number | null {
  if (!birthYear) return null;
  return now.getFullYear() - birthYear;
}

/**
 * Whether the learner may open a course (APP-23). Age is declared, not proven
 * (the PRD rules out proof of identity). A course rated for everyone never asks.
 */
export function ageCheck(minAge: number, age: number | null): 'ok' | 'ask' | 'too-young' {
  if (minAge <= 0) return 'ok';
  if (age === null) return 'ask';
  return age >= minAge ? 'ok' : 'too-young';
}
