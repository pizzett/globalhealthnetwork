// What the app is, how it treats the learner's data, and where to get help.
// App Review asks for a privacy policy and support contact inside the app too.
import { Linking, Pressable, ScrollView, Text } from 'react-native';
import Constants from 'expo-constants';
import { PRIVACY_URL, SUPPORT_URL } from '../config';
import { ui } from './ui';

export function AboutScreen({ onClose }: { onClose: () => void }) {
  const name = Constants.expoConfig?.name ?? 'EachOne';
  const version = Constants.expoConfig?.version ?? '';

  return (
    <ScrollView contentContainerStyle={ui.page}>
      <Pressable onPress={onClose} accessibilityRole="button" style={ui.back}>
        <Text style={ui.backText}>‹ My courses</Text>
      </Pressable>
      <Text style={ui.h1} accessibilityRole="header">About</Text>
      <Text style={ui.note}>
        {name} gives anyone free short courses on health, safety and education. Learners never pay. Download a course
        once, then use it anywhere, with or without a connection. Each one learns, each one teaches.
      </Text>

      <Text style={ui.h2} accessibilityRole="header">Your information</Text>
      <Text style={ui.note}>
        There is no account. Your details, your progress and your learning record are kept only on this phone. The app
        has no advertising and no tracking.
      </Text>
      <Text style={ui.note}>
        The app goes online only when you ask it to: to show the course list, to download a course, or to send a report
        about a course. A report contains the course, the screen you were on and what you wrote, and nothing that names you.
      </Text>
      <Text style={ui.note}>Removing the app removes everything it stored.</Text>

      <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} accessibilityRole="link" style={ui.button}>
        <Text style={ui.buttonText}>Privacy policy</Text>
      </Pressable>
      <Pressable onPress={() => Linking.openURL(SUPPORT_URL)} accessibilityRole="link" style={ui.button}>
        <Text style={ui.buttonText}>Help and contact</Text>
      </Pressable>

      <Text style={[ui.hint, { marginTop: 28 }]}>Version {version}</Text>
    </ScrollView>
  );
}
