import {
  DOMParser,
  DOMSerializer,
  Schema,
  type MarkSpec,
  type Node as ProseNode,
  type NodeSpec,
} from 'prosemirror-model';
import {
  cleanLessonHtml,
  lessonImageId,
} from '../../../../../shared/content/markdown/lesson-html';

/**
 * Raised whenever a node, a mark or an attribute is added, removed or means something else. Two
 * pages with different numbers must not write the same live text: the older one would silently drop
 * what it does not know.
 */
export const LESSON_SCHEMA_VERSION = 1;

const BLOCKS = 'p,div,h2,h3,h4,ul,ol,blockquote,pre,table';

const span = (cell: HTMLElement, name: string): number => {
  const value = Number(cell.getAttribute(name));
  return Number.isInteger(value) && value > 1 && value <= 100 ? value : 1;
};

const cell = (tag: 'td' | 'th'): NodeSpec => ({
  content: 'block+',
  isolating: true,
  tableRole: tag === 'th' ? 'header_cell' : 'cell',
  attrs: {
    colspan: { default: 1 },
    rowspan: { default: 1 },
    // Asked for by prosemirror-tables; a lesson has no column widths.
    colwidth: { default: null },
  },
  parseDOM: [
    {
      tag,
      getAttrs: (element) => ({
        colspan: span(element, 'colspan'),
        rowspan: span(element, 'rowspan'),
      }),
    },
  ],
  toDOM: ({ attrs }) => [
    tag,
    {
      ...(attrs['colspan'] > 1 ? { colspan: attrs['colspan'] } : {}),
      ...(attrs['rowspan'] > 1 ? { rowspan: attrs['rowspan'] } : {}),
    },
    0,
  ],
});

const mark = (...tags: string[]): MarkSpec => ({
  parseDOM: tags.map((tag) => ({ tag })),
  toDOM: () => [tags[0], 0],
});

/** What a lesson may hold: the same vocabulary as `cleanLessonHtml` and the lesson API. */
export const lessonSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      content: 'inline*',
      group: 'block',
      parseDOM: [
        { tag: 'p' },
        {
          tag: 'div',
          getAttrs: (element) => (element.querySelector(BLOCKS) ? false : null),
        },
      ],
      toDOM: () => ['p', 0],
    },
    heading: {
      attrs: { level: { default: 2 } },
      content: 'inline*',
      group: 'block',
      defining: true,
      parseDOM: [2, 3, 4].map((level) => ({
        tag: `h${level}`,
        attrs: { level },
      })),
      toDOM: (node) => [`h${node.attrs['level']}`, 0],
    },
    blockquote: {
      content: 'block+',
      group: 'block',
      defining: true,
      parseDOM: [{ tag: 'blockquote' }],
      toDOM: () => ['blockquote', 0],
    },
    code_block: {
      content: 'text*',
      // Older lessons hold code with bold parts: they stay.
      marks: '_',
      group: 'block',
      code: true,
      defining: true,
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }],
      toDOM: () => ['pre', ['code', 0]],
    },
    bullet_list: {
      content: 'list_item+',
      group: 'block',
      parseDOM: [{ tag: 'ul' }],
      toDOM: () => ['ul', 0],
    },
    ordered_list: {
      content: 'list_item+',
      group: 'block',
      parseDOM: [{ tag: 'ol' }],
      toDOM: () => ['ol', 0],
    },
    list_item: {
      content: 'block+',
      defining: true,
      parseDOM: [{ tag: 'li' }],
      toDOM: () => ['li', 0],
    },
    // The caption and the part a row belongs to are attributes: prosemirror-tables wants a table to
    // hold rows and nothing else.
    table: {
      content: 'table_row+',
      group: 'block',
      tableRole: 'table',
      isolating: true,
      attrs: { caption: { default: '' } },
      parseDOM: [
        { tag: 'caption', ignore: true },
        {
          tag: 'table',
          getAttrs: (element) => ({
            caption:
              Array.from(element.children).find(
                (child) => child.localName === 'caption',
              )?.innerHTML ?? '',
          }),
        },
      ],
      toDOM: () => ['table', ['tbody', 0]],
    },
    table_row: {
      content: '(table_cell | table_header)*',
      tableRole: 'row',
      attrs: { section: { default: 'tbody' } },
      parseDOM: [
        {
          tag: 'tr',
          getAttrs: (element) => {
            const part = element.parentElement?.localName;
            return {
              section: part === 'thead' || part === 'tfoot' ? part : 'tbody',
            };
          },
        },
      ],
      toDOM: () => ['tr', 0],
    },
    table_cell: cell('td'),
    table_header: cell('th'),
    text: { group: 'inline' },
    hard_break: {
      inline: true,
      group: 'inline',
      selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM: () => ['br'],
    },
    image: {
      inline: true,
      group: 'inline',
      draggable: true,
      attrs: { assetId: {}, alt: { default: '' } },
      parseDOM: [
        {
          tag: 'img',
          getAttrs: (element) => {
            const id = lessonImageId(element);
            return id === null
              ? false
              : {
                  assetId: String(id),
                  alt: element.getAttribute('alt')?.slice(0, 255) ?? '',
                };
          },
        },
      ],
      toDOM: (node) => [
        'img',
        { 'data-asset-id': node.attrs['assetId'], alt: node.attrs['alt'] },
      ],
    },
  },
  marks: {
    link: {
      attrs: { href: {} },
      inclusive: false,
      parseDOM: [
        {
          tag: 'a[href]',
          getAttrs: (element) => {
            const href = element.getAttribute('href')?.trim() ?? '';
            return /^https?:\/\//i.test(href) ? { href } : false;
          },
        },
      ],
      toDOM: (link) => ['a', { href: link.attrs['href'] }, 0],
    },
    strong: mark('strong', 'b'),
    em: mark('em', 'i'),
    underline: mark('u'),
    strike: mark('s', 'strike'),
    code: {
      code: true,
      // The `code` inside a `pre` is the code block itself.
      parseDOM: [
        { tag: 'pre code', skip: true, priority: 60 },
        { tag: 'code' },
      ],
      toDOM: () => ['code', 0],
    },
  },
});

const isBlock = (node: Node | null): boolean =>
  node instanceof Element && node.matches(`${BLOCKS},li,td,th`);

/** Rewrites, in place, the shapes browsers and older editors leave but a document tree cannot hold. */
export function tidyLessonDom(root: HTMLElement): void {
  const document = root.ownerDocument;
  for (const list of root.querySelectorAll('ul,ol')) {
    const parent = list.parentElement;
    if (parent === root || !parent || !/^(ul|ol)$/.test(parent.localName))
      continue;
    // A list directly in a list belongs to the item before it.
    let item = list.previousElementSibling;
    if (item?.localName !== 'li') {
      item = document.createElement('li');
      list.before(item);
    }
    item.append(list);
  }
  for (const br of root.querySelectorAll('pre br')) br.replaceWith('\n');
  // The `br` a browser needs to give an empty or a last line its height is not a line break.
  for (const br of root.querySelectorAll('br')) {
    const next = br.nextSibling;
    const previous = br.previousSibling;
    const last =
      !next ||
      isBlock(next) ||
      (next instanceof Text && !next.data.trim() && !next.nextSibling);
    if (!last) continue;
    if (
      previous
        ? !isBlock(previous) && br.parentElement !== root
        : isBlock(br.parentElement)
    )
      br.remove();
  }
}

/** The document of a stored body, which must be HTML. What the API would remove is not in it. */
export function parseLessonHtml(html: string, document: Document): ProseNode {
  const root = document.createElement('div');
  root.innerHTML = cleanLessonHtml(html, document);
  tidyLessonDom(root);
  return DOMParser.fromSchema(lessonSchema).parse(root);
}

/** The body to store; empty when the document holds no text, image or table. */
export function lessonDocHtml(doc: ProseNode, document: Document): string {
  const root = document.createElement('div');
  root.append(
    DOMSerializer.fromSchema(lessonSchema).serializeFragment(doc.content, {
      document,
    }),
  );
  const tables: ProseNode[] = [];
  doc.descendants((node) => {
    if (node.type === lessonSchema.nodes['table']) tables.push(node);
  });
  root.querySelectorAll('table').forEach((element, index) => {
    const table = tables[index];
    const rows = Array.from(element.querySelector('tbody')?.children ?? []);
    element.replaceChildren();
    const caption = lessonCaption(table, document);
    if (caption) element.append(caption);
    let part: HTMLElement | undefined;
    rows.forEach((row, at) => {
      const section = String(table.child(at).attrs['section']);
      if (part?.localName !== section) {
        part = document.createElement(section);
        element.append(part);
      }
      part.append(row);
    });
  });
  // An item with one line stays `<li>text</li>`, the shape stored lessons have.
  for (const item of root.querySelectorAll('li')) {
    const [first, ...rest] = Array.from(item.children);
    if (
      first?.localName === 'p' &&
      rest.every((child) => /^(ul|ol)$/.test(child.localName))
    )
      first.replaceWith(...first.childNodes);
  }
  for (const paragraph of root.querySelectorAll('p'))
    if (!paragraph.childNodes.length)
      paragraph.append(document.createElement('br'));
  return root.textContent?.trim() || root.querySelector('img,table')
    ? root.innerHTML
    : '';
}

/** The caption of a table. Cleaned here too: with live text its HTML comes from another page. */
export function lessonCaption(
  table: ProseNode,
  document: Document,
): HTMLElement | null {
  const html = cleanLessonHtml(String(table.attrs['caption']), document);
  if (!html) return null;
  const caption = document.createElement('caption');
  caption.innerHTML = html;
  return caption;
}
