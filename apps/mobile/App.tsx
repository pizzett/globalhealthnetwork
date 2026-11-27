import { useEffect, useRef, useState } from 'react';
import { Platform, SafeAreaView, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { PlayerScreen } from './src/screens/PlayerScreen';
import { NativePlayerScreen } from './src/screens/NativePlayerScreen';
import { recordTiming } from './src/player/timings';
import type { InstalledCourse } from './src/courses/store';

export type PlayerKind = 'webview' | 'native';

// Three screens only, so plain state rather than a router for the prototype.
export default function App() {
  const [open, setOpen] = useState<{ course: InstalledCourse; player: PlayerKind } | null>(null);
  const timedStart = useRef(false);

  useEffect(() => {
    if (timedStart.current) return;
    timedStart.current = true;
    const start = (globalThis as { __GHLN_JS_START__?: number }).__GHLN_JS_START__;
    if (start) {
      requestAnimationFrame(() =>
        recordTiming({ kind: 'appStart', ms: Date.now() - start, platform: Platform.OS, at: new Date().toISOString() }),
      );
    }
  }, []);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style={open ? 'light' : 'dark'} />
      {open?.player === 'webview' ? (
        <PlayerScreen course={open.course} onClose={() => setOpen(null)} />
      ) : open?.player === 'native' ? (
        <NativePlayerScreen course={open.course} onClose={() => setOpen(null)} />
      ) : (
        <LibraryScreen onOpen={(course, player) => setOpen({ course, player })} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: '#fff' } });
