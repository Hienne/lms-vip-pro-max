import { computed, signal } from '@angular/core';
import type {
  EditingCommand,
  EditingEvent,
  LiveDocument,
  LiveTextProblem,
  SavedLiveHtml,
  SaveLiveHtml,
} from '@lms/contracts';
import { yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  LESSON_SCHEMA_VERSION,
  lessonDocHtml,
  lessonSchema,
} from '../../components/lesson-rich-text/lesson-schema';

/** Typing is joined into one change per this time. */
export const SEND_MS = 500;
/** The HTML follows this long after the last change here; pages that only watch wait longer. */
export const HTML_MS = 2000;
const HTML_WATCHER_MS = 7000;
/** Somebody who never stops typing still has their text saved this often. */
const HTML_MAX_MS = 10_000;
const RETRY_MS = 3000;
const CURSOR_MS = 250;
/** With this many single changes the page sends the text in one piece in their place. */
const COMPACT_AT = 100;

const FRAGMENT = 'lesson';
const SERVER = 'server';

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

export const fromBase64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

/** The text of a lesson as a document several people can type in. */
export const lessonFragment = (doc: Y.Doc): Y.XmlFragment =>
  doc.getXmlFragment(FRAGMENT);

export function liveHtml(doc: Y.Doc, document: Document): string {
  return lessonDocHtml(
    yXmlFragmentToProseMirrorRootNode(lessonFragment(doc), lessonSchema),
    document,
  );
}

/** A document as the server holds it, to read or to put into one piece. */
export function serverDoc({
  state,
  changes,
}: Pick<LiveDocument, 'state' | 'changes'>): Y.Doc {
  const doc = new Y.Doc();
  for (const update of [state, ...changes])
    Y.applyUpdate(doc, fromBase64(update), SERVER);
  return doc;
}

/**
 * Why a page can no longer type here. `off`: typing together was switched off. `gone`: the draft was
 * published or the block deleted. `schema`: the page is older than the text and has to be reloaded.
 */
export type LiveTextEnd = 'off' | 'gone' | 'schema';

/** What a live text needs from the page around it. */
export interface LiveTextPorts {
  readonly document: Document;
  readonly send: (command: EditingCommand) => void;
  readonly saveHtml: (body: SaveLiveHtml) => Promise<SavedLiveHtml>;
  /** Keeps what the server does not have in this browser; false when that is impossible. */
  readonly keep: (documentId: string, change: string, html: string) => boolean;
  /** The server has everything that was kept. */
  readonly forget: () => void;
}

type TextEvent<T extends EditingEvent['t']> = Extract<EditingEvent, { t: T }>;

/**
 * One text block typed in by several people. Changes go out twice a second, one at a time, and are
 * sent again until the server says it has them; receiving a change twice does no harm in Yjs. What
 * the server lacks is kept in the browser meanwhile. The HTML learners read is saved with the number
 * of the last change it holds, so that a slow page cannot replace newer text.
 */
export class LiveText {
  readonly doc = new Y.Doc();
  readonly fragment = lessonFragment(this.doc);
  readonly awareness = new Awareness(this.doc);
  readonly documentId: string;

  private readonly state = {
    connected: signal(false),
    /** The server lacks something typed here. */
    unsent: signal(false),
    kept: signal(true),
    problem: signal<LiveTextProblem | 'size' | null>(null),
    publishing: signal(false),
    ended: signal<LiveTextEnd | null>(null),
    others: signal<ReadonlyMap<string, string>>(new Map()),
  };
  /** The server's text up to `number`: what may replace the single changes. */
  private server: Uint8Array[];
  private number: number;
  private htmlNumber: number;
  private compacted: number;
  private pending: Uint8Array[] = [];
  private inFlight: {
    readonly seq: number;
    readonly change: Uint8Array;
  } | null = null;
  private seq = 0;
  /** The server answered `text` on this connection, so it knows what this page holds. */
  private following = false;
  private mine = false;
  private htmlDueSince: number | null = null;
  private refusedAt = -1;
  /** The number of the last change of this page the server stored. */
  private stored = 0;
  private savingHtml: Promise<void> | null = null;
  private closed = false;
  private readonly clients = new Map<string, number>();
  private readonly timers: Partial<
    Record<'send' | 'html' | 'cursor', ReturnType<typeof setTimeout>>
  > = {};

  readonly connected$ = this.state.connected.asReadonly();
  readonly unsent$ = this.state.unsent.asReadonly();
  readonly ended$ = this.state.ended.asReadonly();
  readonly problem$ = this.state.problem.asReadonly();
  readonly publishing$ = this.state.publishing.asReadonly();
  /** The browser could not keep text the server does not have: a closed tab would lose it. */
  readonly atRisk$ = computed(() => this.state.unsent() && !this.state.kept());
  /** The names of the people whose cursor is in this text. */
  readonly others$ = computed(() => [...new Set(this.state.others().values())]);

  constructor(
    readonly block: number,
    from: LiveDocument,
    private readonly ports: LiveTextPorts,
  ) {
    this.documentId = from.documentId;
    this.server = [from.state, ...from.changes].map(fromBase64);
    this.number = from.number;
    this.htmlNumber = from.htmlNumber;
    this.compacted = from.number - from.changes.length;
    this.state.problem.set(from.problem ?? null);
    for (const update of this.server) Y.applyUpdate(this.doc, update, SERVER);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== SERVER) this.typed(update);
    });
    this.awareness.on('update', (_changes: unknown, origin: unknown) => {
      if (origin !== SERVER) this.sayCursor();
    });
    if (from.schemaVersion > LESSON_SCHEMA_VERSION) this.end('schema');
    this.expectHtml();
  }

  html(): string {
    return liveHtml(this.doc, this.ports.document);
  }

  /** Text this browser kept when a tab was closed: it goes to the server like typed text. */
  merge(change: string): void {
    // Marked as typed only when it holds something the document lacks.
    Y.applyUpdate(this.doc, fromBase64(change), 'kept');
  }

  // ---- the channel -----------------------------------------------------------------------------

  /** The channel opened: the server says what this page missed, and then the page what it has. */
  connected(): void {
    if (this.state.ended()) return;
    this.following = false;
    this.ports.send({ t: 'text', block: this.block, from: this.number });
  }

  disconnected(): void {
    this.following = false;
    this.state.connected.set(false);
    this.dropCursors();
  }

  receive(event: TextEvent<'text' | 'stored' | 'refused' | 'cursor'>): void {
    if (this.state.ended()) return;
    switch (event.t) {
      case 'text':
        this.receiveText(event);
        return;
      case 'stored':
        if (event.seq !== this.inFlight?.seq) return;
        this.inFlight = null;
        this.stored = event.number;
        this.state.publishing.set(false);
        if (this.state.problem() === 'size') this.state.problem.set(null);
        this.keepUnsent();
        this.flush();
        return;
      case 'refused':
        if (event.seq === this.inFlight?.seq) this.refused(event.reason);
        return;
      case 'cursor':
        this.showCursor(event);
    }
  }

  private receiveText(event: TextEvent<'text'>): void {
    if (event.gone || event.document !== this.documentId) {
      this.end('gone');
      return;
    }
    if ((event.schema ?? 0) > LESSON_SCHEMA_VERSION) {
      this.end('schema');
      return;
    }
    const updates = [
      ...(event.state ? [event.state] : []),
      ...(event.changes ?? []),
    ].map(fromBase64);
    if (event.state) {
      // The state replaces the changes this page missed, and holds the ones it has.
      this.server = [];
      this.compacted = (event.number ?? 0) - (event.changes?.length ?? 0);
    }
    this.server.push(...updates);
    if (updates.length) {
      const joined = Y.mergeUpdates(updates);
      Y.applyUpdate(this.doc, joined, SERVER);
    }
    this.number = event.number ?? this.number;
    this.htmlNumber = event.html ?? this.htmlNumber;
    if (this.state.problem() !== 'size')
      this.state.problem.set(event.problem ?? null);
    this.expectHtml();
    if (this.following) return;
    this.following = true;
    this.state.connected.set(true);
    this.sayCursor();
    if (this.inFlight) this.sendInFlight();
    else this.flush();
  }

  private refused(reason: TextEvent<'refused'>['reason']): void {
    if (reason === 'stopped') {
      this.state.publishing.set(true);
      this.later('send', RETRY_MS, () => this.sendInFlight());
      return;
    }
    if (reason === 'size') {
      // One piece in place of many changes may make room; the change itself stays and goes again.
      this.state.problem.set('size');
      void this.saveHtml(true).finally(() =>
        this.later('send', RETRY_MS * 5, () => this.sendInFlight()),
      );
      return;
    }
    this.end(reason);
  }

  // ---- typing ----------------------------------------------------------------------------------

  private typed(update: Uint8Array): void {
    if (this.closed || this.state.ended()) return;
    this.pending.push(update);
    this.mine = true;
    this.state.unsent.set(true);
    if (this.timers.send === undefined)
      this.later('send', SEND_MS, () => {
        this.keepUnsent();
        this.flush();
      });
  }

  private later(
    timer: keyof LiveText['timers'],
    ms: number,
    run: () => void,
  ): void {
    clearTimeout(this.timers[timer]);
    this.timers[timer] = setTimeout(() => {
      this.timers[timer] = undefined;
      if (!this.closed) run();
    }, ms);
  }

  private flush(): void {
    if (this.inFlight || !this.pending.length || this.state.ended()) return;
    this.inFlight = { seq: ++this.seq, change: Y.mergeUpdates(this.pending) };
    this.pending = [];
    this.sendInFlight();
  }

  private sendInFlight(): void {
    if (!this.inFlight || !this.following || this.state.ended()) return;
    const { seq, change } = this.inFlight;
    this.ports.send({
      t: 'edit',
      block: this.block,
      document: this.documentId,
      schema: LESSON_SCHEMA_VERSION,
      seq,
      change: toBase64(change),
    });
  }

  /** Writes what the server lacks into the browser, or removes it once there is nothing. */
  private keepUnsent(): void {
    const unsent = [
      ...(this.inFlight ? [this.inFlight.change] : []),
      ...this.pending,
    ];
    this.state.unsent.set(unsent.length > 0);
    if (unsent.length)
      this.state.kept.set(
        this.ports.keep(
          this.documentId,
          toBase64(Y.mergeUpdates(unsent)),
          this.html(),
        ),
      );
    else {
      this.state.kept.set(true);
      this.ports.forget();
    }
  }

  // ---- the HTML learners read ------------------------------------------------------------------

  private get htmlBehind(): boolean {
    return (
      this.htmlNumber < this.number &&
      // The same text would be refused again; the next change is another try.
      this.refusedAt < this.number
    );
  }

  private expectHtml(): void {
    if (!this.htmlBehind) {
      this.htmlDueSince = null;
      clearTimeout(this.timers.html);
      this.timers.html = undefined;
      return;
    }
    const now = Date.now();
    this.htmlDueSince ??= now;
    const quiet = this.mine
      ? HTML_MS
      : HTML_WATCHER_MS + Math.random() * HTML_WATCHER_MS;
    const wait = Math.min(quiet, this.htmlDueSince + HTML_MAX_MS - now);
    this.later('html', Math.max(0, wait), () => void this.saveHtml());
  }

  private saveHtml(whole = false): Promise<void> {
    this.savingHtml ??= this.sendHtml(whole).finally(() => {
      this.savingHtml = null;
      if (!this.closed) this.expectHtml();
    });
    return this.savingHtml;
  }

  private async sendHtml(whole: boolean): Promise<void> {
    if (this.state.ended()) return;
    const { number } = this;
    const compact = whole || number - this.compacted >= COMPACT_AT;
    const state = compact ? this.serverState() : undefined;
    try {
      const saved = await this.ports.saveHtml({
        schemaVersion: LESSON_SCHEMA_VERSION,
        number,
        html: this.html(),
        ...(state ? { state: toBase64(state) } : {}),
      });
      if (state) this.compacted = Math.max(this.compacted, number);
      this.htmlNumber = Math.max(this.htmlNumber, saved.htmlNumber);
      this.refusedAt = saved.problem ? number : -1;
      this.state.problem.set(saved.problem ?? null);
      this.mine = false;
    } catch {
      // The same page or another one tries again; the changes themselves are stored.
      this.htmlDueSince = Date.now() + HTML_MAX_MS;
    }
  }

  /** Only what the server has: a change it lacks would never reach the others from here. */
  private serverState(): Uint8Array {
    const doc = new Y.Doc();
    for (const update of this.server) Y.applyUpdate(doc, update);
    const state = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    this.server = [state];
    return state;
  }

  /** Sends everything now; settles once the server has the text and its HTML, or cannot. */
  async settle(): Promise<boolean> {
    if (this.pending.length) this.keepUnsent();
    this.flush();
    const until = Date.now() + RETRY_MS;
    // The HTML may name the last change only once everything before it has arrived here.
    while (
      (this.state.unsent() || this.number < this.stored) &&
      this.following &&
      Date.now() < until
    )
      await new Promise((resolve) => setTimeout(resolve, 50));
    if (this.savingHtml) await this.savingHtml;
    if (this.htmlBehind && !this.state.ended()) await this.saveHtml();
    return (
      !this.state.unsent() && this.number >= this.stored && !this.htmlBehind
    );
  }

  // ---- cursors ---------------------------------------------------------------------------------

  private sayCursor(): void {
    if (this.timers.cursor !== undefined || !this.following) return;
    this.later('cursor', CURSOR_MS, () => {
      const cursor: unknown = this.awareness.getLocalState()?.['cursor'];
      const text = cursor ? btoa(JSON.stringify(cursor)) : '';
      if (text.length <= 1000 && this.following && !this.state.ended())
        this.ports.send({ t: 'cursor', block: this.block, cursor: text });
    });
  }

  private showCursor({ from, name, cursor }: TextEvent<'cursor'>): void {
    const known = this.clients.get(from);
    // Awareness knows clients by number; the server's names for the pages are mapped to our own.
    const client = known ?? -1 - this.clients.size;
    this.clients.set(from, client);
    let place: unknown;
    try {
      place = cursor ? JSON.parse(atob(cursor)) : null;
    } catch {
      return;
    }
    const states = this.awareness.getStates();
    if (place) states.set(client, { cursor: place, user: { name } });
    else states.delete(client);
    this.state.others.update((others) => {
      const next = new Map(others);
      if (place) next.set(from, name);
      else next.delete(from);
      return next;
    });
    this.cursorsChanged([client]);
    // Somebody new does not know where this page's cursor is.
    if (known === undefined && place) this.sayCursor();
  }

  private dropCursors(): void {
    const states = this.awareness.getStates();
    const gone = [...this.clients.values()].filter((id) => states.delete(id));
    this.clients.clear();
    this.state.others.set(new Map());
    if (gone.length) this.cursorsChanged(gone);
  }

  private cursorsChanged(updated: readonly number[]): void {
    const change = { added: [], updated, removed: [] };
    this.awareness.emit('change', [change, SERVER]);
  }

  // ---- the end ---------------------------------------------------------------------------------

  private end(reason: LiveTextEnd): void {
    if (this.state.ended()) return;
    if (this.pending.length) this.keepUnsent();
    this.dropCursors();
    this.state.connected.set(false);
    this.state.ended.set(reason);
  }

  /** The page is about to go away: what was typed in the last moment is kept as well. */
  keepNow(): void {
    if (this.pending.length || this.inFlight) this.keepUnsent();
  }

  close(): void {
    if (this.closed) return;
    this.keepNow();
    this.closed = true;
    Object.values(this.timers).forEach(clearTimeout);
    if (this.following) this.ports.send({ t: 'close', block: this.block });
    this.awareness.destroy();
    this.doc.destroy();
  }
}
