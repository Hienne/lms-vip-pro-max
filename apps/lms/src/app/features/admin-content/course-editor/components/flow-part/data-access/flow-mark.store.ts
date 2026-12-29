import { Dialog } from '@angular/cdk/dialog';
import {
  computed,
  DestroyRef,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { editingEndpoints, type BlockMark } from '@lms/contracts';
import { confirm, NOW } from '@lms/ui';
import { EMPTY } from 'rxjs';
import { serverMutation } from '../../../../../../core/data-access/server-mutation';
import { EndpointClient } from '../../../../../../core/http/endpoint-client';
import { CourseEditorStore } from '../../../data-access/course-editor.store';
import { EditingChannelStore } from '../../../data-access/editing-channel.store';

/** The server forgets a mark after 3 minutes; a hidden tab still gets a timer every minute. */
export const RENEW_MS = 60_000;
/** Without a change for this long the author is asked, and one renewal later the flow is freed. */
export const IDLE_MS = 15 * 60_000;

interface TakeInput {
  readonly takeOver: boolean;
}

/**
 * The "Đang sửa" mark of one Mô phỏng luồng: one person at a time edits it, the others look. The
 * mark only saves double work. The lesson's version protects the data, so whoever lost the mark
 * keeps their work here and may still try to save it.
 */
@Injectable()
export class FlowMarkStore {
  private readonly client = inject(EndpointClient);
  private readonly editor = inject(CourseEditorStore);
  private readonly channel = inject(EditingChannelStore);
  private readonly dialog = inject(Dialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly now = inject(NOW);
  private readonly state = {
    blockId: signal<Signal<number | undefined> | null>(null),
    mine: signal(false),
    /** Why this page no longer edits a flow it was editing. */
    ended: signal<string | null>(null),
    /** The last answer that named somebody else, for a page without the channel. */
    answered: signal<BlockMark | null>(null),
  };
  private lastChange = 0;
  private asked = false;

  /** The stored flow the mark is for; none on a block or a course that is not saved yet. */
  private readonly place = computed(() => {
    const blockId = this.state.blockId()?.();
    const detail = this.editor.course$();
    return blockId !== undefined && detail && this.editor.isDraft$()
      ? {
          courseId: detail.course.id,
          revisionId: detail.revision.id,
          blockId,
        }
      : null;
  });

  private readonly take = serverMutation(
    (body: TakeInput) => {
      const params = this.place();
      return params
        ? this.client.call(editingEndpoints.takeMark, { params, body })
        : EMPTY;
    },
    { errors: 'alert', onSuccess: (mark) => this.answered(mark) },
  );

  /** A renewal that fails is tried again at the next one; the mark outlives two of them. */
  private readonly renewal = serverMutation(
    (body: TakeInput) => {
      const params = this.place();
      return params
        ? this.client.call(editingEndpoints.takeMark, { params, body })
        : EMPTY;
    },
    { errors: 'alert', onSuccess: (mark) => this.answered(mark) },
  );

  private readonly keepAlive = effect((onCleanup) => {
    if (!this.state.mine()) return;
    const timer = setInterval(() => this.tick(), RENEW_MS);
    onCleanup(() => clearInterval(timer));
  });

  /** Somebody else holds it now: they took it over, or it had run out meanwhile. */
  private readonly watchHolder = effect(() => {
    const holder = this.seenHolder();
    if (!holder) return;
    untracked(() => {
      if (this.state.mine()) this.lost(holder);
    });
  });

  private readonly seenHolder = computed(() => {
    const blockId = this.place()?.blockId;
    return (
      this.channel.marks$().find((mark) => mark.block === blockId && !mark.me)
        ?.name ?? null
    );
  });

  readonly mine$ = this.state.mine.asReadonly();
  /** The flow can be changed here: a mark is held, or there is nobody to share it with yet. */
  readonly editable$ = computed(
    () => this.place() === null || this.state.mine(),
  );
  /** Who else edits it. */
  readonly holder$ = computed(() =>
    this.channel.channel$() === 'open'
      ? this.seenHolder()
      : (this.state.answered()?.name ?? null),
  );
  readonly ended$ = this.state.ended.asReadonly();
  readonly canTakeOver$ = this.editor.manages$;
  readonly isTaking$ = this.take.isPending;
  readonly error$ = this.take.error;

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.state.mine()) this.release();
    });
  }

  follow(blockId: Signal<number | undefined>): void {
    this.state.blockId.set(blockId);
  }

  /** The author changed something in the flow or its Kịch bản. */
  touch(): void {
    this.lastChange = this.now();
  }

  edit(): void {
    this.state.ended.set(null);
    this.take.run({ takeOver: false });
  }

  askToTakeOver(): void {
    const name = this.holder$() ?? 'Người khác';
    confirm(this.dialog, {
      title: 'Tiếp quản luồng này?',
      message: `${name} đang sửa. ${name} sẽ thấy bạn đã tiếp quản và chỉ còn xem được; phần chưa lưu vẫn ở trên trang của họ.`,
      confirmLabel: 'Tiếp quản',
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((yes) => {
        if (!yes) return;
        this.state.ended.set(null);
        this.take.run({ takeOver: true });
      });
  }

  giveUp(reason: string | null = null): void {
    this.state.mine.set(false);
    this.state.ended.set(reason);
    this.release();
  }

  private answered(mark: BlockMark): void {
    this.state.answered.set(mark.mine ? null : mark);
    if (mark.mine) {
      if (!this.state.mine()) this.touch();
      this.state.mine.set(true);
    } else if (this.state.mine()) {
      this.lost(mark.name);
    }
  }

  private lost(name: string): void {
    this.state.mine.set(false);
    this.state.ended.set(
      `${name} đang sửa luồng này thay bạn. Phần bạn đã sửa vẫn ở đây: bấm Lưu để giữ, hoặc đóng bài để bỏ.`,
    );
  }

  private tick(): void {
    if (this.asked) {
      this.giveUp(
        'Đã 15 phút không có thay đổi nên luồng được trả lại để người khác sửa. Phần bạn đã sửa vẫn ở đây.',
      );
      return;
    }
    this.renewal.run({ takeOver: false });
    if (this.now() - this.lastChange >= IDLE_MS) this.askIfStillHere();
  }

  private askIfStillHere(): void {
    this.asked = true;
    confirm(this.dialog, {
      title: 'Bạn còn sửa luồng này không?',
      message:
        'Đã 15 phút không có thay đổi. Sau 1 phút nữa, luồng được trả lại để người khác sửa; phần bạn đã sửa vẫn ở đây.',
      confirmLabel: 'Tiếp tục sửa',
      cancelLabel: 'Ngừng sửa',
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((stay) => {
        this.asked = false;
        if (!stay) {
          if (this.state.mine()) this.giveUp();
          return;
        }
        this.touch();
        // Answered after it was given up: it is asked for again, like the first time.
        if (!this.state.mine()) this.edit();
      });
  }

  /** Runs on after the page closed the lesson; a mark that stays behind ends by itself. */
  private release(): void {
    const params = untracked(this.place);
    if (params)
      this.client
        .call(editingEndpoints.releaseMark, { params })
        .subscribe({ error: () => undefined });
  }
}
