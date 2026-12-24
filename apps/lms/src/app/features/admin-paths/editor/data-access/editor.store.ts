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
  type ManagedPath,
  type SavePathCommand,
} from '@lms/contracts';
import { confirm, type ConfirmOptions } from '@lms/ui';
import { filter, map, of, switchMap, tap, type Observable } from 'rxjs';
import { serverData } from '../../../../core/data-access/server-data';
import { serverMutation } from '../../../../core/data-access/server-mutation';
import { EndpointClient } from '../../../../core/http/endpoint-client';
import { locateProblems } from './path-problems';

export type PathFields = Omit<SavePathCommand, 'expectedVersion'>;

/** What the caller asked for; `fields` are the changes to save first, if any. */
interface PathCommand {
  readonly kind: 'save' | 'publish' | 'archive';
  readonly path: ManagedPath;
  readonly fields?: PathFields;
}

const DONE = {
  save: 'Đã lưu nháp',
  publish: 'Đã phát hành lộ trình',
  archive: 'Đã ngừng dùng lộ trình',
} as const;

const REFUSED = {
  save: 'Chưa lưu được lộ trình',
  publish: 'Chưa phát hành được lộ trình',
  archive: 'Chưa ngừng dùng được lộ trình',
} as const;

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

  readonly path$ = this.state.path.asReadonly();
  readonly pickingFor$ = this.state.pickingFor.asReadonly();
  readonly isEditable$ = computed(() => this.path$()?.status === 'draft');
  readonly loadError$ = this.data.error;
  readonly isNotFound$ = computed(
    () =>
      this.pathId() === undefined ||
      this.loadError$()?.messageCode === 'LEARNING-NOT_FOUND',
  );
  readonly isBusy$ = this.mutation.isPending;
  readonly error$ = this.mutation.error;
  readonly errorHeading$ = computed(
    () => REFUSED[this.state.command()?.kind ?? 'save'],
  );
  /** Someone else saved the path since it was read. */
  readonly isStale$ = computed(
    () => this.error$()?.messageCode === 'LEARNING-CONFLICT',
  );
  /** What the server found wrong, at the stage or course it names. */
  readonly problems$ = computed(() => {
    const error = this.error$();
    // A refused save speaks of what was sent, a refused publish of what is stored.
    const stages =
      error?.messageCode === 'LEARNING-PATH_NOT_PUBLISHABLE'
        ? this.path$()?.stages
        : this.state.command()?.fields?.stages;
    return locateProblems(error?.fieldErrors ?? [], stages ?? []);
  });
  /** One problem's own message does not say where it is; the place carries it instead. */
  readonly errorMessage$ = computed(() => {
    const { stages, courses } = this.problems$();
    const places = stages.size + courses.size;
    return places
      ? `Có ${places} chỗ cần sửa, lý do ghi ngay tại chặng hoặc khóa bên dưới.`
      : this.error$()?.message;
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

  private setPickingFor(key: string | undefined): void {
    this.state.pickingFor.set(key);
  }

  save(fields: PathFields): void {
    this.run('save', fields);
  }

  /** Asks first, then saves `fields` when there are changes and publishes what the server stored. */
  publish(fields?: PathFields): void {
    const path = this.path$();
    if (!path) return;
    this.ask(
      {
        title: 'Phát hành lộ trình?',
        message: `Người vào ${path.teamName} từ lúc này sẽ tự nhận lộ trình. Người đang ở trong nhóm không bị giao gì. Mọi học viên của ${path.orgName} xem được lộ trình để tham khảo.`,
        confirmLabel: 'Phát hành',
      },
      () => this.run('publish', fields),
    );
  }

  archive(): void {
    this.ask(
      {
        title: 'Ngừng dùng lộ trình?',
        message:
          'Người vào nhóm sau này không nhận lộ trình nữa. Người đang theo vẫn học tiếp; những người khác không còn thấy lộ trình.',
        confirmLabel: 'Ngừng dùng',
        tone: 'warning',
      },
      () => this.run('archive'),
    );
  }

  /** Reads the path again; the form follows it and drops what was not saved. */
  reload(): void {
    this.mutation.reset();
    this.data.reload();
  }

  pickCourses(stageKey: string): void {
    this.setPickingFor(stageKey);
  }

  closePicker(): void {
    this.setPickingFor(undefined);
  }

  private run(kind: PathCommand['kind'], fields?: PathFields): void {
    const path = this.path$();
    if (!path || this.isBusy$()) return;
    const command = { kind, path, fields };
    this.setCommand(command);
    this.mutation.run(command);
  }

  private send({ kind, path, fields }: PathCommand): Observable<ManagedPath> {
    const params = { pathId: path.pathId };
    const saved = fields
      ? this.client.call(pathAdminEndpoints.save, {
          params,
          body: { expectedVersion: path.rowVersion, ...fields },
        })
      : of(path);
    if (kind === 'save') return saved;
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
