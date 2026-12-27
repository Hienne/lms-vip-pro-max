import { Dialog } from '@angular/cdk/dialog';
import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  pathAdminEndpoints,
  type FieldError,
  type ManagedPath,
  type PathEditPreview,
  type SavePathCommand,
} from '@lms/contracts';
import { confirm, type ConfirmOptions } from '@lms/ui';
import { filter, map, of, switchMap, tap, type Observable } from 'rxjs';
import { serverData } from '../../../../core/data-access/server-data';
import { serverMutation } from '../../../../core/data-access/server-mutation';
import { EndpointClient } from '../../../../core/http/endpoint-client';
import {
  pathFields,
  pathFormFrom,
  type PathValue,
} from '../../data-access/path-form';
import { locateProblems } from './path-problems';

/** What the caller asked for; `value` is the form to save first, if it has changes. */
interface PathCommand {
  /** `apply` saves a path in use, `save` a draft. */
  readonly kind: 'save' | 'apply' | 'publish' | 'archive';
  readonly path: ManagedPath;
  readonly value?: PathValue;
}

const DONE = {
  save: 'Đã lưu nháp',
  apply: 'Đã áp dụng thay đổi',
  publish: 'Đã phát hành lộ trình',
  archive: 'Đã ngừng dùng lộ trình',
} as const;

const REFUSED = {
  save: 'Chưa lưu được lộ trình',
  apply: 'Chưa áp dụng được thay đổi',
  publish: 'Chưa phát hành được lộ trình',
  archive: 'Chưa ngừng dùng được lộ trình',
} as const;

const saveBody = (path: ManagedPath, value: PathValue): SavePathCommand => ({
  expectedVersion: path.rowVersion,
  ...pathFields(value),
});

/** The server's numbers for an edit of a path in use, as the question before it is applied. */
function effectOf(effect: PathEditPreview): string {
  const { affectedLearners, requiredAdded, requiredRemoved } = effect;
  const courses = [
    requiredAdded ? `thêm ${requiredAdded}` : '',
    requiredRemoved ? `bớt ${requiredRemoved}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  return [
    affectedLearners
      ? `${affectedLearners} người đang theo lộ trình bị ảnh hưởng.`
      : 'Không ai đang theo lộ trình bị ảnh hưởng.',
    courses
      ? `${courses[0].toUpperCase()}${courses.slice(1)} khóa bắt buộc.`
      : 'Không thêm hay bớt khóa bắt buộc.',
    affectedLearners
      ? 'Chặng đã học xong giữ nguyên. Các chặng còn lại theo bản mới sau ít phút, hạn tính lại từ ngày mở chặng.'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** One path in its editor: read, saved as a whole, published, retired, and read again after a version conflict. */
@Injectable()
export class PathEditorStore {
  private readonly client = inject(EndpointClient);
  private readonly dialog = inject(Dialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);

  private readonly pathId = toSignal(
    this.route.paramMap.pipe(
      map((params) => {
        const id = Number(params.get('id'));
        return Number.isInteger(id) && id > 0 ? id : undefined;
      }),
    ),
    { initialValue: undefined },
  );

  private readonly data = serverData(
    (pathId: number) =>
      this.client.call(pathAdminEndpoints.path, { params: { pathId } }),
    { params: () => this.pathId() },
  );

  private readonly state = {
    /** The server's last word on the path: what was read, then the answer to each command. */
    path: linkedSignal<ManagedPath | undefined>(() => this.data.value()),
    /** The last command sent, which its refusal is about. */
    command: signal<PathCommand | undefined>(undefined),
    /** What the preview says would block the change, found before anything was sent to be saved. */
    blocking: signal<readonly FieldError[]>([]),
    /** The row key of the stage that courses are being added to. */
    pickingFor: signal<string | undefined>(undefined),
  };

  private readonly mutation = serverMutation(
    (command: PathCommand) => this.send(command),
    {
      errors: 'alert',
      success: ({ kind }) => DONE[kind],
      onSuccess: (path) => this.setPath(path),
    },
  );

  /** Asks the server what an edit of a path in use would do, then asks the user with its answer. */
  private readonly preview = serverMutation(
    (command: PathCommand & { readonly value: PathValue }) =>
      this.client
        .call(pathAdminEndpoints.preview, {
          params: { pathId: command.path.pathId },
          body: saveBody(command.path, command.value),
        })
        .pipe(map((effect) => ({ command, effect }))),
    {
      errors: 'alert',
      onSuccess: ({ command, effect }) => {
        this.setBlocking(effect.problems);
        if (effect.problems.length) return;
        this.ask(
          {
            title: 'Áp dụng thay đổi?',
            message: effectOf(effect),
            confirmLabel: 'Áp dụng',
          },
          () => this.run('apply', command.value),
        );
      },
    },
  );

  readonly path$ = this.state.path.asReadonly();
  readonly pickingFor$ = this.state.pickingFor.asReadonly();
  readonly isEditable$ = computed(() => {
    const status = this.path$()?.status;
    return status === 'draft' || status === 'published';
  });
  readonly loadError$ = this.data.error;
  readonly isNotFound$ = computed(
    () =>
      this.pathId() === undefined ||
      this.loadError$()?.messageCode === 'LEARNING-NOT_FOUND',
  );
  readonly isBusy$ = this.mutation.isPending;
  private readonly error$ = computed(
    () => this.mutation.error() ?? this.preview.error(),
  );
  private readonly fieldErrors$ = computed(
    () => this.error$()?.fieldErrors ?? this.state.blocking(),
  );
  readonly isRefused$ = computed(
    () => !!this.error$() || this.fieldErrors$().length > 0,
  );
  readonly errorHeading$ = computed(
    () => REFUSED[this.state.command()?.kind ?? 'save'],
  );
  /** Someone else saved the path since it was read. */
  readonly isStale$ = computed(
    () => this.error$()?.messageCode === 'LEARNING-CONFLICT',
  );
  /** What the server found wrong, at the stage or course it names. */
  readonly problems$ = computed(() => {
    const path = this.path$();
    const command = this.state.command();
    // A refused save speaks of what was sent, a refused publish of what is stored.
    const speaksOfStored =
      command?.kind === 'publish' &&
      this.error$()?.messageCode === 'LEARNING-PATH_NOT_PUBLISHABLE';
    const { stages = [] } =
      (speaksOfStored ? path && pathFormFrom(path) : command?.value) ?? {};
    return locateProblems(this.fieldErrors$(), stages);
  });
  /** One problem's own message does not say where it is; the place carries it instead. */
  readonly errorMessage$ = computed(() => {
    const { stages, courses } = this.problems$();
    const places = stages.size + courses.size;
    return places
      ? `Có ${places} chỗ cần sửa, lý do ghi ngay tại chặng hoặc khóa bên dưới.`
      : (this.error$()?.message ?? this.fieldErrors$()[0]?.message);
  });
  /** Courses of the path that cannot be assigned any more, such as one paused after publishing. */
  readonly blockedCourses$ = computed(() =>
    (this.path$()?.stages ?? [])
      .flatMap((stage) => stage.courses)
      .filter((course) => course.issue !== null)
      .map((course) => course.title),
  );

  private setPath(path: ManagedPath): void {
    this.state.path.set(path);
  }

  private setCommand(command: PathCommand | undefined): void {
    this.state.command.set(command);
  }

  private setBlocking(problems: readonly FieldError[]): void {
    this.state.blocking.set(problems);
  }

  private setPickingFor(key: string | undefined): void {
    this.state.pickingFor.set(key);
  }

  /** Saves a draft at once; for a path in use, asks first with what the change does to its learners. */
  save(value: PathValue): void {
    const path = this.path$();
    if (path?.status !== 'published') return this.run('save', value);
    if (this.isBusy$() || this.preview.isPending()) return;
    this.forgetRefusal();
    const command = { kind: 'apply', path, value } as const;
    this.setCommand(command);
    this.preview.run(command);
  }

  /** Asks first, then saves `value` when there are changes and publishes what the server stored. */
  publish(value?: PathValue): void {
    const path = this.path$();
    if (!path) return;
    this.ask(
      {
        title: 'Phát hành lộ trình?',
        message: `Người vào ${path.teamName} từ lúc này sẽ tự nhận lộ trình. Người đang ở trong nhóm không bị giao gì. Mọi học viên của ${path.orgName} xem được lộ trình để tham khảo.`,
        confirmLabel: 'Phát hành',
      },
      () => this.run('publish', value),
    );
  }

  archive(hasChanges: boolean): void {
    this.ask(
      {
        title: 'Ngừng dùng lộ trình?',
        message:
          'Người vào nhóm sau này không nhận lộ trình nữa. Người đang theo vẫn học tiếp; những người khác không còn thấy lộ trình.' +
          (hasChanges ? ' Những thay đổi chưa lưu sẽ mất.' : ''),
        confirmLabel: 'Ngừng dùng',
        tone: 'warning',
      },
      () => this.run('archive'),
    );
  }

  /** Reads the path again; the form follows it and drops what was not saved. */
  reload(): void {
    this.forgetRefusal();
    this.data.reload();
  }

  pickCourses(stageKey: string): void {
    this.setPickingFor(stageKey);
  }

  closePicker(): void {
    this.setPickingFor(undefined);
  }

  private forgetRefusal(): void {
    this.mutation.reset();
    this.preview.reset();
    this.setBlocking([]);
  }

  private run(kind: PathCommand['kind'], value?: PathValue): void {
    const path = this.path$();
    if (!path || this.isBusy$()) return;
    this.forgetRefusal();
    const command = { kind, path, value };
    this.setCommand(command);
    this.mutation.run(command);
  }

  private send({ kind, path, value }: PathCommand): Observable<ManagedPath> {
    const params = { pathId: path.pathId };
    const saved = value
      ? this.client.call(pathAdminEndpoints.save, {
          params,
          body: saveBody(path, value),
        })
      : of(path);
    if (kind === 'save' || kind === 'apply') return saved;
    return saved.pipe(
      // Kept even when the next step is refused: the server has these changes now.
      tap((current) => this.setPath(current)),
      switchMap((current) =>
        this.client.call(pathAdminEndpoints[kind], {
          params,
          body: { expectedVersion: current.rowVersion },
        }),
      ),
    );
  }

  private ask(options: ConfirmOptions, then: () => void): void {
    confirm(this.dialog, options)
      .pipe(filter(Boolean), takeUntilDestroyed(this.destroyRef))
      .subscribe(then);
  }
}
