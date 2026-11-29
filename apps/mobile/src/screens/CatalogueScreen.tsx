// Browse the course catalogue and download courses for offline use
// (APP-03, APP-04). Sizes are shown and confirmed before any download
// (App Store guideline 4.2.3).
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { formatSize, languages, parseCatalogue, type Catalogue, type CatalogueCourse } from '../catalogue/format';
import { installFromZip, listInstalled } from '../courses/store';
import { hashHex } from '../courses/signing';
import { provenanceLine } from '../courses/listing';
import { recordTiming } from '../player/timings';
import { colours, ui } from './ui';

// The test catalogue on Cloudflare Pages (tools/catalogue). A build can point
// elsewhere with EXPO_PUBLIC_CATALOGUE_URL.
const DEFAULT_URL = process.env.EXPO_PUBLIC_CATALOGUE_URL || 'https://ghln-catalogue.pages.dev';
const urlFile = () => new File(Paths.document, 'catalogue-url.txt');

function savedUrl(): string {
  try {
    const f = urlFile();
    return f.exists ? f.textSync().trim() : DEFAULT_URL;
  } catch {
    return DEFAULT_URL;
  }
}

const LANGUAGE_NAMES: Record<string, string> = { en: 'English', fr: 'Français', es: 'Español', pt: 'Português', sw: 'Kiswahili', ar: 'العربية' };

export function CatalogueScreen({ onClose }: { onClose: () => void }) {
  const [base, setBase] = useState(savedUrl);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lang, setLang] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [installed, setInstalled] = useState(() => new Map(listInstalled().map((c) => [c.id, c.listing.version])));

  const root = base.replace(/\/+$/, '');

  async function load() {
    if (!/^https?:\/\//.test(root)) {
      setError('Enter the catalogue address, starting with https://');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${root}/catalogue.json`, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`The catalogue answered ${res.status}.`);
      const c = parseCatalogue(await res.text());
      setCatalogue(c);
      setLang((l) => l ?? languages(c)[0] ?? null);
      urlFile().write(root);
    } catch (e) {
      setError(`Couldn't load the catalogue. Check your connection and try again. (${(e as Error).message})`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (root) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function confirmDownload(c: CatalogueCourse) {
    Alert.alert(`Download ${formatSize(c.sizeBytes)}?`, `${c.title} will be saved on this phone so you can use it offline.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Download', onPress: () => download(c) },
    ]);
  }

  async function download(c: CatalogueCourse) {
    setBusy(c.id);
    const started = Date.now();
    try {
      const dir = new Directory(Paths.cache, 'downloads');
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const target = new File(dir, `${c.id}.zip`);
      if (target.exists) target.delete();
      const file = await File.downloadFileAsync(`${root}/${c.package}`, target);
      const bytes = await file.bytes();
      file.delete();
      if (hashHex(bytes) !== c.sha256) throw new Error('The download was damaged. Please try again.');
      const course = await installFromZip(c.id, bytes);
      recordTiming({ kind: 'install', ms: Date.now() - started, courseId: course.id, platform: Platform.OS, at: new Date().toISOString() });
      setInstalled(new Map(listInstalled().map((x) => [x.id, x.listing.version])));
      Alert.alert('Ready to use offline', `${course.title} is in My courses.`);
    } catch (e) {
      Alert.alert("Couldn't add the course", String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  }

  const shown = catalogue?.courses.filter((c) => !lang || c.language === lang) ?? [];

  return (
    <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <Pressable onPress={onClose} accessibilityRole="button" style={ui.back}>
        <Text style={ui.backText}>‹ My courses</Text>
      </Pressable>
      <Text style={ui.h1} accessibilityRole="header">Find courses</Text>

      {__DEV__ && (
        <View style={styles.urlRow}>
          <Text style={ui.label}>Catalogue address (test builds)</Text>
          <TextInput
            value={base}
            onChangeText={setBase}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="https://…"
            style={ui.input}
            onSubmitEditing={load}
          />
          <Pressable onPress={load} accessibilityRole="button" style={[ui.button, styles.tight]}>
            <Text style={ui.buttonText}>Load catalogue</Text>
          </Pressable>
        </View>
      )}

      {loading && <ActivityIndicator style={styles.gap} />}
      {error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}

      {catalogue && languages(catalogue).length > 1 && (
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Language">
          {languages(catalogue).map((l) => (
            <Pressable
              key={l}
              onPress={() => setLang(l)}
              accessibilityRole="radio"
              accessibilityState={{ checked: lang === l }}
              style={[styles.chip, lang === l && styles.chipOn]}
            >
              <Text style={[styles.chipText, lang === l && styles.chipTextOn]}>{LANGUAGE_NAMES[l] ?? l}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {catalogue && shown.length === 0 && <Text style={ui.note}>No courses in this language yet.</Text>}

      {shown.map((c) => {
        const have = installed.get(c.id);
        const upToDate = have === c.version;
        return (
          <View key={c.id} style={ui.card}>
            <Text style={ui.cardTitle}>{c.title}</Text>
            <Text style={ui.cardMeta}>{provenanceLine({ ...c, verified: true })}</Text>
            <Text style={ui.cardMeta}>
              {formatSize(c.sizeBytes)}
              {c.minAge ? ` · ages ${c.minAge}+` : ''}
              {c.cpdHours ? ` · ${c.cpdHours} CPD ${c.cpdHours === 1 ? 'hour' : 'hours'}` : ''}
            </Text>
            <Pressable
              onPress={() => confirmDownload(c)}
              disabled={!!busy || upToDate}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!busy || upToDate, busy: busy === c.id }}
              style={[ui.button, styles.tight, (upToDate || (busy && busy !== c.id)) && styles.disabled]}
            >
              <Text style={ui.buttonText}>
                {busy === c.id ? 'Downloading…' : upToDate ? 'In My courses' : have ? 'Update' : 'Download'}
              </Text>
            </Pressable>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  urlRow: { marginTop: 12 },
  tight: { marginTop: 10 },
  gap: { marginTop: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  chip: { borderWidth: 1, borderColor: colours.brand, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, minHeight: 40 },
  chipOn: { backgroundColor: colours.brand },
  chipText: { color: colours.brand, fontSize: 15 },
  chipTextOn: { color: '#fff' },
  disabled: { opacity: 0.5 },
});
