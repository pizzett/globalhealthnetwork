// Native versions of four Adapt components, enough to compare speed with the
// web view fairly: text, graphic, accordion and multiple choice (mcq).
// Every other component shows a placeholder naming it. That gap is the real
// cost of the native option: pptx2scorm has about 20 layouts to rebuild.
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Html, plain } from './Html';
import type { NativeComponent } from './courseData';

export const NATIVE_COMPONENTS = ['text', 'graphic', 'accordion', 'mcq'] as const;

type Props = { c: NativeComponent; imageBase: string };

function Heading({ c }: { c: NativeComponent }) {
  const title = plain(c.displayTitle || '');
  if (!title) return null;
  return (
    <Text style={styles.h} accessibilityRole="header">
      {title}
    </Text>
  );
}

function Instruction({ c }: { c: NativeComponent }) {
  return c.instruction ? <Text style={styles.instruction}>{plain(c.instruction)}</Text> : null;
}

function TextComponent({ c }: Props) {
  return (
    <View>
      <Heading c={c} />
      <Html html={c.body} />
    </View>
  );
}

function GraphicComponent({ c, imageBase }: Props) {
  const g = c._graphic ?? {};
  const src = g.small || g.large || g.src;
  const [ratio, setRatio] = useState(4 / 3);
  if (!src) return null;
  return (
    <View>
      <Heading c={c} />
      <Html html={c.body} />
      <Image
        source={{ uri: imageBase + src }}
        accessibilityLabel={g.alt || undefined}
        accessible={!!g.alt}
        style={[styles.image, { aspectRatio: ratio }]}
        resizeMode="contain"
        onLoad={(e) => {
          const { width, height } = e.nativeEvent.source;
          if (width && height) setRatio(width / height);
        }}
      />
    </View>
  );
}

function AccordionComponent({ c }: Props) {
  const [open, setOpen] = useState<number | null>(c._shouldExpandFirstItem ? 0 : null);
  const items: { title: string; body: string }[] = c._items ?? [];
  return (
    <View>
      <Heading c={c} />
      <Html html={c.body} />
      <Instruction c={c} />
      {items.map((item, i) => (
        <View key={i} style={styles.accItem}>
          <Pressable
            onPress={() => setOpen(open === i ? null : i)}
            accessibilityRole="button"
            accessibilityState={{ expanded: open === i }}
            style={styles.accButton}
          >
            <Text style={styles.accTitle}>{plain(item.title)}</Text>
            <Text style={styles.accIcon}>{open === i ? '−' : '+'}</Text>
          </Pressable>
          {open === i && (
            <View style={styles.accBody}>
              <Html html={item.body} />
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

function McqComponent({ c }: Props) {
  const items: { text: string; _shouldBeSelected: boolean; feedback?: string }[] = c._items ?? [];
  const many = (c._selectable ?? 1) > 1;
  const [chosen, setChosen] = useState<number[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const correct =
    submitted && items.every((it, i) => it._shouldBeSelected === chosen.includes(i));
  const fb = c._feedback ?? {};
  const showFeedback = c._canShowFeedback !== false;

  function toggle(i: number) {
    if (submitted) return;
    if (many) setChosen(chosen.includes(i) ? chosen.filter((x) => x !== i) : [...chosen, i]);
    else setChosen([i]);
  }

  return (
    <View>
      <Heading c={c} />
      <Html html={c.body} />
      <Instruction c={c} />
      {items.map((it, i) => {
        const on = chosen.includes(i);
        return (
          <Pressable
            key={i}
            onPress={() => toggle(i)}
            accessibilityRole={many ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: on, disabled: submitted }}
            style={[styles.option, on && styles.optionOn]}
          >
            <Text style={styles.optionMark}>{many ? (on ? '☑' : '☐') : on ? '◉' : '○'}</Text>
            <Text style={styles.optionText}>{plain(it.text)}</Text>
          </Pressable>
        );
      })}
      {!submitted ? (
        <Pressable
          disabled={chosen.length === 0}
          onPress={() => setSubmitted(true)}
          accessibilityRole="button"
          style={[styles.submit, chosen.length === 0 && styles.disabled]}
        >
          <Text style={styles.submitText}>Submit</Text>
        </Pressable>
      ) : (
        <View>
          {showFeedback && (
            <View style={[styles.feedback, correct ? styles.right : styles.wrong]} accessibilityLiveRegion="polite">
              <Text style={styles.feedbackText}>
                {plain(correct ? fb.correct ?? 'Correct.' : fb._incorrect?.final ?? 'Not quite.')}
              </Text>
            </View>
          )}
          {(c._attempts ?? 1) > 1 && !correct && (
            <Pressable
              onPress={() => {
                setSubmitted(false);
                setChosen([]);
              }}
              accessibilityRole="button"
              style={styles.submit}
            >
              <Text style={styles.submitText}>Try again</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

function Unsupported({ c }: Props) {
  return (
    <View style={styles.unsupported}>
      <Text style={styles.unsupportedText}>
        {plain(c.displayTitle || '') || c._id}: “{c._component}” isn't in the native spike.
      </Text>
    </View>
  );
}

export function NativeComponentView(props: Props) {
  switch (props.c._component) {
    case 'text':
      return <TextComponent {...props} />;
    case 'graphic':
      return <GraphicComponent {...props} />;
    case 'accordion':
      return <AccordionComponent {...props} />;
    case 'mcq':
      return <McqComponent {...props} />;
    default:
      return <Unsupported {...props} />;
  }
}

const styles = StyleSheet.create({
  h: { fontSize: 20, fontWeight: '700', color: '#0b4f6c', marginBottom: 10 },
  instruction: { fontSize: 14, fontStyle: 'italic', color: '#4a5a64', marginBottom: 10 },
  image: { width: '100%', borderRadius: 6, backgroundColor: '#eef2f4' },
  accItem: { borderTopWidth: 1, borderTopColor: '#d5dee3' },
  accButton: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, minHeight: 48 },
  accTitle: { flex: 1, fontSize: 16, fontWeight: '600', color: '#1b2730' },
  accIcon: { fontSize: 22, color: '#0b4f6c', width: 28, textAlign: 'center' },
  accBody: { paddingBottom: 8 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#c4d0d6',
    borderRadius: 6,
    padding: 12,
    marginBottom: 8,
    minHeight: 48,
  },
  optionOn: { borderColor: '#0b4f6c', backgroundColor: '#e8f1f5' },
  optionMark: { fontSize: 18, width: 30, color: '#0b4f6c' },
  optionText: { flex: 1, fontSize: 16, color: '#1b2730' },
  submit: { backgroundColor: '#0b4f6c', borderRadius: 6, padding: 14, alignItems: 'center', marginTop: 4, minHeight: 48 },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  feedback: { borderRadius: 6, padding: 12, marginTop: 4, marginBottom: 8 },
  right: { backgroundColor: '#e3f4e8' },
  wrong: { backgroundColor: '#fdeceb' },
  feedbackText: { fontSize: 15, color: '#1b2730' },
  unsupported: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#b0bec5', borderRadius: 6, padding: 12 },
  unsupportedText: { fontSize: 14, color: '#5a6a74' },
});
