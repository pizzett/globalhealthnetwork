// Plays an installed course offline in a web view (the "Adapt in a web view"
// option from the PRD's Phase 0). The course is unmodified pptx2scorm output.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Directory, File, Paths } from 'expo-file-system';
import { BRIDGE_SOURCE } from '../player/bridge.generated';
import { courseDir, launchUri, loadRecord, saveRecord, type InstalledCourse } from '../courses/store';
import { recordTiming, type Timing } from '../player/timings';
import { courseFileUrl, courseOrigin, isCourseUrl } from '../player/courseOrigin';
import { provenanceLine } from '../courses/listing';
import { noteIfFinished } from '../learner/history';
import { ReportSheet } from './ReportSheet';
import { TEST_TOOLS } from '../config';

type Props = { course: InstalledCourse; onClose: () => void };

// Android serves the course from its own origin, answered from the course
// folder only, so the web view has no file access at all (APP-05, see
// courseOrigin.ts). iOS opens it from file://, with reads limited to the
// course folder.
const ANDROID = Platform.OS === 'android';

type BridgeMessage =
  | { type: 'commit'; cmi: Record<string, string> }
  | { type: 'initialize' | 'finish' }
  | { type: 'firstScreen' | 'pageChange'; ms: number; location: string }
  | { type: 'error'; message: string }
  | { type: 'hello'; phase: string }
  | { type: 'open'; url: string }
  | { type: 'diag'; [k: string]: unknown };

// Run in the page after it loads, to see how far the course got. It answers
// two ways (an app message and a link the app catches), in case one of them
// is what's broken.
const PROBE = `(function () {
  var s;
  try {
    var b = document.body;
    s = JSON.stringify({
      type: 'diag',
      ready: document.readyState,
      bridge: window.__ghlnBridge || 'none',
      api: typeof window.API,
      rn: !!window.ReactNativeWebView,
      seed: !!window.__GHLN_SEED__,
      require: typeof window.require,
      jquery: typeof window.$,
      scripts: document.scripts.length,
      body: b ? b.innerHTML.length : -1,
      classes: document.documentElement.className.slice(0, 160),
      errors: (window.__ghlnErrors || []).slice(-4)
    });
  } catch (e) {
    s = JSON.stringify({ type: 'diag', failed: String(e) });
  }
  try { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s); } catch (e) {}
  try {
    var f = document.createElement('iframe');
    f.style.display = 'none';
    f.src = 'ghlndiag:' + encodeURIComponent(s);
    document.documentElement.appendChild(f);
  } catch (e) {}
})();
true;`;

function describeDiag(d: Record<string, unknown>): string {
  const { type: _t, ...rest } = d;
  return Object.entries(rest)
    .map(([k, v]) => `${k}=${Array.isArray(v) ? (v.length ? v.join(' | ') : 'none') : String(v)}`)
    .join(', ');
}

// What's actually in the installed course folder (TestFlight diagnosis).
function checkFiles(dir: Directory): string {
  try {
    let count = 0;
    const walk = (d: Directory, depth: number) => {
      for (const item of d.list()) {
        if (item instanceof Directory) {
          if (depth < 8) walk(item, depth + 1);
        } else count++;
      }
    };
    walk(dir, 0);
    // Compare with the signed manifest's file list, which names every file.
    let expected: string[] = [];
    const m = new File(dir, 'ghln', 'manifest.json');
    if (m.exists) expected = Object.keys(JSON.parse(m.textSync()).files ?? {});
    const missing = expected.filter((k) => !new File(dir, ...k.split('/')).exists);
    const folders = [...new Set(missing.map((k) => k.split('/')[0]))];
    return (
      `Files on phone: ${count} of ${expected.length + 2}. ` +
      (missing.length ? `Missing ${missing.length}, in: ${folders.join(', ')}` : 'None missing.')
    );
  } catch (e) {
    return `Couldn't list course files: ${String(e)}`;
  }
}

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
  // A document the course opened (PDF, image, video), shown over the course.
  const [viewing, setViewing] = useState<string | null>(null);
  // A file of this course (and nothing else on the phone).
  const isLocal = (url: string) => (ANDROID ? isCourseUrl(url, course.id) : url.startsWith('file://'));
  const openOutside = (url: string) => {
    if (isLocal(url)) setViewing(url);
    else if (/^(https?|mailto|tel):/.test(url)) Linking.openURL(url).catch(() => {});
  };
  const note = (p: string) => setProblems((prev) => [...prev, p].slice(-12));
  const web = useRef<{ injectJavaScript: (script: string) => void } | null>(null);
  const probe = () => web.current?.injectJavaScript(PROBE);

  useEffect(() => {
    started.current = false;
    setStuck(false);
    const t = setTimeout(() => {
      if (started.current) return;
      setStuck(true);
      note(checkFiles(courseDir(course.id)));
      note('Checking the page…');
      probe();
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
  // The same bridge again after the page loads, in case the first copy didn't
  // run. It does nothing if the first copy is already there.
  const injectedLate = useMemo(() => `window.__ghlnLate = 1;\n${injected}`, [injected]);

  const uri = ANDROID ? courseFileUrl(course.id, course.launch) : launchUri(course);
  const origins = ANDROID ? [courseOrigin(course.id)] : ['file://*'];
  // Try again widens file access to the app's documents folder, in case the
  // course folder alone isn't enough on this phone (TestFlight diagnosis).
  // iOS only: Android never has file access.
  const folder = attempt % 2 === 0 ? courseDir(course.id).uri : Paths.document.uri;

  function onMessage(e: WebViewMessageEvent) {
    let msg: BridgeMessage;
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'hello') {
      note(`Bridge running (${msg.phase})`);
      return;
    }
    if (msg.type === 'open') {
      openOutside(msg.url);
      return;
    }
    if (msg.type === 'diag') {
      note(`Page check (app message): ${describeDiag(msg)}`);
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
          <ScrollView style={styles.stuckList}>
            {problems.map((p, i) => (
              <Text key={i} style={styles.stuckText} selectable>
                {p}
              </Text>
            ))}
          <Text style={styles.stuckText} selectable>
            {uri}
            {'\n'}Access: {ANDROID ? 'this course only' : folder}
          </Text>
          </ScrollView>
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
          ref={web as never}
          source={{ uri }}
          onLoadStart={() => note('Loading started')}
          onLoadEnd={() => note('Page loaded')}
          onError={(e) => note(`Couldn't open the page: ${e.nativeEvent.description} (${e.nativeEvent.code})`)}
          onHttpError={(e) => note(`Page error ${e.nativeEvent.statusCode}: ${e.nativeEvent.url}`)}
          originWhitelist={origins}
          injectedJavaScriptBeforeContentLoaded={injected}
          injectedJavaScript={injectedLate}
          onMessage={onMessage}
          // iOS: local course files load other local files (Adapt reads its
          // JSON with XHR), so file access is on, but only inside this course
          // folder. Android: off; the course comes from its own origin.
          allowFileAccess={!ANDROID}
          allowFileAccessFromFileURLs={!ANDROID}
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
            if (req.url.startsWith('ghlndiag:')) {
              let text = req.url.slice('ghlndiag:'.length);
              try {
                text = describeDiag(JSON.parse(decodeURIComponent(text)));
              } catch {}
              note(`Page check (link): ${text}`);
              return false;
            }
            if (isLocal(req.url)) {
              // The course page itself (and its frames) load as normal. Any
              // other page the course tries to replace itself with opens in
              // the viewer instead, so the learner can always get back.
              const path = (u: string) => u.split('#')[0].split('?')[0];
              const top = (req as { isTopFrame?: boolean }).isTopFrame !== false;
              if (!top || path(req.url) === path(uri)) return true;
              setViewing(req.url);
              return false;
            }
            // Other files on the phone are never opened.
            if (req.url.startsWith('file://')) return false;
            if (/^(https?|mailto|tel):/.test(req.url)) Linking.openURL(req.url).catch(() => {});
            return false;
          }}
          onOpenWindow={(e) => openOutside(e.nativeEvent.targetUrl)}
          onRenderProcessGone={() => setCrashed('Android web view ran out of memory')}
          onContentProcessDidTerminate={() => setCrashed('iOS web view stopped')}
          style={styles.web}
        />
      )}
      <Modal visible={viewing !== null} animationType="slide" onRequestClose={() => setViewing(null)}>
        <View style={styles.root}>
          <View style={[styles.bar, styles.viewerBar]}>
            <Pressable onPress={() => setViewing(null)} accessibilityRole="button" style={styles.barButton}>
              <Text style={styles.barText}>‹ Back to course</Text>
            </Pressable>
          </View>
          {viewing && (
            <WebView
              source={{ uri: viewing }}
              originWhitelist={origins}
              allowFileAccess={!ANDROID}
              allowFileAccessFromFileURLs={!ANDROID}
              allowUniversalAccessFromFileURLs={false}
              allowingReadAccessToURL={courseDir(course.id).uri}
              onShouldStartLoadWithRequest={(req) => {
                if (isLocal(req.url)) return true;
                if (req.url.startsWith('file://')) return false;
                if (/^(https?|mailto|tel):/.test(req.url)) Linking.openURL(req.url).catch(() => {});
                return false;
              }}
              style={styles.web}
            />
          )}
        </View>
      </Modal>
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
  viewerBar: { paddingTop: Platform.OS === 'ios' ? 48 : 0 },
  stuck: { backgroundColor: '#fdf3e1', padding: 12, gap: 6 },
  stuckTitle: { fontSize: 16, fontWeight: '700', color: '#123' },
  stuckText: { fontSize: 13, color: '#123', marginBottom: 4 },
  stuckList: { maxHeight: 320 },
  crash: { flex: 1, padding: 24, justifyContent: 'center' },
  crashText: { fontSize: 16, color: '#123', marginBottom: 16 },
  crashButton: { backgroundColor: '#0b4f6c', padding: 12, borderRadius: 6, alignSelf: 'flex-start' },
});
