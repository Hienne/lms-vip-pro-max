import {
  computed,
  effect,
  inject,
  Injectable,
  signal,
  type Signal,
} from '@angular/core';
import {
  draftingSessionEndpoints,
  type DraftingSession,
  type DraftingStep,
} from '@lms/contracts';
import { invalidation } from '../data-access/invalidation';
import { serverData } from '../data-access/server-data';
import { serverMutation } from '../data-access/server-mutation';
import { EndpointClient } from '../http/endpoint-client';
import { NetworkStore } from '../network/network.store';
import { pollWhileVisible } from '../polling/poll-while-visible';

/** How often a session is asked about while one of its steps is being proposed. */
export const DRAFTING_POLL_INTERVAL_MS = 3000;

/**
 * The drafting session the author is following: a Trợ lý ngoài proposes a new course one editor
 * step at a time. This store reads the session, and asks about it every few seconds while a step is
 * `proposing`, the tab is visible and the editor page shows it. Provided by the shell, so a session
 * survives the move from the new course page to the course's edit page. The step commands that
 * change the page (confirm, propose again) belong to the editor page's own store.
 */
@Injectable()
export class CourseDraftingStore {
  private readonly client = inject(EndpointClient);
  private readonly network = inject(NetworkStore);

  private readonly state = {
    /** The session followed when no editor page names one: the one just confirmed. */
    sessionId: signal<number | undefined>(undefined),
    /** The session the open editor page shows, as the page knows it; null while no page is open. */
    editorSession: signal<Signal<number | undefined> | null>(null),
  };

  private readonly polls = invalidation();

  /** The session the open editor page shows, if a page is open and follows one. */
  private readonly editorSessionId = computed(() =>
    this.state.editorSession()?.(),
  );

  /** The session followed: the editor page's, else the one named last. */
  private readonly followedId = computed(
    () => this.editorSessionId() ?? this.state.sessionId(),
  );

  private readonly sessionData = serverData(
    (sessionId: number) =>
      this.client.call(draftingSessionEndpoints.get, { params: { sessionId } }),
    { params: () => this.followedId(), reloadOn: this.polls },
  );

  private readonly stopMutation = serverMutation(
    (sessionId: number) =>
      this.client.call(draftingSessionEndpoints.stop, {
        params: { sessionId },
      }),
    { errors: 'toast', invalidates: this.polls },
  );

  readonly sessionId$ = this.followedId;
  readonly session$ = computed((): DraftingSession | undefined => {
    const session = this.sessionData.value();
    return session && session.id === this.followedId() ? session : undefined;
  });
  readonly loadError$ = this.sessionData.error;
  /** The step the session is at (`currentStep`), once the server has reached it. */
  readonly step$ = computed((): DraftingStep | undefined => {
    const session = this.session$();
    return session?.steps.find((step) => step.step === session.currentStep);
  });
  /** A step waits for its proposal: the session is asked about again soon. */
  readonly isProposing$ = computed(
    () =>
      this.session$()?.steps.some((step) => step.state === 'proposing') ??
      false,
  );
  readonly isStopping$ = this.stopMutation.isPending;

  /** The editor page shows the session. */
  private readonly watched = computed(() => {
    const session = this.session$();
    return !!session && this.editorSessionId() === session.id;
  });

  private readonly pollTimer = effect((onCleanup) => {
    const proposing = this.isProposing$();
    const offline = this.network.offline$();
    const watched = this.watched();
    if (!proposing || offline || !watched) return;
    onCleanup(
      pollWhileVisible(DRAFTING_POLL_INTERVAL_MS, () => this.polls.bump()),
    );
  });

  private setSessionId(sessionId: number | undefined): void {
    this.state.sessionId.set(sessionId);
  }

  private setEditorSession(session: Signal<number | undefined> | null): void {
    this.state.editorSession.set(session);
  }

  /** Follows this session; the same one is read again. */
  follow(sessionId: number): void {
    if (this.state.sessionId() === sessionId) this.sessionData.reload();
    else this.setSessionId(sessionId);
  }

  /**
   * The editor page opens: it shows the session `sessionId` names (none yet on a new course typed
   * by hand), and the session followed is that one while the page is open.
   */
  showInEditor(sessionId: Signal<number | undefined>): void {
    this.setEditorSession(sessionId);
  }

  /** The editor page closes: its session stays the one followed, but is no longer asked about. */
  leaveEditor(sessionId: Signal<number | undefined>): void {
    if (this.state.editorSession() !== sessionId) return;
    const shown = this.editorSessionId();
    if (shown !== undefined) this.setSessionId(shown);
    this.setEditorSession(null);
  }

  /** Reads the session again now, e.g. after a step command or a confirm the server refused. */
  refresh(): void {
    this.polls.bump();
  }

  /** "Dừng": the server stops the step that waits for a proposal; nothing happens when none does. */
  stop(): void {
    const session = this.session$();
    if (session && this.isProposing$()) this.stopMutation.run(session.id);
  }
}
