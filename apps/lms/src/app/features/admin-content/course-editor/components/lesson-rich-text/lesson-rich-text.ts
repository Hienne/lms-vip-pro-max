import {
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  type ElementRef,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { COURSE_LIMITS, type BodyFormat } from '@lms/contracts';
import {
  Alert,
  AlertAction,
  Button,
  Card,
  Icon,
  IconButton,
  type IconName,
  Textarea,
} from '@lms/ui';
import {
  history,
  redo as redoHistory,
  undo as undoHistory,
} from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { type Command, EditorState, type Transaction } from 'prosemirror-state';
import { isInTable } from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import {
  initProseMirrorDoc,
  redo as redoOwn,
  undo as undoOwn,
  yCursorPlugin,
  ySyncPlugin,
  ySyncPluginKey,
  yUndoPlugin,
  yUndoPluginKey,
} from 'y-prosemirror';
import {
  cleanLessonHtml,
  lessonEditorHtml,
  lessonImageIds,
} from '../../../../../shared/content/markdown/lesson-html';
import { LessonImages } from '../../../../../shared/content/markdown/lesson-images';
import type { AssetValue } from '../../course-draft';
import type { LiveText } from '../../data-access/live-text/live-text';
import type { TextSlot } from '../../data-access/live-text/live-text.store';
import { LessonInlineMediaStore } from '../../data-access/lesson-inline-media.store';
import {
  activeFormats,
  FORMAT_COMMANDS,
  type Format,
  insertBlocks,
  insertCode,
  insertImage,
  insertTable,
  lessonPlugins,
  TABLE_COMMANDS,
} from './lesson-commands';
import { lessonNodeViews } from './lesson-node-views';
import {
  lessonDocHtml,
  lessonSchema,
  parseLessonHtml,
  tidyLessonDom,
} from './lesson-schema';
import { MarkdownImport } from './markdown-import';
import { embeddedImages, scriptsAsCode } from './pasted-html';

const undo: Command = (state, dispatch) =>
  yUndoPluginKey.getState(state)
    ? undoOwn(state)
    : undoHistory(state, dispatch);
const redo: Command = (state, dispatch) =>
  yUndoPluginKey.getState(state)
    ? redoOwn(state)
    : redoHistory(state, dispatch);

/** Somebody else's cursor with their name, which screen readers get from the list of people. */
function cursorOf({ name }: { name: string }, document: Document): HTMLElement {
  const cursor = document.createElement('span');
  cursor.className = 'lesson-cursor';
  cursor.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'lesson-cursor__name';
  label.textContent = name;
  cursor.append(label);
  // Near the right edge the name would be cut off, so it opens to the left of the cursor there.
  document.defaultView?.requestAnimationFrame(() => {
    const edge = cursor.closest('.ProseMirror')?.getBoundingClientRect().right;
    if (edge !== undefined && label.getBoundingClientRect().right > edge)
      label.classList.add('lesson-cursor__name--before');
  });
  return cursor;
}

interface Tool {
  readonly icon: IconName;
  readonly label: string;
  readonly command: Command;
  /** Set for a button that shows whether the format holds at the cursor. */
  readonly format?: Format;
}

const format = (name: Format, icon: IconName, label: string): Tool => ({
  icon,
  label,
  format: name,
  command: FORMAT_COMMANDS[name],
});

const TOOLS: readonly Tool[] = [
  format('bold', 'bold', 'Bold (Ctrl+B)'),
  format('italic', 'italic', 'Italic (Ctrl+I)'),
  format('underline', 'underline', 'Underline (Ctrl+U)'),
  format('heading', 'heading-2', 'Heading'),
  format('bulletList', 'list', 'Bulleted list'),
  format('orderedList', 'list-ordered', 'Numbered list'),
  { icon: 'undo-2', label: 'Undo (Ctrl+Z)', command: undo },
  { icon: 'redo-2', label: 'Redo (Ctrl+Y)', command: redo },
];

/**
 * The text of a lesson, written in ProseMirror. The value stays what is stored (Markdown and plain
 * text included) until the author changes something; from then on it is HTML.
 */
@Component({
  selector: 'app-lesson-rich-text',
  imports: [
    Alert,
    AlertAction,
    Button,
    Card,
    Icon,
    IconButton,
    LessonImages,
    MarkdownImport,
    Textarea,
  ],
  providers: [LessonInlineMediaStore],
  templateUrl: './lesson-rich-text.html',
  styleUrls: [
    '../lesson-form/lesson-text-editor.scss',
    '../../../../../shared/content/markdown/lesson-html.scss',
    './lesson-rich-text.scss',
  ],
  encapsulation: ViewEncapsulation.None,
})
export class LessonRichText implements FormValueControl<string> {
  readonly value = model('');
  readonly touched = model(false);
  readonly disabled = input(false);
  readonly invalid = input(false);
  readonly format = input<BodyFormat>('markdown');
  readonly ownerOrgId = input<number>();
  readonly assets = input<readonly AssetValue[]>([]);
  /** How the text is written: together with others, or by version with the lesson. */
  readonly slot = input<TextSlot>({ mode: 'off' });
  /** The others who have this lesson open. */
  readonly others = input<readonly string[]>([]);
  readonly retry = output();
  readonly imageAdded = output<AssetValue>();
  readonly uploadingChange = output<boolean>();

  protected readonly tools = TOOLS;
  protected readonly media = inject(LessonInlineMediaStore);
  protected readonly sourceMode = signal(false);
  protected readonly sourceText = signal('');
  protected readonly previewMode = signal(false);
  protected readonly markdownOpen = signal(false);
  protected readonly blank = signal(false);
  protected readonly inTable = signal(false);
  protected readonly selected = signal<ReadonlySet<Format>>(new Set());
  /** The live text on screen, also after it ended, unless it goes on by version. */
  protected readonly live = computed(() => {
    const slot = this.slot();
    if (slot.mode !== 'live') return null;
    return slot.text.ended$() === 'off' ? null : slot.text;
  });
  private readonly liveHtml = signal('');
  /** The text as HTML, wherever it is kept. */
  protected readonly html = computed(() =>
    this.live() ? this.liveHtml() : this.value(),
  );
  protected readonly markdownRoom = computed(
    () =>
      COURSE_LIMITS.body -
      (this.live()
        ? this.liveHtml()
        : lessonEditorHtml(this.value(), this.format(), this.document)
      ).length,
  );
  protected readonly imageIds = computed(() =>
    this.live()
      ? lessonImageIds(this.liveHtml(), this.document)
      : this.assets().map((asset) => asset.assetId),
  );
  /** Nobody types before the text is open: the server would not take what was typed. */
  protected readonly locked = computed(() => {
    const { mode } = this.slot();
    return (
      this.disabled() ||
      mode === 'opening' ||
      mode === 'failed' ||
      !!this.live()?.ended$()
    );
  });
  /** Everybody else here, by the lesson they opened or by their cursor. */
  protected readonly here = computed(() => [
    ...new Set([...this.others(), ...(this.live()?.others$() ?? [])]),
  ]);
  /** The HTML source replaces the whole text, so it is for somebody who is alone in it. */
  protected readonly sourceClosed = computed(() =>
    this.live() && this.here().length
      ? `Không mở được mã HTML khi ${this.here().join(', ')} đang mở bài này.`
      : null,
  );
  protected readonly failure = computed(() => {
    const slot = this.slot();
    return slot.mode === 'failed' ? slot.message : '';
  });
  /** Why the text on screen is not saved although the connection is fine. */
  protected readonly problem = computed(() => {
    switch (this.live()?.problem$()) {
      case 'long':
        return `Nội dung dài hơn ${COURSE_LIMITS.body.toLocaleString('vi-VN')} ký tự nên chưa lưu vào bài học được. Hãy rút gọn hoặc chuyển bớt sang khối khác.`;
      case 'images':
        return 'Nội dung có quá nhiều ảnh nên chưa lưu vào bài học được. Mỗi khối dùng tối đa 20 ảnh.';
      case 'size':
        return 'Đoạn vừa thêm quá lớn nên chưa gửi được. Chữ của bạn vẫn ở đây; hãy hoàn tác rồi thêm từng phần nhỏ hơn.';
      default:
        return null;
    }
  });
  /** Where the author's words are, in words. */
  protected readonly liveState = computed(() => {
    const live = this.live();
    if (!live || live.ended$()) return '';
    if (live.publishing$())
      return 'Đang xuất bản khóa học. Chữ bạn gõ lúc này được giữ trên máy này';
    if (!live.connected$())
      return live.atRisk$()
        ? 'Mất kết nối'
        : 'Mất kết nối, chữ của bạn được giữ trên máy này';
    return live.unsent$() ? 'Đang lưu' : 'Đã lưu';
  });

  private readonly document = inject(DOCUMENT);
  private readonly editor =
    viewChild.required<ElementRef<HTMLElement>>('editor');
  private view: EditorView | undefined;
  /** The body the editor shows, so that only a change from outside replaces it. */
  private shown: { value: string; format: BodyFormat } | undefined;
  private shownLive: LiveText | null = null;

  constructor() {
    afterRenderEffect(() => {
      this.uploadingChange.emit(this.media.pending$());
    });
    afterRenderEffect({
      write: () => {
        const live = this.live();
        if (live) {
          if (this.shownLive !== live) untracked(() => this.showLive(live));
          return;
        }
        const value = this.value();
        const format = this.format();
        // In the source mode the text area holds the newest text; leaving it brings it here.
        if (this.sourceMode()) return;
        if (this.shown?.value === value && this.shown.format === format) return;
        untracked(() => this.show(value, format));
      },
    });
    afterRenderEffect({
      write: () => {
        const editable = !this.locked() && !this.previewMode();
        this.view?.setProps({ editable: () => editable });
      },
    });
    // Typing together ended here: what is on screen goes on with the lesson, saved by version.
    afterRenderEffect(() => {
      const slot = this.slot();
      if (slot.mode !== 'live') return;
      if (slot.text.ended$() === 'off')
        untracked(() => this.value.set(slot.text.html()));
    });
    // Somebody came in: what was written in the source goes into the text before they type.
    afterRenderEffect(() => {
      if (this.sourceClosed() && this.sourceMode())
        untracked(() => this.leaveSource());
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.live() && this.sourceMode()) this.leaveSource();
      this.view?.destroy();
    });
  }

  focus(): void {
    this.view?.focus();
  }

  /** Opens a stored body. The history starts again: undo must not bring another body back. */
  private show(value: string, format: BodyFormat): void {
    this.shown = { value, format };
    this.shownLive = null;
    const state = EditorState.create({
      doc: parseLessonHtml(
        lessonEditorHtml(value, format, this.document),
        this.document,
      ),
      plugins: [
        history(),
        keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo }),
        ...lessonPlugins(),
      ],
    });
    this.display(state);
  }

  /** Opens a text several people type in. Its history holds only what is typed here. */
  private showLive(live: LiveText): void {
    this.shownLive = live;
    this.shown = undefined;
    const { doc, mapping } = initProseMirrorDoc(live.fragment, lessonSchema);
    this.display(
      EditorState.create({
        doc,
        plugins: [
          ySyncPlugin(live.fragment, { mapping }),
          yCursorPlugin(live.awareness, {
            cursorBuilder: (user) => cursorOf(user, this.document),
            selectionBuilder: () => ({ class: 'lesson-cursor__selection' }),
          }),
          yUndoPlugin(),
          keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo }),
          ...lessonPlugins((tr) => !!tr.getMeta(ySyncPluginKey)),
        ],
      }),
    );
    this.liveHtml.set(live.html());
  }

  private display(state: EditorState): void {
    if (this.view) this.view.updateState(state);
    else this.view = this.open(state);
    this.showState(state);
  }

  private open(state: EditorState): EditorView {
    return new EditorView(
      { mount: this.editor().nativeElement },
      {
        state,
        editable: () => !this.locked() && !this.previewMode(),
        nodeViews: lessonNodeViews(this.document),
        dispatchTransaction: (tr) => this.apply(tr),
        transformPastedHTML: (html) => this.pastedHtml(html),
        handlePaste: (_view, event, slice) => {
          const clipboard = event.clipboardData;
          const files = Array.from(clipboard?.files ?? []).filter((file) =>
            file.type.startsWith('image/'),
          );
          const images = files.length
            ? files
            : embeddedImages(
                clipboard?.getData('text/html') ?? '',
                this.document,
              );
          // After the text of the same paste, which ProseMirror inserts when this returns.
          if (images.length) queueMicrotask(() => this.uploadImages(images));
          return !slice.size;
        },
        // A dropped file would otherwise replace the page.
        handleDrop: (_view, event) => {
          const files = !!event.dataTransfer?.files.length;
          if (files) event.preventDefault();
          return files;
        },
      },
    );
  }

  private apply(tr: Transaction): void {
    // The shared text reports to the editor a moment later, also to one that has just closed.
    if (!this.view || this.view.isDestroyed) return;
    const state = this.view.state.apply(tr);
    this.view.updateState(state);
    this.showState(state);
    if (!tr.docChanged) return;
    const value = lessonDocHtml(state.doc, this.document);
    if (this.shownLive) {
      this.liveHtml.set(value);
      return;
    }
    this.shown = { value, format: 'html' };
    this.value.set(value);
  }

  private showState(state: EditorState): void {
    const { doc } = state;
    this.blank.set(
      doc.childCount === 1 &&
        doc.child(0).type === lessonSchema.nodes['paragraph'] &&
        !doc.child(0).content.size,
    );
    this.inTable.set(isInTable(state));
    const active = activeFormats(state);
    const before = untracked(this.selected);
    if (
      active.size !== before.size ||
      [...active].some((name) => !before.has(name))
    )
      this.selected.set(active);
  }

  /** Copied from this editor, the HTML keeps the mark ProseMirror needs to join it to the text. */
  private pastedHtml(html: string): string {
    if (html.includes('data-pm-slice')) return html;
    const root = this.document.createElement('div');
    root.innerHTML = cleanLessonHtml(html, this.document);
    tidyLessonDom(root);
    return root.innerHTML;
  }

  protected run({ command }: { command: Command }): void {
    const view = this.view;
    if (!view || this.locked()) return;
    view.focus();
    command(view.state, view.dispatch, view);
  }

  protected extendTable(by: keyof typeof TABLE_COMMANDS): void {
    this.run({ command: TABLE_COMMANDS[by] });
  }

  protected insertTable(): void {
    this.insert(insertTable);
  }

  protected insertCode(): void {
    this.insert(insertCode);
  }

  private insert(build: (state: EditorState) => Transaction): void {
    this.run({
      command: (state, dispatch) => {
        dispatch?.(build(state).scrollIntoView());
        return true;
      },
    });
  }

  protected pickedImages(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.uploadImages(Array.from(input.files ?? []));
    input.value = '';
  }

  private uploadImages(files: readonly File[]): void {
    this.media.upload(
      files,
      this.ownerOrgId(),
      lessonImageIds(this.html(), this.document).length,
      (asset) => {
        // The images of a live text are read from the text itself.
        if (!this.live()) this.imageAdded.emit(asset);
        this.insert((state) =>
          insertImage(state, asset.assetId, 'Ảnh bài học'),
        );
      },
    );
  }

  protected toggleSource(): void {
    if (this.sourceClosed()) return;
    this.previewMode.set(false);
    this.markdownOpen.set(false);
    if (this.sourceMode()) {
      this.leaveSource();
      return;
    }
    this.sourceText.set(
      this.view ? lessonDocHtml(this.view.state.doc, this.document) : '',
    );
    this.sourceMode.set(true);
  }

  protected sourceChanged(text: string): void {
    this.sourceText.set(text);
    if (this.live()) return;
    this.value.set(this.sourceHtml());
    this.touched.set(true);
  }

  private sourceHtml(): string {
    return cleanLessonHtml(
      scriptsAsCode(this.sourceText(), this.document),
      this.document,
    );
  }

  /** One step in the history, so that undo brings back the text before the source was edited. */
  private leaveSource(): void {
    const view = this.view;
    this.sourceMode.set(false);
    if (!view) return;
    const doc = parseLessonHtml(this.sourceHtml(), this.document);
    if (doc.eq(view.state.doc)) {
      // Typed and typed back: the text area may still have written the same body another way.
      if (this.shown)
        this.shown = { value: this.value(), format: this.format() };
      return;
    }
    view.dispatch(
      view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content),
    );
  }

  protected togglePreview(): void {
    if (this.sourceMode()) this.leaveSource();
    this.markdownOpen.set(false);
    this.previewMode.update((value) => !value);
  }

  protected openMarkdown(): void {
    if (this.locked() || this.media.pending$()) return;
    if (this.sourceMode()) this.leaveSource();
    this.previewMode.set(false);
    this.markdownOpen.update((value) => !value);
  }

  protected insertMarkdown(html: string): void {
    const doc = parseLessonHtml(html, this.document);
    this.insert((state) => insertBlocks(state, doc.children));
    this.markdownOpen.set(false);
    this.touched.set(true);
  }
}
