// Reads the Adapt course data that pptx2scorm writes (course/en/*.json) so the
// native player spike can draw the same course without a web view.
//
// The PRD makes the templated deck the source of truth and packages build
// artefacts, so a native player would read whatever the compiler emits. For the
// spike that is Adapt's JSON as it is today.
import { Directory, File } from 'expo-file-system';

type Raw = Record<string, any> & { _id: string; _parentId?: string };

export type NativeComponent = Raw & { _component: string };
export type NativeBlock = { id: string; title: string; components: NativeComponent[] };
export type NativePage = { id: string; title: string; body: string; duration?: string; blocks: NativeBlock[] };
export type NativeCourse = { title: string; body: string; pages: NativePage[]; imageBase: string };

function readJson(dir: Directory, name: string): Raw[] {
  return JSON.parse(new File(dir, name).textSync());
}

export function loadNativeCourse(courseRoot: Directory): NativeCourse {
  const en = new Directory(courseRoot, 'course', 'en');
  const course = JSON.parse(new File(en, 'course.json').textSync()) as Raw;
  const pages = readJson(en, 'contentObjects.json').filter((c) => c._type === 'page');
  const articles = readJson(en, 'articles.json');
  const blocks = readJson(en, 'blocks.json');
  const components = readJson(en, 'components.json') as NativeComponent[];

  const byParent = <T extends Raw>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of list) {
      const k = x._parentId ?? '';
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(x);
    }
    return m;
  };
  const articlesOf = byParent(articles);
  const blocksOf = byParent(blocks);
  const componentsOf = byParent(components);

  return {
    title: course.displayTitle || course.title || 'Course',
    body: course.body || '',
    imageBase: courseRoot.uri.replace(/\/?$/, '/'),
    pages: pages.map((p) => ({
      id: p._id,
      title: p.displayTitle || p.title,
      body: p.body || '',
      duration: p.duration,
      blocks: (articlesOf.get(p._id) ?? []).flatMap((a) =>
        (blocksOf.get(a._id) ?? []).map((b) => ({
          id: b._id,
          title: b.displayTitle || '',
          components: componentsOf.get(b._id) ?? [],
        })),
      ),
    })),
  };
}
