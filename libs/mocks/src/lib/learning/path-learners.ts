import {
  GivePathCommandSchema,
  WithdrawPathCommandSchema,
  type ManagedPath,
  type Page,
  type PathLearner,
  type PathLearnerState,
} from '@lms/contracts';
import type { FakeRequest } from '../backend/fake-backend';
import { refuse } from './learning-reply';

const learner = (
  userId: string,
  fullName: string,
  over: Partial<PathLearner> = {},
): PathLearner => ({
  userId,
  fullName,
  state: 'existing',
  currentStageName: null,
  requiredDone: 0,
  requiredTotal: 9,
  dueAt: null,
  openingSoon: false,
  overdue: false,
  endReason: null,
  ...over,
});

/** The people of path 101 as the server would answer them: fixed results, never computed here. */
const seededLearners: readonly PathLearner[] = [
  learner('100001', 'Nguyễn Thị Ánh', {
    state: 'active',
    currentStageName: 'Nền tảng CIF',
    requiredDone: 3,
    dueAt: '2026-12-20T16:59:59Z',
    overdue: true,
  }),
  learner('100002', 'Trần Văn Bình', {
    state: 'active',
    currentStageName: 'Nền tảng CIF',
    requiredDone: 1,
    dueAt: '2027-02-25T16:59:59Z',
    openingSoon: true,
  }),
  learner('100003', 'Lê Minh Châu', { state: 'completed', requiredDone: 9 }),
  learner('100004', 'Phạm Quốc Đạt', {
    state: 'withdrawn',
    requiredDone: 2,
    endReason: 'Giao nhầm người',
  }),
  learner('100005', 'Vũ Thu Hà', { state: 'left' }),
  learner('100006', 'Đỗ Hoàng Long'),
  learner('100007', 'Bùi Ngọc Mai'),
  learner('100008', 'Hoàng Gia Nam'),
  learner('100009', 'Đặng Thùy Oanh'),
  learner('100010', 'Ngô Đức Phúc'),
  learner('100011', 'Phan Thanh Sơn'),
  learner('100012', 'Tạ Bảo Trâm'),
];

const ASSIGNABLE: readonly PathLearnerState[] = ['existing', 'withdrawn'];

/** Who follows a path; the caller's right on the Nhóm is checked before. */
export class PathLearners {
  private rows = new Map<number, readonly PathLearner[]>([
    [101, seededLearners],
  ]);

  counts(pathId: number) {
    const active = this.of(pathId).filter((row) => row.state === 'active');
    return {
      activeLearners: active.length,
      overdueLearners: active.filter((row) => row.overdue).length,
    };
  }

  list({ pathId }: ManagedPath, { query }: FakeRequest): Page<PathLearner> {
    const q = (query['q'] ?? '').trim().toLowerCase();
    const page = Number(query['page'] ?? 0);
    const size = Number(query['size'] ?? 20);
    const found = this.of(pathId).filter(
      (row) =>
        (!query['state'] || row.state === query['state']) &&
        (query['overdue'] !== 'true' || row.overdue) &&
        (query['assignable'] !== 'true' || ASSIGNABLE.includes(row.state)) &&
        `${row.userId} ${row.fullName}`.toLowerCase().includes(q),
    );
    return {
      items: found.slice(page * size, (page + 1) * size),
      page,
      size,
      totalElements: found.length,
      totalPages: Math.ceil(found.length / size),
    };
  }

  give(path: ManagedPath, request: FakeRequest): { given: number } {
    const parsed = GivePathCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    if (path.status !== 'published') return refuse('stateConflict');
    const { userIds } = parsed.data;
    const known = this.of(path.pathId);
    if (userIds.some((id) => !known.some((row) => row.userId === id))) {
      return refuse('invalidReference');
    }
    const given = known.filter(
      (row) => userIds.includes(row.userId) && ASSIGNABLE.includes(row.state),
    );
    given.forEach((row) =>
      this.replace(path.pathId, {
        ...row,
        state: 'active',
        currentStageName: path.stages[0].name,
        endReason: null,
      }),
    );
    return { given: given.length };
  }

  withdraw({ pathId }: ManagedPath, request: FakeRequest): null {
    const parsed = WithdrawPathCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    const row =
      this.of(pathId).find((r) => r.userId === request.params['userId']) ??
      refuse('learningNotFound');
    if (row.state !== 'active') return refuse('stateConflict');
    this.replace(pathId, {
      ...row,
      state: 'withdrawn',
      currentStageName: null,
      dueAt: null,
      openingSoon: false,
      overdue: false,
      endReason: parsed.data.reason,
    });
    return null;
  }

  private of(pathId: number): readonly PathLearner[] {
    return this.rows.get(pathId) ?? [];
  }

  private replace(pathId: number, next: PathLearner): void {
    this.rows.set(
      pathId,
      this.of(pathId).map((row) => (row.userId === next.userId ? next : row)),
    );
  }
}
