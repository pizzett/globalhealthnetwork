// Courses shipped inside the prototype, so it works with no download at all.
// A later build downloads signed packages from the catalogue instead.
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import type { CourseListing } from './listing';

export type SampleCourse = { id: string; label: string; module: number; listing: CourseListing };

export const SAMPLES: SampleCourse[] = [
  {
    id: 'riverside',
    label: 'Riverside Depot Site Induction (pptx2scorm sample)',
    module: require('../../assets/courses/riverside.zip'),
    // Example listing. Riverside is a fictional depot from the pptx2scorm
    // sample; the age rating shows APP-23 working (forklift content).
    listing: {
      sponsor: 'Riverside Depot (sample)',
      provenance: { kind: 'original' },
      version: '1.0',
      language: 'en',
      minAge: 16,
      cpdHours: 0.25,
      verified: true,
    },
  },
];

export async function readSampleZip(sample: SampleCourse): Promise<Uint8Array> {
  const asset = await Asset.fromModule(sample.module).downloadAsync();
  if (!asset.localUri) throw new Error(`Could not read ${sample.label}`);
  return new File(asset.localUri).bytes();
}
