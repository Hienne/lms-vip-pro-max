import {
  computed,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import {
  EDITING_CLOSE,
  editingEndpoints,
  editingSocket,
  type EditingCommand,
  type EditingEvent,
  type EditingMark,
  type EditingPerson,
} from '@lms/contracts';
import { map, tap } from 'rxjs';
import { serverMutation } from '../../../../core/data-access/server-mutation';
import { toAppError } from '../../../../core/errors/app-error';
import {
  EndpointClient,
  type SocketConnection,
} from '../../../../core/http/endpoint-client';
import { NetworkStore } from '../../../../core/network/network.store';

/** The draft the page has open. */
export interface DraftPlace {
  readonly courseId: number;
  readonly revisionId: number;
}

/** What the channel needs from the page, and what it tells it. */
export interface ChannelHost {
  /** The open draft; none while there is nothing to edit together. */
  readonly draft: Signal<DraftPlace | null>;
  /** The draft was published; `me`: by this user, here or in another tab. */
  readonly published: (by: string, me: boolean) => void;
  /** The id of the lesson the author has open. */
  readonly lesson: Signal<number | null>;
  /** The draft is on this version now; the page reads it when it holds an older one. */
  readonly saved: (version: number) => void;
  /** Something was missed: the page reads the draft in any case. */
  readonly reload: () => void;
}

/**
 * `lost`: the editor goes on without the channel, which keeps trying. `refused`: the author may no
 * longer write the course, and the channel stays shut.
 */
export type ChannelState = 'idle' | 'connecting' | 'open' | 'lost' | 'refused';

/** What the channel says about a live text. */
export type TextEvent = Extract<
  EditingEvent,
  { t: 'text' | 'stored' | 'refused' | 'cursor' }
>;

/** The server says something every 15 seconds; after this silence the channel counts as dead. */
export const SILENCE_MS = 45_000;
const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

/**
 * The live channel of the open draft: who else has it open, and a notice for every saved change.
 * It carries the changes of the live texts for `LiveTextStore`, and no other content: without it
 * everything else still saves by version.
 */
@Injectable()
export class EditingChannelStore {
  private readonly client = inject(EndpointClient);
  private readonly network = inject(NetworkStore);
  private readonly state = {
    host: signal<ChannelHost | null>(null),
    channel: signal<ChannelState>('idle'),
    /** Counts the lines that opened; `null` while none is open, also in a short interruption. */
    line: signal<number | null>(null),
    people: signal<readonly EditingPerson[]>([]),
    marks: signal<readonly EditingMark[]>([]),
  };
  private socket: SocketConnection<EditingCommand> | null = null;
  private readonly textListeners = new Set<(event: TextEvent) => void>();
  private lines = 0;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private silenceTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly draft = computed(() => this.state.host()?.draft() ?? null, {
    equal: (a, b) =>
      a?.courseId === b?.courseId && a?.revisionId === b?.revisionId,
  });

  private readonly ticketMutation = serverMutation(
    (draft: DraftPlace) =>
      this.client.call(editingEndpoints.ticket, { params: draft }).pipe(
        map(({ ticket }) => ticket),
        tap({ error: (error: unknown) => this.noTicket(error) }),
      ),
    { errors: 'alert', onSuccess: (ticket) => this.connect(ticket) },
  );

  /** Follows the open draft: another draft, or none, closes the channel of the one before. */
  private readonly followDraft = effect((onCleanup) => {
    const draft = this.draft();
    if (!draft) return;
    untracked(() => {
      this.failures = 0;
      this.setChannel('connecting');
      this.ticketMutation.run(draft);
    });
    onCleanup(() => {
      this.hangUp();
      this.ticketMutation.reset();
      this.state.people.set([]);
      this.state.marks.set([]);
      this.setChannel('idle');
    });
  });

  /** Tells the others which lesson is open here, also on a channel that just opened. */
  private readonly sayWhere = effect(() => {
    const lesson = this.state.host()?.lesson() ?? null;
    if (this.state.channel() === 'open')
      untracked(() => this.socket?.send({ t: 'at', lesson }));
  });

  /** The network came back: no reason to wait for the next try. */
  private readonly retryOnline = effect(() => {
    if (this.network.offline$()) return;
    untracked(() => {
      if (this.state.channel() === 'lost') this.retryNow();
    });
  });

  readonly channel$ = this.state.channel.asReadonly();
  /** Another number for every line that opens: what was followed has to be asked for again. */
  readonly line$ = this.state.line.asReadonly();
  /** The Mô phỏng luồng blocks somebody is editing; meaningful while the channel is open. */
  readonly marks$ = this.state.marks.asReadonly();
  /** Everybody else who has the draft open. */
  readonly others$ = computed(() =>
    this.state.people().filter((person) => !person.me),
  );
  /** The names of the others by the id of the lesson they have open. */
  readonly byLesson$ = computed((): ReadonlyMap<number, readonly string[]> => {
    const names = new Map<number, string[]>();
    for (const { name, lessons } of this.others$())
      for (const lesson of lessons)
        names.set(lesson, [...(names.get(lesson) ?? []), name]);
    return names;
  });

  /** Says something on the open channel; what a closed one misses is said again by its owner. */
  say(command: EditingCommand): void {
    this.socket?.send(command);
  }

  /** Hears everything about the live texts until the answer is called. */
  onText(listener: (event: TextEvent) => void): () => void {
    this.textListeners.add(listener);
    return () => this.textListeners.delete(listener);
  }

  follow(host: ChannelHost): void {
    this.state.host.set(host);
  }

  private setChannel(channel: ChannelState): void {
    this.state.channel.set(channel);
  }

  private connect(ticket: string): void {
    this.hangUp();
    this.socket = this.client.connect(editingSocket, ticket, {
      opened: () => this.expectSound(),
      message: (event) => this.receive(event),
      closed: (code) => this.dropped(code),
    });
    this.expectSound();
  }

  private receive(event: EditingEvent): void {
    this.expectSound();
    const host = this.state.host();
    switch (event.t) {
      case 'hello':
        this.state.line.set(++this.lines);
        this.setChannel('open');
        host?.saved(event.version);
        return;
      case 'people':
        this.state.people.set(event.people);
        return;
      case 'marks':
        this.state.marks.set(event.marks);
        return;
      case 'saved':
        host?.saved(event.version);
        return;
      case 'reload':
        host?.reload();
        return;
      case 'text':
      case 'stored':
      case 'refused':
      case 'cursor':
        this.textListeners.forEach((listener) => listener(event));
        return;
      case 'published':
        host?.published(event.name, event.me);
        return;
      case 'beat':
        // Only a channel that lasted is a good one: one that opens and drops at once waits longer.
        this.failures = 0;
        return;
      case 'unknown':
        return;
    }
  }

  private noTicket(error: unknown): void {
    const { kind } = toAppError(error);
    if (kind === 'forbidden') {
      this.dropped(EDITING_CLOSE.notAllowed);
      return;
    }
    // Not a draft any more, most likely: the page finds out by reading it.
    this.dropped(kind === 'refused' ? EDITING_CLOSE.draftGone : 0);
  }

  private dropped(code: number): void {
    this.hangUp();
    if (code === EDITING_CLOSE.notAllowed) {
      this.state.people.set([]);
      this.setChannel('refused');
      return;
    }
    if (code === EDITING_CLOSE.draftGone) this.state.host()?.reload();
    // A restart of the server is over in a moment: the names stay until the next try fails too.
    if (this.failures > 0) {
      this.state.people.set([]);
      this.setChannel('lost');
    }
    const wait = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** this.failures);
    this.failures += 1;
    // Spread out, so that the pages of a restarted server do not all come back at once.
    this.retryTimer = setTimeout(
      () => this.retryNow(),
      wait * (0.5 + Math.random() / 2),
    );
  }

  private retryNow(): void {
    clearTimeout(this.retryTimer);
    const draft = this.draft();
    if (draft) this.ticketMutation.run(draft);
  }

  private expectSound(): void {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => this.dropped(0), SILENCE_MS);
  }

  private hangUp(): void {
    clearTimeout(this.retryTimer);
    clearTimeout(this.silenceTimer);
    this.socket?.close();
    this.socket = null;
    this.state.line.set(null);
  }
}
