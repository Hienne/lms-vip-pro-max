import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import {
  BodyFormatSchema,
  editingEndpoints,
  type LiveDocument,
} from '@lms/contracts';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import * as Y from 'yjs';
import { catchError, EMPTY, firstValueFrom } from 'rxjs';
import { toAppError } from '../../../../../core/errors/app-error';
import { EndpointClient } from '../../../../../core/http/endpoint-client';
import {
  KeptTexts,
  type KeptText,
} from '../../../../../core/session/kept-texts';
import { SessionStore } from '../../../../../core/session/session.store';
import { lessonEditorHtml } from '../../../../../shared/content/markdown/lesson-html';
import {
  LESSON_SCHEMA_VERSION,
  parseLessonHtml,
} from '../../components/lesson-rich-text/lesson-schema';
import { randomId } from '../../random-id';
import {
  EditingChannelStore,
  type DraftPlace,
  type TextEvent,
} from '../editing-channel.store';
import {
  lessonFragment,
  LiveText,
  liveHtml,
  serverDoc,
  toBase64,
} from './live-text';

/** A stored text block and the lesson it is in. */
export interface TextPlace {
  readonly block: number;
  readonly lessonTitle: string;
}

/**
 * How a text block is written. `opening` and `failed`: nobody can type yet, because text typed
 * outside the live text would be lost. `off`: by version, with the lesson. `live`: together.
 */
export type TextSlot =
  | { readonly mode: 'opening' | 'off' }
  | { readonly mode: 'failed'; readonly message: string }
  | { readonly mode: 'live'; readonly text: LiveText };

export interface LiveTextHost {
  readonly courseId: Signal<number | undefined>;
  readonly draft: Signal<DraftPlace | null>;
  /** The text blocks the author has open. */
  readonly open: Signal<readonly TextPlace[]>;
  /** The text blocks the draft holds; `null` until it is read. */
  readonly blocks: Signal<ReadonlyMap<number, string> | null>;
  /** Text that was closed is stored in the course now: the page may read the draft again. */
  readonly stored: () => void;
}

const CREATE_TRIES = 3;
/** A closed text the server does not have yet is tried again this often. */
const LET_GO_MS = 3000;

const isConflict = (error: unknown): boolean =>
  toAppError(error).messageCode === 'LEARNING-CONFLICT';

/**
 * The live texts of the open draft. A text is opened with its lesson and stays until the server has
 * all of it, also after the drawer is closed. Text left in this browser by a closed tab is sent when
 * the draft is open again; what has no text to go to any more is offered to the author.
 */
@Injectable()
export class LiveTextStore {
  private readonly client = inject(EndpointClient);
  private readonly channel = inject(EditingChannelStore);
  private readonly kept = inject(KeptTexts);
  private readonly session = inject(SessionStore);
  private readonly document = inject(DOCUMENT);
  private readonly state = {
    host: signal<LiveTextHost | null>(null),
    slots: signal<ReadonlyMap<number, TextSlot>>(new Map()),
    lost: signal<readonly KeptText[]>([]),
    /** Blocks opened only to send what a closed tab left behind. */
    left: signal<readonly TextPlace[]>([]),
  };
  private readonly closing = new Set<number>();
  private readonly ownIds = new Set<string>();
  private readonly aside = new Set<string>();
  private checkedKept: number | null = null;

  /** How each open text block is written, by the block's id. */
  readonly slots$ = this.state.slots.asReadonly();
  /** Text of this user that has no live text to go to: its draft or block is gone. */
  readonly lost$ = this.state.lost.asReadonly();
  /** Something typed here is neither on the server nor kept in this browser. */
  readonly atRisk$ = computed(() => this.texts().some((t) => t.atRisk$()));

  private readonly texts = computed(() =>
    [...this.state.slots().values()].flatMap((slot) =>
      slot.mode === 'live' ? [slot.text] : [],
    ),
  );
  private readonly draft = computed(() => this.state.host()?.draft() ?? null, {
    equal: (a, b) =>
      a?.courseId === b?.courseId && a?.revisionId === b?.revisionId,
  });
  private readonly wanted = computed(() => [
    ...(this.state.host()?.open() ?? []),
    ...this.state.left(),
  ]);

  /** Another draft, or none: nothing of the one before is written any more. */
  private readonly followDraft = effect((onCleanup) => {
    if (!this.draft()) return;
    onCleanup(() => {
      this.texts().forEach((text) => text.close());
      this.state.slots.set(new Map());
      this.state.left.set([]);
      this.closing.clear();
      // What could not be sent has to go somewhere else now.
      this.checkedKept = null;
    });
  });

  /** Opens the texts of the open lesson, and lets go of the others once the server has them. */
  private readonly followOpen = effect(() => {
    const wanted = this.wanted();
    const draft = this.draft();
    if (!draft) return;
    untracked(() => {
      const ids = new Set(wanted.map(({ block }) => block));
      for (const place of wanted) {
        this.closing.delete(place.block);
        if (!this.state.slots().has(place.block)) void this.open(draft, place);
      }
      for (const block of this.state.slots().keys())
        if (!ids.has(block)) void this.letGo(block);
    });
  });

  /** The channel carries the changes: a text follows it again each time it opens. */
  private readonly followChannel = effect(() => {
    const open = this.channel.line$() !== null;
    untracked(() =>
      this.texts().forEach((text) =>
        open ? text.connected() : text.disconnected(),
      ),
    );
    if (!open) return;
    untracked(() => this.retryFailed());
  });

  /** Once per draft: what an earlier tab left goes to its text, or is offered back. */
  private readonly readKept = effect(() => {
    const draft = this.state.host()?.draft();
    const blocks = this.state.host()?.blocks();
    const userId = this.session.user$()?.userId;
    if (!blocks || !userId) return;
    const course = this.state.host()?.courseId();
    if (course === undefined || this.checkedKept === course) return;
    this.checkedKept = course;
    untracked(() => {
      const texts = this.kept.of(userId, course);
      this.state.left.set(
        [...new Set(texts.map(({ block }) => block))]
          .filter((block) => draft && blocks.has(block))
          .map((block) => ({ block, lessonTitle: blocks.get(block) ?? '' })),
      );
      this.addLost(texts.filter(({ block }) => !draft || !blocks.has(block)));
    });
  });

  constructor() {
    const unsubscribe = this.channel.onText((event) => this.receive(event));
    const view = this.document.defaultView;
    const keepAll = () => this.texts().forEach((text) => text.keepNow());
    view?.addEventListener('pagehide', keepAll);
    inject(DestroyRef).onDestroy(() => {
      unsubscribe();
      view?.removeEventListener('pagehide', keepAll);
      this.texts().forEach((text) => text.close());
    });
  }

  follow(host: LiveTextHost): void {
    this.state.host.set(host);
  }

  retry(block: number): void {
    const draft = this.draft();
    const place = this.wanted().find((row) => row.block === block);
    if (draft && place) void this.open(draft, place);
  }

  /** The live text of a block as it is on screen, and whether the server lacks some of it. */
  textOf(block: number): { html: string; unsent: boolean } | null {
    const slot = this.state.slots().get(block);
    return slot?.mode === 'live' && slot.text.ended$() !== 'off'
      ? { html: slot.text.html(), unsent: slot.text.unsent$() }
      : null;
  }

  /**
   * The page offers the unsent text of these blocks itself: until the author has answered it stays
   * in the browser, and it is not offered a second time.
   */
  setAside(blocks: readonly number[]): void {
    for (const text of this.texts()) text.keepNow();
    for (const id of this.ownIds)
      if (blocks.includes(Number(id.split('.')[0]))) this.aside.add(id);
    this.state.lost.update((lost) => lost.filter((t) => !this.aside.has(t.id)));
  }

  /** The author has decided about what was offered: `lost$` too when that was part of it. */
  settled(lostToo: boolean): void {
    const userId = this.session.user$()?.userId;
    const lost = lostToo ? this.state.lost().map(({ id }) => id) : [];
    if (userId)
      for (const id of [...lost, ...this.aside]) this.kept.drop(userId, id);
    this.aside.clear();
    if (lostToo) this.state.lost.set([]);
  }

  private receive(event: TextEvent): void {
    const slot = this.state.slots().get(event.block);
    if (slot?.mode === 'live') slot.text.receive(event);
  }

  private setSlot(block: number, slot: TextSlot | null): void {
    this.state.slots.update((slots) => {
      const next = new Map(slots);
      if (slot) next.set(block, slot);
      else next.delete(block);
      return next;
    });
  }

  private retryFailed(): void {
    for (const [block, { mode }] of this.state.slots())
      if (mode === 'failed') this.retry(block);
  }

  private async open(draft: DraftPlace, place: TextPlace): Promise<void> {
    const { block } = place;
    this.setSlot(block, { mode: 'opening' });
    try {
      const document = await this.read(draft, block);
      if (this.draft() !== draft || !this.state.slots().has(block)) return;
      if (!document) {
        this.setSlot(block, { mode: 'off' });
        this.closeLeft(block);
        return;
      }
      const text = this.create(draft, place, document);
      this.setSlot(block, { mode: 'live', text });
      if (this.channel.line$() !== null) text.connected();
      this.mergeKept(draft, text);
      this.closeLeft(block);
    } catch (error) {
      if (this.draft() === draft && this.state.slots().has(block))
        this.setSlot(block, {
          mode: 'failed',
          message: toAppError(error).message,
        });
    }
  }

  /** The live text of a block, made from the stored lesson when nobody has yet; `null` when off. */
  private async read(
    params: DraftPlace,
    blockId: number,
  ): Promise<LiveDocument | null> {
    for (let attempt = 1; ; attempt += 1) {
      const opened = await firstValueFrom(
        this.client.call(editingEndpoints.text, {
          params: { ...params, blockId },
        }),
      );
      if (!opened.live) return null;
      if (opened.document) return opened.document;
      try {
        const created = await firstValueFrom(
          this.client.call(editingEndpoints.createText, {
            params: { ...params, blockId },
            body: {
              schemaVersion: LESSON_SCHEMA_VERSION,
              blockVersion: opened.blockVersion ?? 0,
              state: this.stateOf(opened.body ?? '', opened.bodyFormat),
            },
          }),
        );
        if (created.document) return created.document;
        if (!created.live) return null;
      } catch (error) {
        // Somebody saved the lesson in between: made again from what they saved.
        if (attempt >= CREATE_TRIES || !isConflict(error)) throw error;
      }
    }
  }

  private stateOf(body: string, format: string | null | undefined): string {
    const doc = new Y.Doc();
    const stored = BodyFormatSchema.safeParse(format);
    prosemirrorToYXmlFragment(
      parseLessonHtml(
        lessonEditorHtml(
          body,
          stored.success ? stored.data : 'markdown',
          this.document,
        ),
        this.document,
      ),
      lessonFragment(doc),
    );
    const state = toBase64(Y.encodeStateAsUpdate(doc));
    doc.destroy();
    return state;
  }

  private create(
    draft: DraftPlace,
    { block, lessonTitle }: TextPlace,
    document: LiveDocument,
  ): LiveText {
    const id = `${block}.${randomId('', 8)}`;
    const userId = this.session.user$()?.userId ?? '';
    this.ownIds.add(id);
    return new LiveText(block, document, {
      document: this.document,
      send: (command) => this.channel.say(command),
      saveHtml: (body) =>
        firstValueFrom(
          this.client.call(editingEndpoints.saveTextHtml, {
            params: { ...draft, blockId: block },
            body,
          }),
        ),
      keep: (documentId, change, html) =>
        this.kept.keep(userId, {
          id,
          courseId: draft.courseId,
          block,
          lessonTitle,
          documentId,
          change,
          html,
          keptAt: Date.now(),
        }),
      forget: () => this.kept.drop(userId, id),
    });
  }

  /** Text of a closed tab joins the text it was typed in; another text cannot take it. */
  private mergeKept(draft: DraftPlace, text: LiveText): void {
    const userId = this.session.user$()?.userId;
    if (!userId) return;
    const texts = this.kept
      .of(userId, draft.courseId)
      .filter(({ block }) => block === text.block);
    const fitting = texts.filter((t) => t.documentId === text.documentId);
    for (const { change } of fitting) text.merge(change);
    // Kept again under this page's id before the old copy goes.
    text.keepNow();
    if (!text.atRisk$())
      for (const { id, keptAt } of fitting) this.kept.drop(userId, id, keptAt);
    this.addLost(texts.filter((t) => t.documentId !== text.documentId));
  }

  private addLost(texts: readonly KeptText[]): void {
    const more = texts.filter(({ id }) => !this.aside.has(id));
    if (more.length)
      this.state.lost.update((lost) => [
        ...lost.filter((row) => !more.some(({ id }) => id === row.id)),
        ...more,
      ]);
  }

  /** The block was deleted while somebody typed in it: what was not sent is offered back. */
  private offerGone({ block, documentId }: LiveText): void {
    const userId = this.session.user$()?.userId;
    const courseId = this.state.host()?.courseId();
    if (userId && courseId !== undefined)
      this.addLost(
        this.kept
          .of(userId, courseId)
          .filter((t) => t.block === block && t.documentId === documentId),
      );
  }

  private closeLeft(block: number): void {
    this.state.left.update((left) => left.filter((row) => row.block !== block));
  }

  private async letGo(block: number): Promise<void> {
    const slot = this.state.slots().get(block);
    if (slot?.mode !== 'live') {
      this.setSlot(block, null);
      return;
    }
    if (this.closing.has(block)) return;
    this.closing.add(block);
    const { text } = slot;
    // Without a network this waits: the text goes on by itself once the channel is back.
    while (this.closing.has(block) && !(await text.settle())) {
      if (text.ended$() || text.problem$()) break;
      await new Promise((resolve) => setTimeout(resolve, LET_GO_MS));
    }
    if (!this.closing.delete(block)) return;
    text.close();
    this.setSlot(block, null);
    if (text.ended$() === 'gone') this.offerGone(text);
    this.state.host()?.stored();
  }

  /**
   * Stops all typing in the draft and stores the HTML of every text, here for those nobody else
   * stores in time. Answers what keeps the draft from being published; typing then goes on.
   */
  async preparePublish(params: DraftPlace): Promise<string | null> {
    await Promise.all(this.texts().map((text) => text.settle()));
    const { late } = await firstValueFrom(
      this.client.call(editingEndpoints.preparePublish, { params }),
    );
    const saved = await Promise.all(
      late.map(async ({ blockId, lessonTitle }) =>
        (await this.saveLate(params, blockId)) ? null : lessonTitle,
      ),
    );
    const titles = [...new Set(saved.filter((title) => title !== null))];
    if (!titles.length) return null;
    this.resumeEditing(params);
    return `Chưa xuất bản được vì nội dung chưa lưu xong hoặc quá dài ở bài: ${titles.map((title) => `“${title}”`).join(', ')}. Mở bài để xem rồi xuất bản lại.`;
  }

  /** Lets everybody type again; without this the server does so by itself within 30 seconds. */
  resumeEditing(params: DraftPlace): void {
    this.client
      .call(editingEndpoints.resumeEditing, { params })
      .pipe(catchError(() => EMPTY))
      .subscribe();
  }

  /**
   * Saves the HTML of a text nobody has open, as the server holds it: its last author closed the
   * page before that was done. Answers whether it is saved.
   */
  private async saveLate(
    params: DraftPlace,
    blockId: number,
  ): Promise<boolean> {
    const { document } = await firstValueFrom(
      this.client.call(editingEndpoints.text, {
        params: { ...params, blockId },
      }),
    );
    if (!document || document.schemaVersion > LESSON_SCHEMA_VERSION)
      return false;
    const doc = serverDoc(document);
    const saved = await firstValueFrom(
      this.client.call(editingEndpoints.saveTextHtml, {
        params: { ...params, blockId },
        body: {
          schemaVersion: LESSON_SCHEMA_VERSION,
          number: document.number,
          html: liveHtml(doc, this.document),
        },
      }),
    );
    doc.destroy();
    return !saved.problem && saved.htmlNumber >= document.number;
  }
}
