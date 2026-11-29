// The learner's profile (APP-02), kept only on this phone.
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { loadProfile, parseBirthYear, saveProfile, type Profile } from '../learner/profile';
import { ui } from './ui';

export function ProfileScreen({ onClose }: { onClose: () => void }) {
  const [p, setP] = useState<Profile>(() => loadProfile());
  const [year, setYear] = useState(p.birthYear ? String(p.birthYear) : '');
  const [error, setError] = useState<string | null>(null);

  function save() {
    const birthYear = year.trim() ? parseBirthYear(year) : null;
    if (year.trim() && birthYear === null) {
      setError('Enter the four-digit year you were born, such as 1990.');
      return;
    }
    saveProfile({ ...p, name: p.name.trim(), profession: p.profession.trim(), birthYear });
    onClose();
  }

  return (
    <ScrollView contentContainerStyle={ui.page} keyboardShouldPersistTaps="handled">
      <Pressable onPress={onClose} accessibilityRole="button" style={ui.back}>
        <Text style={ui.backText}>‹ Back</Text>
      </Pressable>
      <Text style={ui.h1} accessibilityRole="header">My details</Text>
      <Text style={ui.note}>
        These stay on this phone. Your name and profession appear on your certificates. Nothing here is sent to
        us or to course sponsors.
      </Text>

      <Field label="Your name, as it should appear on certificates">
        <TextInput value={p.name} onChangeText={(name) => setP({ ...p, name })} style={ui.input} autoComplete="name" />
      </Field>
      <Field label="Profession or role">
        <TextInput value={p.profession} onChangeText={(profession) => setP({ ...p, profession })} style={ui.input} />
      </Field>
      <Field label="Staff or member numbers (optional)">
        <TextInput
          value={p.memberNumbers}
          onChangeText={(memberNumbers) => setP({ ...p, memberNumbers })}
          style={ui.input}
          autoCapitalize="characters"
        />
      </Field>
      <Field label="Year you were born (optional)">
        <TextInput
          value={year}
          onChangeText={(t) => {
            setYear(t);
            setError(null);
          }}
          keyboardType="number-pad"
          maxLength={4}
          style={ui.input}
          accessibilityHint="Some courses are only for people over a certain age"
        />
        <Text style={ui.hint}>Some courses are rated for adults. We only use this to show the courses that suit you.</Text>
        {error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
      </Field>

      <Pressable onPress={save} accessibilityRole="button" style={ui.button}>
        <Text style={ui.buttonText}>Save</Text>
      </Pressable>
    </ScrollView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={ui.label}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ field: { marginTop: 16 } });
