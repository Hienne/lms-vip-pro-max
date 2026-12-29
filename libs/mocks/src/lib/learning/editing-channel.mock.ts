import {
  type CreateLiveText,
  EDITING_CLOSE,
  type EditingCommand,
  type EditingEvent,
  type EditingMark,
  type EditingPerson,
  type LiveDocument,
  type LiveTextProblem,
  type SavedLiveHtml,
  type SaveLiveHtml,
} from '@lms/contracts';

/** The page's end of a channel. */
export interface EditingPage {
  receive(event: EditingEvent): void;
  closed(code: number): void;
}

/** What a page can do with its open channel. */
export interface EditingLine {
  say(command: EditingCommand): void;
  leave(): void;
}

/** A scripted second author, who has the draft open somewhere else. */
export interface EditingGuest {
  /** Opens a lesson, or none. */
  at(lessonId: number | null): void;
  /** Takes a Mô phỏng luồng over, whoever holds it. */
  edit(blockId: number, lessonId: number): void;
  stopEditing(blockId: number): void;
  /** Types in a live text: a Yjs change made from the text as the server holds it. */
  type(blockId: number, change: string): void;
  /** Puts the cursor somewhere; empty takes it away. */
  cursor(blockId: number, cursor: string): void;
  leave(): void;
}

/** A live text as the backend keeps it: opaque data and numbers. */
interface MockText extends LiveDocument {
  number: number;
  htmlNumber: number;
  problem: LiveTextProblem | null;
  state: string;
  stateNumber: number;
  changes: string[];
  readonly revisionId: number;
}

interface Presence {
  readonly id: string;
  readonly name: string;
  readonly page: EditingPage | null;
  lesson: number | null;
  /** The live texts the page follows, each with the last number sent to it. */
  readonly texts: Map<number, number>;
}

interface Mark {
  readonly revisionId: number;
  readonly lesson: number;
  readonly name: string;
}

interface Room {
  version: number;
  readonly present: Set<Presence>;
}

/**
 * The live channel of the drafts, in memory: single-use tickets, who has a draft open, and a notice
 * for every saved change. Messages arrive after the call that caused them, as over a network.
 */
export class EditingChannelMock {
  private nextTicket = 1;
  private readonly tickets = new Map<
    string,
    { readonly revisionId: number; readonly name: string }
  >();
  private readonly rooms = new Map<number, Room>();
  private readonly marks = new Map<number, Mark>();
  private readonly texts = new Map<number, MockText>();
  private readonly stops = new Set<number>();
  private nextId = 1;
  /** The backend's switch for typing together, off as in a fresh installation. */
  liveText = false;

  /** The current version of a draft, or `undefined` when there is no such draft any more. */
  constructor(
    private readonly versionOf: (revisionId: number) => number | undefined,
  ) {}

  ticket(revisionId: number, name: string): string {
    const ticket = `editing-${this.nextTicket++}`;
    this.tickets.set(ticket, { revisionId, name });
    return ticket;
  }

  /** Opens the channel a ticket is for; nothing for a ticket that is unknown or used. */
  connect(ticket: string, page: EditingPage): EditingLine | undefined {
    const known = this.tickets.get(ticket);
    this.tickets.delete(ticket);
    const version = known && this.versionOf(known.revisionId);
    if (!known || version === undefined) return undefined;
    const presence = this.presence(known.name, page);
    this.send(presence, { t: 'hello', version });
    this.send(presence, this.marksFor(known.revisionId, presence.name));
    const leave = this.enter(known.revisionId, version, presence);
    return {
      say: (command) => this.hear(known.revisionId, presence, command),
      leave,
    };
  }

  /** Lets somebody else open the draft. */
  join(revisionId: number, name: string): EditingGuest {
    const presence = this.presence(name, null);
    const leave = this.enter(
      revisionId,
      this.versionOf(revisionId) ?? 0,
      presence,
    );
    return {
      at: (lessonId) => this.move(revisionId, presence, lessonId),
      edit: (blockId, lesson) =>
        void this.mark(blockId, { revisionId, lesson, name }, true),
      stopEditing: (blockId) => this.release(blockId, name),
      type: (blockId, change) => this.store(blockId, change),
      cursor: (blockId, cursor) => this.showCursor(blockId, presence, cursor),
      leave,
    };
  }

  private presence(name: string, page: EditingPage | null): Presence {
    return {
      id: `page-${this.nextId++}`,
      name,
      page,
      lesson: null,
      texts: new Map(),
    };
  }

  private hear(
    revisionId: number,
    page: Presence,
    command: EditingCommand,
  ): void {
    switch (command.t) {
      case 'at':
        this.move(revisionId, page, command.lesson);
        return;
      case 'text':
        page.texts.set(command.block, command.from);
        this.sendText(page, command.block);
        return;
      case 'close':
        page.texts.delete(command.block);
        this.showCursor(command.block, page, '');
        return;
      case 'cursor':
        this.showCursor(command.block, page, command.cursor);
        return;
      case 'edit': {
        const { block, seq } = command;
        const reason = this.refusal(revisionId, command);
        this.send(
          page,
          reason
            ? { t: 'refused', block, seq, reason }
            : {
                t: 'stored',
                block,
                seq,
                number: (this.texts.get(block)?.number ?? 0) + 1,
              },
        );
        if (!reason) this.store(block, command.change);
      }
    }
  }

  private refusal(
    revisionId: number,
    { block, document, schema, change }: Extract<EditingCommand, { t: 'edit' }>,
  ) {
    const text = this.texts.get(block);
    if (!this.liveText) return 'off';
    if (
      !text ||
      text.revisionId !== revisionId ||
      text.documentId !== document ||
      this.versionOf(revisionId) === undefined
    )
      return 'gone';
    if (this.stops.has(revisionId)) return 'stopped';
    if (schema < text.schemaVersion) return 'schema';
    return change.length > 700_000 ? 'size' : null;
  }

  private store(block: number, change: string): void {
    const text = this.texts.get(block);
    if (!text) return;
    text.changes.push(change);
    text.number += 1;
    this.tellText(block);
  }

  private tellText(block: number): void {
    for (const room of this.rooms.values())
      for (const page of room.present)
        if (page.texts.has(block)) this.sendText(page, block);
  }

  private sendText(page: Presence, block: number): void {
    const text = this.texts.get(block);
    if (!text) {
      page.texts.delete(block);
      this.send(page, { t: 'text', block, gone: true });
      return;
    }
    const from = page.texts.get(block) ?? 0;
    page.texts.set(block, text.number);
    this.send(page, {
      t: 'text',
      block,
      document: text.documentId,
      schema: text.schemaVersion,
      number: text.number,
      html: text.htmlNumber,
      ...(text.problem ? { problem: text.problem } : {}),
      ...(from < text.stateNumber ? { state: text.state } : {}),
      changes: text.changes.slice(Math.max(0, from - text.stateNumber)),
    });
  }

  private showCursor(block: number, by: Presence, cursor: string): void {
    for (const room of this.rooms.values())
      for (const page of room.present)
        if (page !== by && page.texts.has(block))
          this.send(page, {
            t: 'cursor',
            block,
            from: by.id,
            name: by.name,
            cursor,
          });
  }

  /** The live text of a block, if there is one. */
  text(block: number): LiveDocument | undefined {
    const text = this.texts.get(block);
    return text && { ...text, changes: [...text.changes] };
  }

  /** Makes the text of a block unless somebody was first; answers the one that is kept. */
  createText(
    revisionId: number,
    block: number,
    { schemaVersion, state }: CreateLiveText,
  ): LiveDocument {
    const kept = this.text(block);
    if (kept) return kept;
    this.texts.set(block, {
      revisionId,
      documentId: `document-${this.nextId++}`,
      schemaVersion,
      number: 0,
      htmlNumber: 0,
      problem: null,
      state,
      stateNumber: 0,
      changes: [],
    });
    return this.text(block) as LiveDocument;
  }

  /** Whether HTML of this number replaces the saved one; `write` answers why it may not. */
  saveHtml(
    block: number,
    { number, state }: SaveLiveHtml,
    write: () => LiveTextProblem | null,
  ): SavedLiveHtml | undefined {
    const text = this.texts.get(block);
    if (!text || number > text.number) return undefined;
    if (state && number > text.stateNumber) {
      text.changes.splice(0, number - text.stateNumber);
      text.state = state;
      text.stateNumber = number;
    }
    if (
      number > text.htmlNumber ||
      (number === text.htmlNumber && text.problem)
    ) {
      text.problem = write();
      if (!text.problem) text.htmlNumber = number;
      this.tellText(block);
    }
    return { htmlNumber: text.htmlNumber, problem: text.problem };
  }

  /** The texts of a draft whose HTML is behind. */
  late(revisionId: number): readonly {
    block: number;
    number: number;
    problem: LiveTextProblem | null;
  }[] {
    return [...this.texts].flatMap(([block, text]) =>
      text.revisionId === revisionId &&
      (text.htmlNumber < text.number || text.problem)
        ? [{ block, number: text.number, problem: text.problem }]
        : [],
    );
  }

  /** While a draft is being published nobody types in it. */
  stop(revisionId: number, stopped: boolean): void {
    if (stopped) this.stops.add(revisionId);
    else this.stops.delete(revisionId);
  }

  /** Drops the texts `keeps` does not want: published, or their block was deleted. */
  dropTexts(keeps: (revisionId: number, block: number) => boolean): void {
    for (const [block, { revisionId }] of [...this.texts])
      if (!keeps(revisionId, block)) {
        this.texts.delete(block);
        this.tellText(block);
      }
  }

  /** Tells the pages of a draft who published it. */
  tellPublished(revisionId: number, name: string): void {
    for (const page of this.rooms.get(revisionId)?.present ?? [])
      this.send(page, { t: 'published', name, me: page.name === name });
  }

  /** Who holds the block after `mark.name` asked for it. */
  mark(blockId: number, mark: Mark, takeOver: boolean): string {
    const held = this.marks.get(blockId);
    if (held && held.name !== mark.name && !takeOver) return held.name;
    if (held?.name === mark.name) return mark.name;
    this.marks.set(blockId, mark);
    this.tellMarks(mark.revisionId);
    return mark.name;
  }

  release(blockId: number, name: string): void {
    const held = this.marks.get(blockId);
    if (held?.name !== name) return;
    this.marks.delete(blockId);
    this.tellMarks(held.revisionId);
  }

  private marksFor(revisionId: number, name: string): EditingEvent {
    const marks = [...this.marks].flatMap(([block, mark]): EditingMark[] =>
      mark.revisionId === revisionId
        ? [
            {
              block,
              lesson: mark.lesson,
              name: mark.name,
              me: mark.name === name,
            },
          ]
        : [],
    );
    return { t: 'marks', marks };
  }

  private tellMarks(revisionId: number): void {
    for (const presence of this.rooms.get(revisionId)?.present ?? [])
      this.send(presence, this.marksFor(revisionId, presence.name));
  }

  /** Cuts every page off, as a restarting server does. */
  drop(code = 1012): void {
    for (const room of this.rooms.values())
      for (const presence of [...room.present])
        if (presence.page) this.cut(room, presence, code);
  }

  /** Tells the pages about every draft that was saved, or is gone, since the last time. */
  noticeChanges(): void {
    for (const [revisionId, room] of this.rooms) {
      const version = this.versionOf(revisionId);
      if (version === undefined) {
        for (const presence of [...room.present])
          this.cut(room, presence, EDITING_CLOSE.draftGone);
      } else if (version !== room.version) {
        room.version = version;
        for (const presence of room.present)
          this.send(presence, { t: 'saved', version });
      }
    }
  }

  private enter(
    revisionId: number,
    version: number,
    presence: Presence,
  ): () => void {
    const room = this.rooms.get(revisionId) ?? { version, present: new Set() };
    this.rooms.set(revisionId, room);
    room.present.add(presence);
    this.tellWhoIsHere(room);
    return () => {
      if (!room.present.delete(presence)) return;
      for (const block of presence.texts.keys())
        this.showCursor(block, presence, '');
      this.tellWhoIsHere(room);
    };
  }

  private move(
    revisionId: number,
    presence: Presence,
    lesson: number | null,
  ): void {
    presence.lesson = lesson;
    const room = this.rooms.get(revisionId);
    if (room) this.tellWhoIsHere(room);
  }

  private cut(room: Room, presence: Presence, code: number): void {
    room.present.delete(presence);
    queueMicrotask(() => presence.page?.closed(code));
  }

  /** One entry per person, their pages together, as the backend answers it. */
  private tellWhoIsHere(room: Room): void {
    const names = [...new Set([...room.present].map(({ name }) => name))];
    for (const receiver of room.present) {
      const people = names.map(
        (name): EditingPerson => ({
          name,
          me: name === receiver.name,
          lessons: [...room.present].flatMap((p) =>
            p.name === name && p.lesson !== null ? [p.lesson] : [],
          ),
        }),
      );
      this.send(receiver, { t: 'people', people });
    }
  }

  private send({ page }: Presence, event: EditingEvent): void {
    queueMicrotask(() => page?.receive(event));
  }
}
