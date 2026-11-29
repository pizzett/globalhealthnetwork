// The learner's courses on this phone, plus Phase 0 test tools in test builds.
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import {
  clearRecord,
  describeRecord,
  installFromZip,
  listInstalled,
  loadRecord,
  removeCourse,
  type InstalledCourse,
} from '../courses/store';
import { SAMPLES, readSampleZip } from '../courses/samples';
import { ageCheck, ageFromBirthYear, provenanceLine } from '../courses/listing';
import { loadProfile } from '../learner/profile';
import { clearTimings, readTimings, recordTiming, summarise } from '../player/timings';
import { TEST_TOOLS } from '../config';

type Props = {
  onOpen: (course: InstalledCourse, player: 'webview' | 'native') => void;
  onProfile: () => void;
  onRecord: () => void;
  onCatalogue: () => void;
  onAbout: () => void;
};

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'course';
}

export function LibraryScreen({ onOpen, onProfile, onRecord, onCatalogue, onAbout }: Props) {
  const [courses, setCourses] = useState<InstalledCourse[]>(() => listInstalled());
  const [busy, setBusy] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const refresh = useCallback(() => setCourses(listInstalled()), []);

  async function install(id: string, getZip: () => Promise<Uint8Array>) {
    try {
      setBusy('Installing…');
      const zip = await getZip();
      const course = await installFromZip(id, zip);
      recordTiming({
        kind: 'install',
        ms: course.installMs,
        courseId: course.id,
        platform: Platform.OS,
        at: new Date().toISOString(),
      });
      refresh();
    } catch (e) {
      Alert.alert('Could not install the course', String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  }

  async function installFromUrl() {
    const link = url.trim();
    if (!/^https?:\/\//.test(link)) {
      Alert.alert('Enter a web address', 'It should start with http:// or https:// and point to a SCORM zip.');
      return;
    }
    const id = slug(link.split('/').pop()?.replace(/\.zip$/i, '') ?? 'course');
    await install(id, async () => {
      setBusy('Downloading…');
      const dir = new Directory(Paths.cache, 'downloads');
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const target = new File(dir, `${id}.zip`);
      if (target.exists) target.delete();
      const file = await File.downloadFileAsync(link, target);
      const bytes = await file.bytes();
      file.delete();
      setBusy('Installing…');
      return bytes;
    });
    setUrl('');
  }

  const installedIds = new Set(courses.map((c) => c.id));
  const age = ageFromBirthYear(loadProfile().birthYear);

  // APP-23: courses rated for adults ask for a declared age first.
  function open(c: InstalledCourse, player: 'webview' | 'native') {
    const check = ageCheck(c.listing.minAge, age);
    if (check === 'ok') return onOpen(c, player);
    if (check === 'ask') {
      return Alert.alert(
        `This course is for ages ${c.listing.minAge}+`,
        'Add the year you were born in My details to open it. It stays on this phone.',
        [{ text: 'Not now', style: 'cancel' }, { text: 'My details', onPress: onProfile }],
      );
    }
    Alert.alert(`This course is for ages ${c.listing.minAge}+`, 'The sponsor has rated it for older learners.');
  }

  function confirmReset(c: InstalledCourse) {
    Alert.alert('Start this course again?', `Your progress in ${c.title} will be cleared. Your learning record keeps anything you have finished.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Start again', style: 'destructive', onPress: () => { clearRecord(c.id); refresh(); } },
    ]);
  }

  function confirmRemove(c: InstalledCourse) {
    Alert.alert('Remove this course?', `${c.title} and your progress in it will be removed from this phone. Your learning record keeps anything you have finished.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { removeCourse(c.id); refresh(); } },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.root}>
      <View style={styles.top}>
        <Pressable onPress={onRecord} accessibilityRole="button" style={styles.small}>
          <Text style={styles.smallText}>My record</Text>
        </Pressable>
        <Pressable onPress={onProfile} accessibilityRole="button" style={styles.small}>
          <Text style={styles.smallText}>My details</Text>
        </Pressable>
        <Pressable onPress={onAbout} accessibilityRole="button" style={styles.small}>
          <Text style={styles.smallText}>About</Text>
        </Pressable>
      </View>
      <Text style={styles.h1} accessibilityRole="header">My courses</Text>
      <Text style={styles.note}>Everything here works offline. Your progress is kept only on this phone.</Text>

      <Pressable onPress={onCatalogue} accessibilityRole="button" style={styles.button}>
        <Text style={styles.buttonText}>Find courses</Text>
      </Pressable>
      {courses.length === 0 && (
        <Text style={styles.empty}>No courses yet. Tap Find courses to download one.</Text>
      )}

      {courses.map((c) => (
        <View key={c.id} style={styles.card}>
          <View style={styles.cardMain}>
            <Text style={styles.cardTitle}>{c.title}</Text>
            <Text style={styles.cardMeta}>
              {provenanceLine(c.listing)}
              {c.listing.minAge > 0 ? ` · ages ${c.listing.minAge}+` : ''}
            </Text>
            <Text style={styles.cardMeta}>
              {describeRecord(loadRecord(c.id))} · {(c.bytes / 1024 / 1024).toFixed(1)} MB
            </Text>
            <View style={styles.row}>
              <Pressable onPress={() => open(c, 'webview')} accessibilityRole="button" style={styles.open}>
                <Text style={styles.buttonText}>Open</Text>
              </Pressable>
              {TEST_TOOLS && (
                <Pressable onPress={() => open(c, 'native')} accessibilityRole="button" style={[styles.open, styles.openNative]}>
                  <Text style={styles.buttonText}>Native spike</Text>
                </Pressable>
              )}
            </View>
          </View>
          <View style={styles.cardActions}>
            <Pressable onPress={() => confirmReset(c)} accessibilityRole="button" style={styles.small}>
              <Text style={styles.smallText}>Start again</Text>
            </Pressable>
            <Pressable onPress={() => confirmRemove(c)} accessibilityRole="button" style={styles.small}>
              <Text style={styles.smallText}>Remove</Text>
            </Pressable>
          </View>
        </View>
      ))}

      {busy && (
        <View style={styles.busy}>
          <ActivityIndicator />
          <Text style={styles.note}>{busy}</Text>
        </View>
      )}

      {TEST_TOOLS && (
        <>
      <Text style={styles.h2}>Add a course (prototype)</Text>
      {SAMPLES.map((s) => (
        <Pressable
          key={s.id}
          disabled={!!busy}
          onPress={() => install(s.id, () => readSampleZip(s))}
          style={styles.button}
        >
          <Text style={styles.buttonText}>
            {installedIds.has(s.id) ? 'Reinstall' : 'Install'}: {s.label}
          </Text>
        </Pressable>
      ))}
      <Text style={styles.note}>Or paste a link to any pptx2scorm SCORM 1.2 zip:</Text>
      <TextInput
        value={url}
        onChangeText={setUrl}
        placeholder="https://…/course-SCORM12.zip"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        style={styles.input}
      />
      <Pressable disabled={!!busy} onPress={installFromUrl} style={styles.button}>
        <Text style={styles.buttonText}>Download and install</Text>
      </Pressable>

      <Text style={styles.h2}>Timings (Phase 0)</Text>
      <Text style={styles.mono}>{summarise(readTimings())}</Text>
      <View style={styles.row}>
        <Pressable
          onPress={() =>
            Share.share({ message: summarise(readTimings()) + '\n\n' + JSON.stringify(readTimings()) })
          }
          style={styles.small}
        >
          <Text style={styles.smallText}>Share timings</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            clearTimings();
            refresh();
          }}
          style={styles.small}
        >
          <Text style={styles.smallText}>Clear timings</Text>
        </Pressable>
      </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { padding: 16, paddingTop: 56, paddingBottom: 48 },
  top: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' },
  h1: { fontSize: 26, fontWeight: '700', color: '#0b4f6c', marginBottom: 4 },
  h2: { fontSize: 18, fontWeight: '700', color: '#0b4f6c', marginTop: 28, marginBottom: 8 },
  note: { fontSize: 14, color: '#445', marginVertical: 6 },
  empty: { fontSize: 16, color: '#445', marginVertical: 16 },
  card: { borderWidth: 1, borderColor: '#d5dee3', borderRadius: 8, marginTop: 12, overflow: 'hidden' },
  cardMain: { padding: 14, minHeight: 44 },
  cardTitle: { fontSize: 17, fontWeight: '600', color: '#123' },
  cardMeta: { fontSize: 14, color: '#556', marginTop: 4 },
  cardActions: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: '#e5ecef' },
  row: { flexDirection: 'row', gap: 8, marginTop: 10 },
  open: { backgroundColor: '#0b4f6c', borderRadius: 6, paddingVertical: 10, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  openNative: { backgroundColor: '#4a2f6c' },
  small: { paddingVertical: 12, paddingHorizontal: 14, minHeight: 44 },
  smallText: { fontSize: 14, color: '#0b4f6c', fontWeight: '600' },
  button: { backgroundColor: '#0b4f6c', borderRadius: 6, padding: 14, marginVertical: 6, minHeight: 44 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  input: { borderWidth: 1, borderColor: '#b8c6cd', borderRadius: 6, padding: 12, fontSize: 15, minHeight: 44 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 12, color: '#123' },
});
