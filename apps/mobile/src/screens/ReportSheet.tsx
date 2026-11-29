// "Report this course" (APP-22), opened from the course player.
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { queueReport, REPORTS_ENDPOINT, sendQueuedReports, type SafetyReport } from '../learner/reports';
import { colours, ui } from './ui';

type Props = {
  visible: boolean;
  courseId: string;
  version: string;
  screen: string;
  onClose: () => void;
};

const REASONS: { value: SafetyReport['reason']; label: string }[] = [
  { value: 'unsafe', label: 'It could cause harm' },
  { value: 'wrong', label: 'Something is wrong or out of date' },
  { value: 'broken', label: "Something doesn't work" },
  { value: 'other', label: 'Something else' },
];

export function ReportSheet({ visible, courseId, version, screen, onClose }: Props) {
  const [reason, setReason] = useState<SafetyReport['reason'] | null>(null);
  const [text, setText] = useState('');
  const [done, setDone] = useState(false);

  function close() {
    setReason(null);
    setText('');
    setDone(false);
    onClose();
  }

  function send() {
    if (!reason) return;
    queueReport({ courseId, version, screen, reason, text: text.trim(), createdAt: new Date().toISOString() });
    sendQueuedReports().catch(() => {});
    setDone(true);
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} presentationStyle="pageSheet">
      <ScrollView contentContainerStyle={[ui.page, styles.sheet]} keyboardShouldPersistTaps="handled">
        <Text style={ui.h1} accessibilityRole="header">Report this course</Text>
        {done ? (
          <>
            <Text style={ui.note}>
              Thank you. {REPORTS_ENDPOINT
                ? "We'll send your report the next time you're connected. A reviewer looks at every report."
                : 'This test version keeps your report on the phone; it will be sent once reporting is switched on.'}
            </Text>
            <Pressable onPress={close} accessibilityRole="button" style={ui.button}>
              <Text style={ui.buttonText}>Back to the course</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={ui.note}>
              Your report goes to our reviewers with the course name and the screen you were on. Your name and
              details are not included.
            </Text>
            <Text style={[ui.label, styles.gap]}>What's the problem?</Text>
            {REASONS.map((r) => (
              <Pressable
                key={r.value}
                onPress={() => setReason(r.value)}
                accessibilityRole="radio"
                accessibilityState={{ checked: reason === r.value }}
                style={[styles.option, reason === r.value && styles.optionOn]}
              >
                <Text style={styles.mark}>{reason === r.value ? '◉' : '○'}</Text>
                <Text style={styles.optionText}>{r.label}</Text>
              </Pressable>
            ))}
            <Text style={[ui.label, styles.gap]}>Tell us more (optional)</Text>
            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              maxLength={1000}
              style={[ui.input, styles.multiline]}
              placeholder="What did you see?"
            />
            <View style={styles.row}>
              <Pressable onPress={close} accessibilityRole="button" style={[ui.button, styles.secondary]}>
                <Text style={[ui.buttonText, styles.secondaryText]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={send}
                disabled={!reason}
                accessibilityRole="button"
                accessibilityState={{ disabled: !reason }}
                style={[ui.button, styles.grow, !reason && styles.disabled]}
              >
                <Text style={ui.buttonText}>Send report</Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingTop: 24 },
  gap: { marginTop: 16 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colours.line,
    borderRadius: 6,
    padding: 12,
    marginBottom: 8,
    minHeight: 48,
  },
  optionOn: { borderColor: colours.brand, backgroundColor: colours.paleBrand },
  mark: { fontSize: 18, width: 30, color: colours.brand },
  optionText: { flex: 1, fontSize: 16, color: colours.text },
  multiline: { minHeight: 100, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 12 },
  grow: { flex: 1 },
  secondary: { backgroundColor: '#fff', borderWidth: 1, borderColor: colours.brand, paddingHorizontal: 20 },
  secondaryText: { color: colours.brand },
  disabled: { opacity: 0.4 },
});
