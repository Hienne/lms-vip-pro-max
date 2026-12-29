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

  it('refuses someone without a report grant without offering a retry', async () => {
    replies.set(e.overview, backendRefusal('accessDenied'));
    await open();
    expect(text(el.querySelector('h1'))).toBe(
      'Bạn không có quyền xem hồ sơ học tập',
    );
    expect(el.querySelector('button')).toBeNull();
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
