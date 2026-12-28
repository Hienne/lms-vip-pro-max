import {
  FollowUpExtendCommandSchema,
  FollowUpRemindCommandSchema,
  type FollowUpExtendResult,
  type FollowUpFilter,
  type FollowUpLearner,
  type FollowUpLessons,
  type FollowUpOverview,
  type FollowUpQuestions,
  type FollowUpRemindResult,
  type FollowUpResultCode,
  type Page,
} from '@lms/contracts';
import type { FakeRequest } from '../backend/fake-backend';
import { refuse } from './learning-reply';

/** The course the seeded people learn. */
const COURSE = { id: 1, code: 'CIF-01', title: 'Mở CIF khách hàng cá nhân' };
const PUBLISHED = { id: 12, no: 2 };
const OLDER = { id: 11, no: 1 };
const AS_OF = '2026-10-27T02:00:00Z';

const learner = (
  userId: string,
  fullName: string,
  over: Partial<FollowUpLearner> = {},
): FollowUpLearner => ({
  userId,
  fullName,
  orgName: 'Ban QL&PT Core Banking',
  teamName: 'Nhóm Tín dụng',
  revisionId: PUBLISHED.id,
  revisionNo: PUBLISHED.no,
  olderRevision: false,
  state: 'in_progress',
  status: 'in_progress',
  progressPercent: 40,
  dueAt: '2026-11-20T10:00:00Z',
  opensAt: null,
  lastActivityAt: '2026-10-26T02:00:00Z',
  remindBlockedBy: null,
  extendBlockedBy: null,
  ...over,
});

/** As the server would answer them: fixed states and rights, never computed here. */
const seeded: readonly FollowUpLearner[] = [
  learner('200001', 'Nguyễn Thị Ánh', {
    state: 'overdue',
    dueAt: '2026-10-20T10:00:00Z',
    lastActivityAt: '2026-10-10T02:00:00Z',
  }),
  learner('200002', 'Trần Văn Bình', {
    state: 'slow',
    lastActivityAt: '2026-10-12T02:00:00Z',
    remindBlockedBy: 'ALREADY_REMINDED_TODAY',
  }),
  learner('200003', 'Lê Minh Châu', {
    state: 'not_started',
    status: 'not_started',
    progressPercent: 0,
    lastActivityAt: null,
    extendBlockedBy: 'MANAGED_BY_PATH',
  }),
  learner('200004', 'Phạm Quốc Đạt', {
    state: 'slow',
    revisionId: OLDER.id,
    revisionNo: OLDER.no,
    olderRevision: true,
    dueAt: null,
    lastActivityAt: '2026-10-08T02:00:00Z',
    remindBlockedBy: 'NO_OBLIGATION',
    extendBlockedBy: 'NO_OBLIGATION',
  }),
  learner('200005', 'Vũ Thu Hà'),
  learner('200006', 'Đỗ Hoàng Long', {
    state: 'completed',
    status: 'completed',
    progressPercent: 100,
    remindBlockedBy: 'COMPLETED',
    extendBlockedBy: 'COMPLETED',
  }),
];

/** Who stands where: lesson 101 holds one overdue and one slow person. */
const STOPPED: Readonly<Record<string, readonly string[]>> = {
  '101': ['200001', '200002'],
  final: [],
};

const courseOf = ({ params }: FakeRequest): number =>
  Number(params['courseId']);

const ATTENTION: readonly string[] = ['overdue', 'slow', 'not_started'];

/** Theo dõi khóa học: course 1 has people, every other course has none. */
export class CourseFollowUp {
  private rows = seeded;

  overview(request: FakeRequest): FollowUpOverview {
    const courseId = courseOf(request);
    const rows = this.of(courseId);
    const count = (state: FollowUpFilter) =>
      rows.filter((row) => row.state === state).length;
    return {
      dataAsOf: AS_OF,
      courseId,
      courseCode: COURSE.code,
      courseTitle: COURSE.title,
      publishedRevisionId: PUBLISHED.id,
      publishedRevisionNo: PUBLISHED.no,
      open: true,
      idleDays: 7,
      counts: {
        learners: rows.length,
        notStarted: count('not_started'),
        notOpen: 0,
        slow: count('slow'),
        overdue: count('overdue'),
        completed: count('completed'),
        averageProgress: 43.3,
      },
      waitingQuestions: 0,
      teams: [
        { id: 1, name: 'Nhóm Tín dụng' },
        { id: 2, name: 'Nhóm Tiền gửi' },
      ],
    };
  }

  learners(request: FakeRequest): Page<FollowUpLearner> {
    const courseId = courseOf(request);
    const { query } = request;
    const q = (query['q'] ?? '').trim().toLowerCase();
    const page = Number(query['page'] ?? 0);
    const size = Number(query['size'] ?? 20);
    const state = query['state'];
    const stopped =
      query['stoppedAtFinalExam'] === 'true'
        ? STOPPED['final']
        : query['stoppedLessonId'] && (STOPPED[query['stoppedLessonId']] ?? []);
    const found = this.of(courseId).filter(
      (row) =>
        (!state ||
          row.state === state ||
          (state === 'attention' && ATTENTION.includes(row.state))) &&
        (!query['revisionId'] ||
          row.revisionId === Number(query['revisionId'])) &&
        (!stopped || stopped.includes(row.userId)) &&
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

  lessons(request: FakeRequest): FollowUpLessons {
    const courseId = courseOf(request);
    const { query } = request;
    const older = Number(query['revisionId']) === OLDER.id;
    const any = this.of(courseId).length > 0;
    const lesson = (lessonId: number, title: string, opened = 0) => ({
      lessonId,
      title,
      chapterTitle: 'Chương 1: Tổng quan',
      lessonType: 'TEXT',
      required: true,
      stopped: opened,
      opened,
      notOpened: 0,
      failed: 0,
      completed: 1,
    });
    return {
      dataAsOf: AS_OF,
      revisionId: older ? OLDER.id : PUBLISHED.id,
      revisionNo: older ? OLDER.no : PUBLISHED.no,
      revisions: [
        {
          id: PUBLISHED.id,
          revisionNo: PUBLISHED.no,
          published: true,
          inProgress: 3,
          stopped: 2,
        },
        {
          id: OLDER.id,
          revisionNo: OLDER.no,
          published: false,
          inProgress: 1,
          stopped: 1,
        },
      ],
      lessons: any
        ? [
            lesson(100, 'Giới thiệu CIF'),
            lesson(101, 'Hồ sơ mở CIF', older ? 0 : 2),
          ]
        : [],
      stoppedAtFinalExam: older ? null : 0,
      unknownPosition: older ? 1 : 0,
    };
  }

  questions(request: FakeRequest): FollowUpQuestions {
    const courseId = courseOf(request);
    const { query } = request;
    const size = Number(query['size'] ?? 10);
    const items = this.of(courseId).length
      ? [
          {
            questionId: 1,
            questionVersion: 1,
            code: 'CIF-Q01',
            contentPreview: 'Giấy tờ nào bắt buộc khi mở CIF?',
            timesServed: 10,
            timesCorrect: 3,
            timesBlank: 1,
            wrongPercent: 70,
            inBank: true,
            bankProgramId: 1,
          },
          {
            questionId: 2,
            questionVersion: 1,
            code: null,
            contentPreview: 'Ai duyệt hồ sơ CIF?',
            timesServed: 8,
            timesCorrect: 4,
            timesBlank: 0,
            wrongPercent: 50,
            inBank: false,
            bankProgramId: null,
          },
        ]
      : [];
    return {
      minAnswers: 5,
      quizzes: [
        { id: 1, name: 'Kiểm tra chương 1' },
        { id: 2, name: 'Kiểm tra cuối khóa' },
      ],
      questions: {
        items,
        page: 0,
        size,
        totalElements: items.length,
        totalPages: items.length ? 1 : 0,
      },
    };
  }

  remind(request: FakeRequest): FollowUpRemindResult {
    const courseId = courseOf(request);
    const parsed = FollowUpRemindCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    const results = parsed.data.userIds.map((userId) =>
      this.result(courseId, userId, (row) => row.remindBlockedBy),
    );
    this.change(results, { remindBlockedBy: 'ALREADY_REMINDED_TODAY' });
    return { results, emailExpected: null, withoutEmail: null };
  }

  extend(request: FakeRequest): FollowUpExtendResult {
    const courseId = courseOf(request);
    const parsed = FollowUpExtendCommandSchema.safeParse(request.body);
    if (!parsed.success) return refuse('validationFailed');
    const { learners, dueAt } = parsed.data;
    const results = learners.map(({ userId, shownDueAt }) =>
      this.result(
        courseId,
        userId,
        (row) =>
          row.extendBlockedBy ?? (row.dueAt === shownDueAt ? null : 'CHANGED'),
      ),
    );
    this.change(results, { dueAt });
    return { results };
  }

  private of(courseId: number): readonly FollowUpLearner[] {
    return courseId === COURSE.id ? this.rows : [];
  }

  private result(
    courseId: number,
    userId: string,
    blockedBy: (row: FollowUpLearner) => FollowUpResultCode | null,
  ) {
    const row = this.of(courseId).find((r) => r.userId === userId);
    return {
      userId,
      fullName: row?.fullName ?? null,
      code: row ? (blockedBy(row) ?? 'DONE') : ('NOT_A_LEARNER' as const),
    };
  }

  private change(
    results: readonly { userId: string; code: FollowUpResultCode }[],
    over: Partial<FollowUpLearner>,
  ): void {
    const done = results
      .filter(({ code }) => code === 'DONE')
      .map(({ userId }) => userId);
    this.rows = this.rows.map((row) =>
      done.includes(row.userId) ? { ...row, ...over } : row,
    );
  }
}
