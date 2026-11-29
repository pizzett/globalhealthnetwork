// The learner's record (APP-07): every course completed, with date, score and
// CPD hours. Certificates (APP-08) will be exported from here.
import { Pressable, ScrollView, Text, View } from 'react-native';
import { loadHistory, totalCpdHours } from '../learner/history';
import { ui } from './ui';

const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

export function RecordScreen({ onClose }: { onClose: () => void }) {
  const history = [...loadHistory()].reverse();
  const hours = totalCpdHours(history);

  return (
    <ScrollView contentContainerStyle={ui.page}>
      <Pressable onPress={onClose} accessibilityRole="button" style={ui.back}>
        <Text style={ui.backText}>‹ Back</Text>
      </Pressable>
      <Text style={ui.h1} accessibilityRole="header">My learning record</Text>
      <Text style={ui.note}>
        Kept only on this phone. If you delete the app or lose your phone, this record goes with it, so export a
        certificate for anything you need to keep.
      </Text>
      {history.length > 0 && (
        <Text style={ui.note}>
          {history.length} {history.length === 1 ? 'course' : 'courses'} completed · {hours} CPD{' '}
          {hours === 1 ? 'hour' : 'hours'}
        </Text>
      )}
      {history.length === 0 && <Text style={ui.note}>Courses you complete will appear here.</Text>}
      {history.map((a, i) => (
        <View key={i} style={ui.card} accessible>
          <Text style={ui.cardTitle}>{a.title}</Text>
          <Text style={ui.cardMeta}>
            {a.result === 'passed' ? 'Passed' : 'Completed'}
            {a.score !== null ? ` · ${a.score}%` : ''} · {dateFormat.format(new Date(a.completedAt))}
          </Text>
          <Text style={ui.cardMeta}>
            {a.sponsor} · version {a.version}
            {a.cpdHours ? ` · ${a.cpdHours} CPD ${a.cpdHours === 1 ? 'hour' : 'hours'}` : ''}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}
