// A deliberately small HTML renderer for course text: paragraphs, lists,
// bold, italic, links and line breaks, which is what pptx2scorm writes for the
// four spike layouts. Anything else is shown as its text.
import { Linking, StyleSheet, Text, View, type TextStyle } from 'react-native';
import type { ReactNode } from 'react';

type Node = { tag: string; attrs: Record<string, string>; children: Node[] } | string;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Plain text of an HTML string (for headings and labels). */
export function plain(html: string): string {
  return decode(html.replace(/<span class="aria-label">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '')).trim();
}

const VOID = new Set(['br', 'img', 'hr']);

function parse(html: string): Node[] {
  const root: Node = { tag: 'root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<\/?([a-z0-9]+)([^>]*)>|([^<]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1] as Exclude<Node, string>;
    if (m[3] !== undefined) {
      top.children.push(decode(m[3]));
      continue;
    }
    const tag = m[1].toLowerCase();
    if (m[0][1] === '/') {
      for (let i = stack.length - 1; i > 0; i--) {
        if ((stack[i] as Exclude<Node, string>).tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const attrs: Record<string, string> = {};
    m[2].replace(/([a-z-]+)="([^"]*)"/gi, (_, k: string, v: string) => ((attrs[k.toLowerCase()] = decode(v)), ''));
    const node: Node = { tag, attrs, children: [] };
    top.children.push(node);
    if (!VOID.has(tag) && !m[0].endsWith('/>')) stack.push(node);
  }
  return (root as Exclude<Node, string>).children;
}

function inline(nodes: Node[], key = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`;
    if (typeof n === 'string') return n;
    if (n.tag === 'br') return '\n';
    if (n.attrs.class === 'aria-label') return null; // screen-reader-only words in Adapt
    const kids = inline(n.children, k + '.');
    switch (n.tag) {
      case 'strong':
      case 'b':
        return <Text key={k} style={styles.bold}>{kids}</Text>;
      case 'em':
      case 'i':
        return <Text key={k} style={styles.italic}>{kids}</Text>;
      case 'a':
        return (
          <Text key={k} style={styles.link} accessibilityRole="link" onPress={() => n.attrs.href && Linking.openURL(n.attrs.href)}>
            {kids}
          </Text>
        );
      default:
        return <Text key={k}>{kids}</Text>;
    }
  });
}

const BLOCK = new Set(['p', 'ul', 'ol', 'div', 'h1', 'h2', 'h3', 'h4', 'blockquote']);

function blocks(nodes: Node[], style: TextStyle | undefined, key = ''): ReactNode[] {
  const out: ReactNode[] = [];
  let run: Node[] = [];
  const flush = () => {
    if (run.some((n) => typeof n !== 'string' || n.trim())) {
      out.push(<Text key={`${key}t${out.length}`} style={[styles.p, style]}>{inline(run, `${key}r${out.length}.`)}</Text>);
    }
    run = [];
  };
  nodes.forEach((n, i) => {
    if (typeof n === 'string' || !BLOCK.has(n.tag)) {
      run.push(n);
      return;
    }
    flush();
    const k = `${key}${i}`;
    if (n.tag === 'ul' || n.tag === 'ol') {
      const items = n.children.filter((c): c is Exclude<Node, string> => typeof c !== 'string' && c.tag === 'li');
      out.push(
        <View key={k} style={styles.list}>
          {items.map((li, j) => (
            <View key={j} style={styles.li}>
              <Text style={[styles.p, style, styles.bullet]}>{n.tag === 'ol' ? `${j + 1}.` : '•'}</Text>
              <Text style={[styles.p, style, styles.liText]}>{inline(li.children, `${k}.${j}.`)}</Text>
            </View>
          ))}
        </View>,
      );
    } else if (n.tag === 'p' || /^h\d$/.test(n.tag)) {
      out.push(<Text key={k} style={[styles.p, style, n.tag !== 'p' && styles.bold]}>{inline(n.children, `${k}.`)}</Text>);
    } else {
      out.push(...blocks(n.children, style, `${k}.`));
    }
  });
  flush();
  return out;
}

export function Html({ html, style }: { html: string; style?: TextStyle }) {
  if (!html) return null;
  return <View>{blocks(parse(html), style)}</View>;
}

const styles = StyleSheet.create({
  p: { fontSize: 16, lineHeight: 24, color: '#1b2730', marginBottom: 10 },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  link: { color: '#0b6ea8', textDecorationLine: 'underline' },
  list: { marginBottom: 6 },
  li: { flexDirection: 'row' },
  bullet: { width: 22 },
  liText: { flex: 1, marginBottom: 4 },
});
