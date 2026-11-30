// Plays an installed course offline in a web view (the "Adapt in a web view"
// option from the PRD's Phase 0). The course is unmodified pptx2scorm output.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Paths } from 'expo-file-system';
import { BRIDGE_SOURCE } from '../player/bridge.generated';
import { courseDir, launchUri, loadRecord, saveRecord, type InstalledCourse } from '../courses/store';
import { recordTiming, type Timing } from '../player/timings';
import { provenanceLine } from '../courses/listing';
import { noteIfFinished } from '../learner/history';
import { ReportSheet } from './ReportSheet';
import { TEST_TOOLS } from '../config';

type Props = { course: InstalledCourse; onClose: () => void };

type BridgeMessage =
  | { type: 'commit'; cmi: Record<string, string> }
  | { type: 'initialize' | 'finish' }
  | { type: 'firstScreen' | 'pageChange'; ms: number; location: string }
  | { type: 'error'; message: string };

export function PlayerScreen({ course, onClose }: Props) {
  const openedAt = useRef(Date.now());
  const [timings, setTimings] = useState<Timing[]>([]);
  const [showTimings, setShowTimings] = useState(false);
  const [crashed, setCrashed] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [finished, setFinished] = useState<string | null>(null);
  // If the course doesn't reach its first screen, say so and show why,
  // rather than leaving a blank page.
  const started = useRef(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [stuck, setStuck] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const note = (p: string) => setProblems((prev) => [...prev, p].slice(-6));

  useEffect(() => {
    started.current = false;
    setStuck(false);
    const t = setTimeout(() => {
      if (!started.current) setStuck(true);
    }, 15000);
    return () => clearTimeout(t);
  }, [attempt]);
  // The screen the learner is on, for safety reports (APP-22).
  const screen = useRef('start');
  // The last saved record, to spot the moment the course is finished (APP-07).
  const lastCmi = useRef<Record<string, string>>(loadRecord(course.id));

  // Built once per open: the learner's saved record is handed to the course
  // before its scripts run, so it resumes where they left off.
  const injected = useMemo(() => {
    const seed = { courseId: course.id, cmi: loadRecord(course.id) };
    return `window.__GHLN_SEED__ = ${JSON.stringify(seed)};\n${BRIDGE_SOURCE}\ntrue;`;
  }, [course.id]);

  const uri = launchUri(course);
  // Try again widens file access to the app's documents folder, in case the
  // course folder alone isn't enough on this phone (TestFlight diagnosis).
  const folder = attempt % 2 === 0 ? courseDir(course.id).uri : Paths.document.uri;

  function onMessage(e: WebViewMessageEvent) {
    let msg: BridgeMessage;
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type !== 'error') {
      started.current = true;
      setStuck(false);
    }
    if (msg.type === 'commit') {
      saveRecord(course.id, msg.cmi);
      const added = noteIfFinished(course, lastCmi.current, msg.cmi);
      lastCmi.current = msg.cmi;
      if (added) setFinished(added.result === 'passed' ? 'Passed. Added to your learning record.' : 'Completed. Added to your learning record.');
    } else if (msg.type === 'firstScreen' || msg.type === 'pageChange') {
      screen.current = msg.location;
      const t: Timing = {
        kind: msg.type,
        // For the first screen, also time it from the tap that opened the
        // course, which includes starting the web view itself.
        ms: msg.type === 'firstScreen' ? Date.now() - openedAt.current : msg.ms,
        inPageMs: msg.ms,
        location: msg.location,
        at: new Date().toISOString(),
        courseId: course.id,
        platform: Platform.OS,
      };
      recordTiming(t);
      setTimings((prev) => [...prev, t]);
    } else if (msg.type === 'error') {
      console.warn('Course error:', msg.message);
      note(`Course script: ${msg.message}`);
    }
  }

  const last = timings[timings.length - 1];

  return (
    <View style={styles.root}>
      <View style={styles.bar}>
        <Pressable onPress={onClose} accessibilityRole="button" style={styles.barButton}>
          <Text style={styles.barText}>‹ My courses</Text>
        </Pressable>
        <Pressable onPress={() => setReporting(true)} accessibilityRole="button" style={styles.barButton}>
          <Text style={styles.barText}>Report</Text>
        </Pressable>
        {TEST_TOOLS && (
          <Pressable
            onPress={() => setShowTimings((s) => !s)}
            accessibilityRole="button"
            accessibilityLabel="Show timings"
            style={styles.barButton}
          >
            <Text style={styles.barText}>{last ? `${last.ms} ms` : 'timing…'}</Text>
          </Pressable>
        )}
      </View>

      <View style={[styles.provenance, !course.listing.verified && styles.unverified]} accessible>
        <Text style={styles.provenanceText}>{provenanceLine(course.listing)}</Text>
      </View>
      {finished && (
        <Pressable onPress={() => setFinished(null)} style={styles.finished} accessibilityLiveRegion="polite">
          <Text style={styles.finishedText}>{finished}</Text>
        </Pressable>
      )}
      <ReportSheet
        visible={reporting}
        courseId={course.id}
        version={course.listing.version}
        screen={screen.current}
        onClose={() => setReporting(false)}
      />

      {stuck && (
        <View style={styles.stuck} accessibilityLiveRegion="polite">
          <Text style={styles.stuckTitle}>The course hasn't started.</Text>
          {problems.length === 0 ? (
            <Text style={styles.stuckText}>No error was reported. It may still be loading.</Text>
          ) : (
            problems.map((p, i) => (
              <Text key={i} style={styles.stuckText} selectable>
                {p}
              </Text>
            ))
          )}
          <Text style={styles.stuckText} selectable>
            {uri}
            {'\n'}Access: {folder}
          </Text>
          <Pressable
            onPress={() => {
              setProblems([]);
              setAttempt((a) => a + 1);
            }}
            accessibilityRole="button"
            style={styles.crashButton}
          >
            <Text style={styles.barText}>Try again</Text>
          </Pressable>
        </View>
      )}

      {showTimings && (
        <View style={styles.timings}>
          {timings.length === 0 && <Text style={styles.timingRow}>Waiting for the first screen…</Text>}
          {timings.map((t, i) => (
            <Text key={i} style={styles.timingRow}>
              {t.kind === 'firstScreen' ? 'First screen' : 'Page change'} · {t.location} · {t.ms} ms
              {t.kind === 'firstScreen' ? ` (${t.inPageMs} ms inside the page)` : ''}
            </Text>
          ))}
        </View>
      )}

      {crashed ? (
        <View style={styles.crash}>
          <Text style={styles.crashText}>The course stopped ({crashed}). Your progress up to now is saved.</Text>
          <Pressable onPress={onClose} style={styles.crashButton}>
            <Text style={styles.barText}>Back to My courses</Text>
          </Pressable>
        </View>
      ) : (
        <WebView
          key={attempt}
          source={{ uri }}
          onLoadStart={() => note('Loading started')}
          onLoadEnd={() => note('Page loaded')}
          onError={(e) => note(`Couldn't open the page: ${e.nativeEvent.description} (${e.nativeEvent.code})`)}
          onHttpError={(e) => note(`Page error ${e.nativeEvent.statusCode}: ${e.nativeEvent.url}`)}
          originWhitelist={['file://*']}
          injectedJavaScriptBeforeContentLoaded={injected}
          onMessage={onMessage}
          // Local course files load other local files (Adapt reads its JSON
          // with XHR), so file access is on, but only inside this course folder.
          allowFileAccess
          allowFileAccessFromFileURLs
          allowUniversalAccessFromFileURLs={false}
          allowingReadAccessToURL={folder}
          javaScriptEnabled
          domStorageEnabled
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          setSupportMultipleWindows={false}
          webviewDebuggingEnabled={__DEV__}
          // Web links in a course open in the phone's browser, never in the player.
          onShouldStartLoadWithRequest={(req) => {
            if (req.url.startsWith('file://')) return true;
            if (/^(https?|mailto|tel):/.test(req.url)) Linking.openURL(req.url).catch(() => {});
            return false;
          }}
          onRenderProcessGone={() => setCrashed('Android web view ran out of memory')}
          onContentProcessDidTerminate={() => setCrashed('iOS web view stopped')}
          style={styles.web}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  bar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0b4f6c',
    paddingHorizontal: 8,
  },
  barButton: { padding: 12, minHeight: 44, justifyContent: 'center' },
  barText: { color: '#fff', fontSize: 16 },
  provenance: { backgroundColor: '#e8f1f5', paddingHorizontal: 12, paddingVertical: 6 },
  unverified: { backgroundColor: '#fdf3e1' },
  provenanceText: { fontSize: 13, color: '#123' },
  finished: { backgroundColor: '#e3f4e8', padding: 10 },
  finishedText: { fontSize: 14, color: '#123', fontWeight: '600' },
  timings: { backgroundColor: '#f2f6f8', padding: 8, maxHeight: 180 },
  timingRow: { fontSize: 13, color: '#123', paddingVertical: 2 },
  web: { flex: 1 },
  stuck: { backgroundColor: '#fdf3e1', padding: 12, gap: 6 },
  stuckTitle: { fontSize: 16, fontWeight: '700', color: '#123' },
  stuckText: { fontSize: 13, color: '#123' },
  crash: { flex: 1, padding: 24, justifyContent: 'center' },
  crashText: { fontSize: 16, color: '#123', marginBottom: 16 },
  crashButton: { backgroundColor: '#0b4f6c', padding: 12, borderRadius: 6, alignSelf: 'flex-start' },
});
