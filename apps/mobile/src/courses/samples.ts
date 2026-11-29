// Courses shipped inside the prototype, so it works with no download at all.
// A later build downloads signed packages from the catalogue instead.
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';

// The sample is a signed package (test key); its listing is in its manifest.
export type SampleCourse = { id: string; label: string; module: number };

export const SAMPLES: SampleCourse[] = [
  {
    id: 'riverside',
    label: 'Riverside Depot Site Induction (pptx2scorm sample)',
    module: require('../../assets/courses/riverside.zip'),
  },
];

export async function readSampleZip(sample: SampleCourse): Promise<Uint8Array> {
  const asset = await Asset.fromModule(sample.module).downloadAsync();
  if (!asset.localUri) throw new Error(`Could not read ${sample.label}`);
  return new File(asset.localUri).bytes();
}
