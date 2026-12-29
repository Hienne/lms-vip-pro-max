import {
  baseKeymap,
  chainCommands,
  exitCode,
  setBlockType,
  toggleMark,
} from 'prosemirror-commands';
import { gapCursor } from 'prosemirror-gapcursor';
import { keymap } from 'prosemirror-keymap';
import {
  type Node as ProseNode,
  type NodeType,
  type ResolvedPos,
  Slice,
} from 'prosemirror-model';
import {
  liftListItem,
  sinkListItem,
  splitListItem,
  wrapInList,
} from 'prosemirror-schema-list';
import {
  type Command,
  type EditorState,
  Plugin,
  TextSelection,
  type Transaction,
} from 'prosemirror-state';
import {
  addColumnAfter,
  addRowAfter,
  goToNextCell,
  isInTable,
  selectedRect,
  tableEditing,
} from 'prosemirror-tables';
import { lessonSchema } from './lesson-schema';

const { nodes, marks } = lessonSchema;

const listTypes: readonly NodeType[] = [
  nodes['bullet_list'],
  nodes['ordered_list'],
];

/** The list the selection is in, innermost first. */
function listAround(
  $pos: ResolvedPos,
): { node: ProseNode; pos: number } | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (listTypes.includes(node.type)) return { node, pos: $pos.before(depth) };
  }
  return null;
}

/** Makes a list, turns a list of the other kind into this one, or leaves a list of this kind. */
function toggleList(type: NodeType): Command {
  return (state, dispatch) => {
    const list = listAround(state.selection.$from);
    if (!list) return wrapInList(type)(state, dispatch);
    if (list.node.type === type)
      return liftListItem(nodes['list_item'])(state, dispatch);
    dispatch?.(state.tr.setNodeMarkup(list.pos, type));
    return true;
  };
}

const toggleHeading: Command = (state, dispatch) =>
  inHeading(state)
    ? setBlockType(nodes['paragraph'])(state, dispatch)
    : setBlockType(nodes['heading'], { level: 2 })(state, dispatch);

const inHeading = ({ selection }: EditorState): boolean =>
  selection.$from.parent.type === nodes['heading'] &&
  selection.$from.parent.attrs['level'] === 2;

/** The formatting buttons, by the name the toolbar gives them. Undo and redo come from the page. */
export const FORMAT_COMMANDS = {
  bold: toggleMark(marks['strong']),
  italic: toggleMark(marks['em']),
  underline: toggleMark(marks['underline']),
  heading: toggleHeading,
  bulletList: toggleList(nodes['bullet_list']),
  orderedList: toggleList(nodes['ordered_list']),
} satisfies Record<string, Command>;
export type Format = keyof typeof FORMAT_COMMANDS;

/** Which formats hold where the cursor is. */
export function activeFormats(state: EditorState): ReadonlySet<Format> {
  const { from, to, empty, $from } = state.selection;
  const has = (name: string) => {
    const type = marks[name];
    return empty
      ? !!type.isInSet(state.storedMarks ?? $from.marks())
      : state.doc.rangeHasMark(from, to, type);
  };
  const list = listAround($from)?.node.type;
  const active: Format[] = [];
  if (has('strong')) active.push('bold');
  if (has('em')) active.push('italic');
  if (has('underline')) active.push('underline');
  if (inHeading(state)) active.push('heading');
  if (list === nodes['bullet_list']) active.push('bulletList');
  if (list === nodes['ordered_list']) active.push('orderedList');
  return new Set(active);
}

/** Puts blocks where the cursor is, with an empty line below them to write on. */
export function insertBlocks(
  state: EditorState,
  blocks: readonly ProseNode[],
): Transaction {
  const tr = state.tr;
  const { $from, $to } = state.selection;
  const fragment = nodes['doc'].create(null, blocks).content;
  const emptyLine =
    $from.sameParent($to) &&
    $from.parent.type === nodes['paragraph'] &&
    !$from.parent.content.size;
  const at = emptyLine ? $from.before() : null;
  const end = tr.mapping.maps.length;
  if (at !== null) tr.replaceWith(at, $from.after(), fragment);
  else tr.replaceRange($from.pos, $to.pos, new Slice(fragment, 0, 0));
  const after = tr.mapping.slice(end).map($to.pos, 1);
  const $after = tr.doc.resolve(Math.min(after, tr.doc.content.size));
  if (!$after.nodeAfter && $after.depth === 0)
    tr.insert($after.pos, nodes['paragraph'].create());
  tr.setSelection(TextSelection.near(tr.doc.resolve(after), 1));
  return tr;
}

export const CODE_PLACEHOLDER = '// Nhập hoặc dán đoạn mã tại đây';

/** A code block with its hint selected, so that the first key replaces it. */
export function insertCode(state: EditorState): Transaction {
  const code = nodes['code_block'].create(
    null,
    lessonSchema.text(CODE_PLACEHOLDER),
  );
  const tr = insertBlocks(state, [code]);
  const at = insertedAt(tr, code.type);
  return tr.setSelection(
    TextSelection.create(tr.doc, at, at + CODE_PLACEHOLDER.length),
  );
}

/** Where the content of the first node of `type` starts, among what `insertBlocks` just put in. */
function insertedAt(tr: Transaction, type: NodeType): number {
  let start = tr.doc.content.size;
  tr.mapping.maps[0].forEach((_from, _to, inserted) => {
    start = Math.min(start, inserted);
  });
  let at = -1;
  tr.doc.descendants((node, pos) => {
    if (at < 0 && pos >= start && node.type === type) at = pos + 1;
    return at < 0;
  });
  return at;
}

/** A table of three by three with the cursor in its first cell. */
export function insertTable(state: EditorState): Transaction {
  const cells = ['Ô 1', 'Ô 2', 'Ô 3'].map((text) =>
    nodes['table_cell'].create(
      null,
      nodes['paragraph'].create(null, lessonSchema.text(text)),
    ),
  );
  const rows = Array.from({ length: 3 }, () =>
    nodes['table_row'].create(null, cells),
  );
  const table = nodes['table'].create(null, rows);
  const tr = insertBlocks(state, [table]);
  return tr.setSelection(
    TextSelection.near(tr.doc.resolve(insertedAt(tr, table.type))),
  );
}

/** An image after the selection; below the block when the cursor is where no image fits, as in code. */
export function insertImage(
  state: EditorState,
  assetId: number,
  alt: string,
): Transaction {
  const image = nodes['image'].create({ assetId: String(assetId), alt });
  const { $to } = state.selection;
  const { parent } = $to;
  if (
    parent.inlineContent &&
    parent.canReplaceWith($to.index(), $to.index(), image.type)
  )
    return state.tr.insert($to.pos, image);
  const below = $to.depth ? $to.after(1) : state.doc.content.size;
  return state.tr.insert(below, nodes['paragraph'].create(null, image));
}

/** A new row belongs to the part of the table its neighbours are in: a head has one place. */
const addRow: Command = (state, dispatch) => {
  if (!isInTable(state)) return false;
  const { tableStart, table, bottom } = selectedRect(state);
  const part = (row: number) =>
    row < table.childCount ? table.child(row).attrs['section'] : null;
  const current = part(bottom - 1);
  const section =
    current === 'thead' && part(bottom) !== 'thead' ? 'tbody' : current;
  return addRowAfter(state, (tr) => {
    let at = tableStart;
    for (let row = 0; row < bottom; row++) at += table.child(row).nodeSize;
    // Cells that span the new row grow by an attribute only, so positions above it do not move.
    dispatch?.(tr.setNodeAttribute(at, 'section', section));
  });
};

export const TABLE_COMMANDS = { row: addRow, column: addColumnAfter };

const lineBreak: Command = chainCommands(exitCode, (state, dispatch) => {
  dispatch?.(
    state.tr
      .replaceSelectionWith(nodes['hard_break'].create())
      .scrollIntoView(),
  );
  return true;
});

/**
 * Tab moves inside a table only, and leaves the editor everywhere else, so that nobody who works by
 * keyboard gets stuck. Lists go deeper with Ctrl+] and back with Ctrl+[.
 */
const keys = keymap({
  'Mod-b': FORMAT_COMMANDS.bold,
  'Mod-i': FORMAT_COMMANDS.italic,
  'Mod-u': FORMAT_COMMANDS.underline,
  Enter: splitListItem(nodes['list_item']),
  'Shift-Enter': lineBreak,
  'Mod-]': sinkListItem(nodes['list_item']),
  'Mod-[': liftListItem(nodes['list_item']),
  Tab: goToNextCell(1),
  'Shift-Tab': goToNextCell(-1),
});

/**
 * prosemirror-tables completes a table whose rows have different lengths. Only what this person
 * does may cause that: with live text every page would add the same missing cells.
 */
function tables(isOthers: (tr: Transaction) => boolean): Plugin {
  const { spec } = tableEditing();
  const complete = spec.appendTransaction;
  return new Plugin({
    ...spec,
    appendTransaction(transactions, before, after) {
      return transactions.some(isOthers)
        ? null
        : complete?.call(this, transactions, before, after);
    },
  });
}

/** Everything but the history, which differs between one person and several. */
export function lessonPlugins(
  isOthers: (tr: Transaction) => boolean = () => false,
): Plugin[] {
  return [keys, keymap(baseKeymap), gapCursor(), tables(isOthers)];
}
