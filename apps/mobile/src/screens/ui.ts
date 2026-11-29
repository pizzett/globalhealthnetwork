// Shared styles for the app's own screens (not the course player).
import { StyleSheet } from 'react-native';

export const colours = {
  brand: '#0b4f6c',
  text: '#1b2730',
  muted: '#4a5a64',
  line: '#d5dee3',
  error: '#8a1c1c',
  paleBrand: '#e8f1f5',
};

export const ui = StyleSheet.create({
  page: { padding: 16, paddingTop: 56, paddingBottom: 48 },
  back: { paddingVertical: 10, minHeight: 44, alignSelf: 'flex-start' },
  backText: { fontSize: 16, color: colours.brand, fontWeight: '600' },
  h1: { fontSize: 26, fontWeight: '700', color: colours.brand, marginBottom: 4 },
  h2: { fontSize: 18, fontWeight: '700', color: colours.brand, marginTop: 28, marginBottom: 8 },
  note: { fontSize: 15, lineHeight: 21, color: colours.muted, marginVertical: 6 },
  hint: { fontSize: 13, color: colours.muted, marginTop: 4 },
  label: { fontSize: 15, fontWeight: '600', color: colours.text, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#b8c6cd',
    borderRadius: 6,
    padding: 12,
    fontSize: 16,
    minHeight: 48,
    color: colours.text,
  },
  error: { fontSize: 14, color: colours.error, marginTop: 6 },
  button: {
    backgroundColor: colours.brand,
    borderRadius: 6,
    padding: 14,
    marginTop: 20,
    minHeight: 48,
    alignItems: 'center',
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  card: { borderWidth: 1, borderColor: colours.line, borderRadius: 8, padding: 14, marginTop: 12 },
  cardTitle: { fontSize: 17, fontWeight: '600', color: colours.text },
  cardMeta: { fontSize: 14, color: '#556', marginTop: 4 },
});
