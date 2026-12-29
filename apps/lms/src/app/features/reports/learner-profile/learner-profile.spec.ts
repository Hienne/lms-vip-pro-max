import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  learnerProfileEndpoints as e,
  learningReportEndpoints,
  type AnyEndpoint,
} from '@lms/contracts';
import { backendRefusal, envelopeError, envelopeOk } from '@lms/mocks';
import type { MockInstance } from 'vitest';
import { createAppRoutes } from '../../../app.routes';
import { provideAppConfig } from '../../../core/config/app-config';
import { testAppConfig } from '../../../core/config/app-config.testing';
import { MockBackend } from '../../../core/dev/mock-api/mock-api.interceptor';
import {
  provideMockBackendHttp,
  signInToMockBackend,
} from '../../../core/dev/mock-api/mock-backend.testing';
import { SessionStore } from '../../../core/session/session.store';
import {
  FakeSessionStore,
  fakeSession,
  seedProfile,
} from '../../../core/session/session.testing';

const PAGE = '/reports/learners/000004';

describe('LearnerProfile', () => {
  let harness: RouterTestingHarness;
  let el: HTMLElement;
  let handle: MockInstance<MockBackend['handle']>;
  /** Answers given instead of the mock's, by endpoint. */
  let replies: Map<AnyEndpoint, ReturnType<MockBackend['handle']>>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockBackendHttp(),
        provideAppConfig(testAppConfig({ mockApi: true, mockBackend: true })),
        provideRouter(createAppRoutes({ devTools: true })),
        { provide: SessionStore, useClass: FakeSessionStore },
      ],
    });
    replies = new Map();
    const backend = TestBed.inject(MockBackend);
    handle = vi
      .spyOn(backend, 'handle')
      .mockImplementation(
        (endpoint, request) =>
          replies.get(endpoint) ??
          MockBackend.prototype.handle.call(backend, endpoint, request),
      );
  });

  async function settle(): Promise<void> {
    for (let i = 0; i < 6; i++) {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    TestBed.tick();
    el = harness.routeNativeElement as HTMLElement;
  }

  async function open(url = PAGE) {
    signInToMockBackend('quantri.ban');
    fakeSession().user.set(seedProfile('000003'));
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await settle();
  }

  const text = (node: Element | null = el) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const link = (label: string, root: ParentNode = el) =>
    Array.from(root.querySelectorAll('a')).find(
      (a) => text(a) === label,
    ) as HTMLAnchorElement;
  const click = async (a: HTMLAnchorElement) => {
    a.click();
    // The first visit also loads the screen's code.
    const router = TestBed.inject(Router);
    await vi.waitFor(() => expect(router.currentNavigation()).toBeNull(), {
      timeout: 20_000,
    });
    await settle();
  };
  const figure = (label: string) =>
    Array.from(el.querySelectorAll('ui-stat')).find((stat) =>
      text(stat).startsWith(label),
    ) as HTMLElement;
  /** The mock's own answer, with some of it replaced. */
  const profile = (over: object = {}) => ({
    status: 200,
    body: envelopeOk({
      generatedAt: '2026-12-29T02:00:00Z',
      userId: '000004',
      fullName: 'Học viên tiền gửi Demo',
      orgName: 'Ban Quản lý và phát triển Core Banking',
      teamName: 'Nhóm BA&QC Tiền gửi',
      accountStatus: 'active',
      counts: {
        courses: 0,
        completed: 0,
        inProgress: 0,
        notStarted: 0,
        overdue: 0,
      },
      paths: [],
      ...over,
    }),
  });

  it('says who the person is and shows the figures the learning report has for them', async () => {
    await open();
    expect(text(el.querySelector('h1'))).toBe('Học viên tiền gửi Demo');
    expect(text(el.querySelector('.page-header__desc'))).toBe(
      '000004 · Ban Quản lý và phát triển Core Banking · Nhóm BA&QC Tiền gửi',
    );
    const summary = TestBed.inject(MockBackend).handle(
      learningReportEndpoints.summary,
      {
        ...handle.mock.calls.find(([called]) => called === e.overview)![1],
        params: {},
        query: { userId: '000004' },
      },
    )!.body.data as { counts: Record<string, number> };
    expect(summary.counts['enrollments']).toBeGreaterThan(0);
    for (const [label, key] of [
      ['Khóa học', 'enrollments'],
      ['Đã hoàn thành', 'completed'],
      ['Đang học', 'inProgress'],
      ['Chưa học', 'notStarted'],
      ['Quá hạn', 'overdue'],
    ])
      expect(text(figure(label)), label).toBe(`${label}${summary.counts[key]}`);
  });

  it.each([
    ['locked', 'Tài khoản đã khóa'],
    ['inactive', 'Tài khoản ngừng hoạt động'],
  ])('says in words that the account is %s', async (accountStatus, words) => {
    replies.set(e.overview, profile({ accountStatus, teamName: null }));
    await open();
    expect(text(el.querySelector('.page-header__desc'))).toBe(
      `000004 · Ban Quản lý và phát triển Core Banking · ${words}`,
    );
  });

  it('explains a person out of scope and leads back to the reports', async () => {
    replies.set(e.overview, backendRefusal('learningNotFound'));
    await open();
    expect(text(el.querySelector('h1'))).toBe(
      'Không tìm thấy học viên trong phạm vi của bạn.',
    );
    expect(text()).toContain('Người này có thể đã chuyển sang nhóm khác.');
    expect(link('Về báo cáo').getAttribute('href')).toBe(
      '/reports/progress?view=learners',
    );
  });

  it('still offers the reports when the refused page was opened from a user page', async () => {
    replies.set(e.overview, backendRefusal('learningNotFound'));
    history.replaceState({ from: '/admin/users/000004' }, '');
    await open();
    history.replaceState(null, '');
    expect(link('Về trang người dùng').getAttribute('href')).toBe(
      '/admin/users/000004',
    );
    expect(link('Về báo cáo').getAttribute('href')).toBe('/reports');
  });

  it('refuses someone without a report grant without offering a retry', async () => {
    replies.set(e.overview, backendRefusal('accessDenied'));
    await open();
    expect(text(el.querySelector('h1'))).toBe(
      'Bạn không có quyền xem hồ sơ học tập',
    );
    expect(el.querySelector('button')).toBeNull();
  });

  describe('Khóa học', () => {
    const table = () => el.querySelector('app-profile-course-list table');
    const rows = () =>
      Array.from(table()?.querySelectorAll('tbody tr') ?? []).map((row) =>
        text(row),
      );
    const lastQuery = () =>
      handle.mock.calls.filter(([called]) => called === e.courses).at(-1)![1]
        .query;
    const course = (over: object = {}) => ({
      courseId: 1,
      courseCode: 'CIF-01',
      courseTitle: 'Mở CIF khách hàng cá nhân',
      programName: null,
      status: 'in_progress',
      progressPercent: 40,
      assigned: true,
      mandatory: true,
      enrolledAt: '2026-10-01T02:00:00Z',
      lastAccessAt: null,
      completedAt: null,
      dueAt: '2026-10-20T10:00:00Z',
      overdue: false,
      enrolledTeamName: null,
      ...over,
    });
    const courses = (...items: object[]) => ({
      status: 200,
      body: envelopeOk({
        items,
        page: 0,
        size: 20,
        totalElements: items.length,
        totalPages: items.length ? 1 : 0,
      }),
    });

    it('asks for the newest enrolments first and links no title', async () => {
      await open();
      expect(lastQuery()).toEqual({
        sort: 'enrolledAt,desc',
        page: '0',
        size: '20',
      });
      expect(rows().length).toBeGreaterThan(0);
      expect(table()!.querySelector('a')).toBeNull();
    });

    it('filters by a figure or a choice, and keeps the filter and the way back', async () => {
      const report = '/reports/progress?view=learners';
      await open(report);
      await click(link('Học viên tiền gửi Demo'));
      figure('Đang học').querySelector('button')!.click();
      await settle();
      expect(lastQuery()).toMatchObject({ status: 'in_progress', page: '0' });
      const router = TestBed.inject(Router);
      expect(router.url).toBe(`${PAGE}?filter=in_progress`);
      expect(router.lastSuccessfulNavigation()?.extras.state).toEqual({
        from: report,
      });
      const late = Array.from(
        el.querySelectorAll<HTMLElement>('ui-segmented [role=option]'),
      ).find((b) => text(b) === 'Quá hạn')!;
      late.click();
      await settle();
      expect(lastQuery()).toMatchObject({ overdue: 'true' });
      expect(lastQuery()).not.toHaveProperty('status');
      expect(link('Về báo cáo').getAttribute('href')).toBe(report);
    });

    it('reads the filter, the sort and the page of the URL and drops what it cannot hold', async () => {
      await open(`${PAGE}?filter=completed&sort=dueAt,asc&page=2&size=10`);
      expect(lastQuery()).toEqual({
        status: 'completed',
        sort: 'dueAt,asc',
        page: '1',
        size: '10',
      });
      await harness.navigateByUrl('/reports');
      await harness.navigateByUrl(
        `${PAGE}?filter=late&sort=name,asc&page=-1&size=7`,
      );
      await settle();
      expect(lastQuery()).toEqual({
        sort: 'enrolledAt,desc',
        page: '0',
        size: '20',
      });
    });

    it('names the Nhóm at enrolment only where the server sends one', async () => {
      replies.set(
        e.courses,
        courses(
          course({ enrolledTeamName: 'Nhóm A' }),
          course({ courseId: 2, courseTitle: 'Tiền gửi', overdue: true }),
        ),
      );
      await open();
      expect(rows()[0]).toContain('Ghi danh khi ở Nhóm A');
      expect(rows()[0]).toContain('Đang học');
      expect(rows()[1]).not.toContain('Ghi danh khi ở');
      expect(rows()[1]).toContain('Quá hạn');
    });

    it('tells a person without courses from a filter without matches', async () => {
      replies.set(e.courses, courses());
      await open();
      expect(text()).toContain('Chưa có khóa học nào.');
      figure('Quá hạn').querySelector('button')!.click();
      await settle();
      expect(text()).toContain('Không có khóa học phù hợp với bộ lọc.');
    });

    it('keeps the other parts when only the courses fail', async () => {
      replies.set(e.courses, {
        status: 500,
        body: envelopeError('CORE-INTERNAL_ERROR', 'Lỗi', 'Chưa tải được.'),
      });
      await open();
      expect(text(el.querySelector('h1'))).toBe('Học viên tiền gửi Demo');
      expect(text(el.querySelector('app-profile-course-list'))).toContain(
        'Không tải được danh sách khóa học',
      );
    });

    it('closes the page when the person has moved away since it opened', async () => {
      await open();
      replies.set(e.courses, backendRefusal('learningNotFound'));
      figure('Quá hạn').querySelector('button')!.click();
      await settle();
      expect(text(el.querySelector('h1'))).toBe(
        'Không tìm thấy học viên trong phạm vi của bạn.',
      );
    });
  });

  describe('Lộ trình học', () => {
    const section = () => el.querySelector('app-profile-path-list');
    const path = (over: object = {}) => ({
      pathId: 1,
      name: 'Người mới: 30 ngày đầu',
      state: 'in_progress',
      stagesDone: 1,
      stagesTotal: 3,
      currentStageName: 'Nắm nghiệp vụ',
      currentStageDueAt: '2026-12-27T07:51:14Z',
      overdue: true,
      requiredDone: 2,
      requiredTotal: 5,
      ...over,
    });

    it('shows the current Chặng, its lateness and what is done', async () => {
      replies.set(
        e.overview,
        profile({
          paths: [
            path(),
            path({
              pathId: 2,
              currentStageName: null,
              currentStageDueAt: null,
              overdue: false,
            }),
          ],
        }),
      );
      await open();
      const rows = Array.from(section()!.querySelectorAll('tbody tr')).map(
        (row) => text(row),
      );
      expect(rows[0]).toMatch(/1\/3 Nắm nghiệp vụ 27\/12\/2026 2\/5 Quá hạn/);
      expect(rows[1]).toMatch(/1\/3 — — 2\/5 Đang học/);
    });

    it('is left out for someone who follows none', async () => {
      replies.set(e.overview, profile());
      await open();
      expect(section()).toBeNull();
    });
  });

  describe('Lịch sử thi', () => {
    const section = () => text(el.querySelector('app-profile-attempt-list'));

    it('gives a score to graded attempts and only a state to the others', async () => {
      const attempt = (attemptId: number, status: string, over = {}) => ({
        attemptId,
        quizTitle: 'Kiểm tra cuối khóa',
        courseTitle: 'Mở CIF khách hàng cá nhân',
        attemptNo: 1,
        status,
        startedAt: '2026-12-22T07:36:04Z',
        submittedAt: '2026-12-22T07:56:04Z',
        correctCount: null,
        totalQuestions: 20,
        scorePercent: null,
        passed: null,
        ...over,
      });
      replies.set(e.attempts, {
        status: 200,
        body: envelopeOk({
          items: [
            attempt(4, 'IN_PROGRESS', { submittedAt: null }),
            attempt(3, 'AUTO_SUBMITTED', {
              correctCount: 16,
              scorePercent: 80,
              passed: true,
            }),
            attempt(2, 'VOIDED'),
            attempt(1, 'SUBMITTED', {
              correctCount: 10,
              scorePercent: 50,
              passed: false,
            }),
          ],
          page: 0,
          size: 20,
          totalElements: 4,
          totalPages: 1,
        }),
      });
      await open();
      const rows = Array.from(
        el.querySelectorAll('app-profile-attempt-list tbody tr'),
      ).map((row) => text(row));
      expect(rows).toHaveLength(4);
      expect(rows[0]).toMatch(/— ?— ?Đang làm$/);
      expect(rows[1]).toMatch(/16\/20 ?80% ?Đạt$/);
      expect(rows[2]).toMatch(/— ?— ?Đã hủy$/);
      expect(rows[3]).toMatch(/10\/20 ?50% ?Chưa đạt$/);
    });

    it('says when there is none', async () => {
      replies.set(e.attempts, {
        status: 200,
        body: envelopeOk({
          items: [],
          page: 0,
          size: 20,
          totalElements: 0,
          totalPages: 0,
        }),
      });
      await open();
      expect(section()).toContain('Chưa có lần thi.');
    });

    it('keeps the other parts when only the attempts fail', async () => {
      replies.set(e.attempts, {
        status: 500,
        body: envelopeError('CORE-INTERNAL_ERROR', 'Lỗi', 'Chưa tải được.'),
      });
      await open();
      expect(section()).toContain('Không tải được lịch sử thi');
      expect(text(el.querySelector('h1'))).toBe('Học viên tiền gửi Demo');
      expect(
        el.querySelectorAll('app-profile-course-list tbody tr').length,
      ).toBeGreaterThan(0);
    });

    it('opens from a name in the exam results and goes back to their filters', async () => {
      const report = '/reports/results?courseId=1&status=SUBMITTED';
      await open(report);
      await click(link('Học viên Demo'));
      const router = TestBed.inject(Router);
      expect(router.url).toBe(PAGE);
      await click(link('Về báo cáo'));
      expect(router.url).toBe(report);
    });
  });

  it('offers a retry when the profile fails to load', async () => {
    replies.set(e.overview, {
      status: 500,
      body: envelopeError('CORE-INTERNAL_ERROR', 'Lỗi', 'Chưa tải được.'),
    });
    await open();
    expect(text()).toContain('Không tải được hồ sơ học tập');
    replies.delete(e.overview);
    el.querySelector('button')!.click();
    await settle();
    expect(text(el.querySelector('h1'))).toBe('Học viên tiền gửi Demo');
  });

  it('opens from a name in the progress report and goes back to its filters', async () => {
    const report = '/reports/progress?learningStatus=in_progress&view=learners';
    await open(report);
    await click(link('Học viên tiền gửi Demo'));
    const router = TestBed.inject(Router);
    expect(router.url).toBe(PAGE);
    expect(link('Về báo cáo').getAttribute('href')).toBe(report);
    await click(link('Về báo cáo'));
    expect(router.url).toBe(report);
  });
});
