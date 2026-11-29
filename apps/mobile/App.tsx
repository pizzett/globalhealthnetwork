import { useEffect, useRef, useState } from 'react';
import { Platform, SafeAreaView, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { PlayerScreen } from './src/screens/PlayerScreen';
import { NativePlayerScreen } from './src/screens/NativePlayerScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { RecordScreen } from './src/screens/RecordScreen';
import { CatalogueScreen } from './src/screens/CatalogueScreen';
import { AboutScreen } from './src/screens/AboutScreen';
import { recordTiming } from './src/player/timings';
import type { InstalledCourse } from './src/courses/store';

export type PlayerKind = 'webview' | 'native';

// A handful of screens, so plain state rather than a router for now.
export default function App() {
  const [open, setOpen] = useState<{ course: InstalledCourse; player: PlayerKind } | null>(null);
  const [page, setPage] = useState<'library' | 'profile' | 'record' | 'catalogue' | 'about'>('library');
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
      ) : page === 'profile' ? (
        <ProfileScreen onClose={() => setPage('library')} />
      ) : page === 'catalogue' ? (
        <CatalogueScreen onClose={() => setPage('library')} />
      ) : page === 'about' ? (
        <AboutScreen onClose={() => setPage('library')} />
      ) : page === 'record' ? (
        <RecordScreen onClose={() => setPage('library')} />
      ) : (
        <LibraryScreen
          onOpen={(course, player) => setOpen({ course, player })}
          onProfile={() => setPage('profile')}
          onRecord={() => setPage('record')}
          onCatalogue={() => setPage('catalogue')}
          onAbout={() => setPage('about')}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: '#fff' } });
