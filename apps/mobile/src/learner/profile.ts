// The learner's profile (APP-02). Kept only on this phone; nothing is sent
// anywhere. The name goes on certificates; the birth year is the declared age
// for APP-23.
import { File, Paths } from 'expo-file-system';

export type Profile = {
  name: string;
  profession: string;
  /** Optional staff or member numbers, free text. */
  memberNumbers: string;
  birthYear: number | null;
};

export const EMPTY_PROFILE: Profile = { name: '', profession: '', memberNumbers: '', birthYear: null };

const file = () => new File(Paths.document, 'profile.json');

export function loadProfile(): Profile {
  const f = file();
  if (!f.exists) return { ...EMPTY_PROFILE };
  try {
    return { ...EMPTY_PROFILE, ...(JSON.parse(f.textSync()) as Partial<Profile>) };
  } catch {
    return { ...EMPTY_PROFILE };
  }
}

export function saveProfile(p: Profile) {
  file().writeSync(JSON.stringify(p));
}

/** Accepts a four-digit year between 1900 and this year. */
export function parseBirthYear(text: string, now = new Date()): number | null {
  const y = Number(text.trim());
  return Number.isInteger(y) && y >= 1900 && y <= now.getFullYear() ? y : null;
}
