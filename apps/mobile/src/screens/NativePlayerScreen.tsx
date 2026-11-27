// Phase 0 native player spike: the same installed course, drawn with React
// Native views from the course data instead of in a web view. Timed the same
// way as the web view player so the two can be compared on the same phone.
import { useMemo, useRef, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { courseDir, type InstalledCourse } from '../courses/store';
import { loadNativeCourse, type NativePage } from '../native/courseData';
import { NativeComponentView } from '../native/components';
import { Html, plain } from '../native/Html';
import { recordTiming, type Timing } from '../player/timings';

type Props = { course: InstalledCourse; onClose: () => void };

export function NativePlayerScreen({ course, onClose }: Props) {
  // What is being timed: the first screen, then each page change. It ends
  // when the new list has been laid out and painted twice.
  const pending = useRef<{ kind: Timing['kind']; start: number; location: string } | null>({
    kind: 'firstScreen',
    start: Date.now(),
    location: 'start',
  });
  const [page, setPage] = useState<NativePage | null>(null);
  const [last, setLast] = useState<number | null>(null);

  const loaded = useMemo(() => {
    try {
      return { data: loadNativeCourse(courseDir(course.id)), error: null };
    } catch (e) {
      return { data: null, error: String((e as Error).message ?? e) };
    }
  }, [course.id]);
  const { data, error } = loaded;

  function onPainted() {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const ms = Date.now() - p.start;
        setLast(ms);
        recordTiming({
          kind: p.kind,
          ms,
          location: p.location,
          courseId: `${course.id} (native)`,
          platform: Platform.OS,
          at: new Date().toISOString(),
        });
      }),
    );
  }

  function go(p: NativePage | null) {
    pending.current = { kind: 'pageChange', start: Date.now(), location: p ? p.id : 'menu' };
    setPage(p);
  }

  if (error || !data) {
    return (
      <View style={styles.root}>
        <Bar onClose={onClose} label="Native spike" ms={null} />
        <Text style={styles.error}>Couldn't read the course data: {error}</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <Bar
        onClose={page ? () => go(null) : onClose}
        backLabel={page ? '‹ Menu' : '‹ Library'}
        label="Native spike"
        ms={last}
      />
      {page ? (
        <FlatList
          key={page.id}
          data={page.blocks}
          keyExtractor={(b) => b.id}
          onLayout={onPainted}
          initialNumToRender={4}
          windowSize={7}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.pageHead}>
              <Text style={styles.pageTitle} accessibilityRole="header">{plain(page.title)}</Text>
              <Html html={page.body} />
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.block}>
              {item.components.map((c) => (
                <View key={c._id} style={styles.component}>
                  <NativeComponentView c={c} imageBase={data.imageBase} />
                </View>
              ))}
            </View>
          )}
        />
      ) : (
        <FlatList
          key="menu"
          data={data.pages}
          keyExtractor={(p) => p.id}
          onLayout={onPainted}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.pageHead}>
              <Text style={styles.pageTitle} accessibilityRole="header">{plain(data.title)}</Text>
              <Html html={data.body} />
            </View>
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => go(item)} accessibilityRole="button" style={styles.menuItem}>
              <Text style={styles.menuTitle}>{plain(item.title)}</Text>
              {item.duration ? <Text style={styles.menuMeta}>Duration: {item.duration}</Text> : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

function Bar({ onClose, backLabel = '‹ Library', label, ms }: { onClose: () => void; backLabel?: string; label: string; ms: number | null }) {
  return (
    <View style={styles.bar}>
      <Pressable onPress={onClose} accessibilityRole="button" style={styles.barButton}>
        <Text style={styles.barText}>{backLabel}</Text>
      </Pressable>
      <Text style={styles.barText}>
        {label}
        {ms !== null ? ` · ${ms} ms` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  bar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#4a2f6c',
    paddingHorizontal: 8,
    paddingRight: 16,
  },
  barButton: { padding: 12, minHeight: 44, justifyContent: 'center' },
  barText: { color: '#fff', fontSize: 16 },
  list: { padding: 16, paddingBottom: 48 },
  pageHead: { marginBottom: 12 },
  pageTitle: { fontSize: 24, fontWeight: '700', color: '#0b4f6c', marginBottom: 8 },
  block: { marginBottom: 20 },
  component: { marginBottom: 12 },
  menuItem: { borderWidth: 1, borderColor: '#d5dee3', borderRadius: 8, padding: 16, marginBottom: 12, minHeight: 48 },
  menuTitle: { fontSize: 18, fontWeight: '600', color: '#1b2730' },
  menuMeta: { fontSize: 14, color: '#556', marginTop: 4 },
  error: { padding: 24, fontSize: 16, color: '#8a1c1c' },
});
