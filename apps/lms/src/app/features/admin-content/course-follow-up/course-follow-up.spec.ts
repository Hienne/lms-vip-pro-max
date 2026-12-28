import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  courseFollowUpEndpoints,
  feedbackEndpoints,
  type AnyEndpoint,
} from '@lms/contracts';
import { backendRefusal, envelopeOk } from '@lms/mocks';
import type { MockInstance } from 'vitest';
import { createAppRoutes } from '../../../app.routes';
import {
  parseAppConfig,
  provideAppConfig,
} from '../../../core/config/app-config';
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

const PAGE = '/admin/courses/1/follow-up';
const e = courseFollowUpEndpoints;

describe('CourseFollowUp', () => {
  let el: HTMLElement;
  let harness: RouterTestingHarness;
  let handle: MockInstance<MockBackend['handle']>;
  /** Answers given instead of the mock's, by endpoint. */
  let replies: Map<AnyEndpoint, ReturnType<MockBackend['handle']>>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockBackendHttp(),
        provideAppConfig(
          parseAppConfig(testAppConfig({ mockApi: true, mockBackend: true })),
        ),
        provideRouter(createAppRoutes({ devTools: true })),
        { provide: SessionStore, useClass: FakeSessionStore },
      ],
    });
    const backend = TestBed.inject(MockBackend);
    replies = new Map<AnyEndpoint, ReturnType<MockBackend['handle']>>([
      [
        feedbackEndpoints.instructorFeedback,
        {
          status: 200,
          body: envelopeOk({
            items: [],
            page: 0,
            size: 10,
            totalElements: 0,
            totalPages: 0,
          }),
        },
      ],
    ]);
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
    signInToMockBackend('quantri');
    fakeSession().user.set(seedProfile('000002'));
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await settle();
  }

  /** Waits for the reload a filter starts, however many turns it takes. */
  const until = (check: () => void) =>
    vi.waitFor(async () => {
      await settle();
      check();
    });

  const text = (node: Element | null = el) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (label: string, root: ParentNode = el) =>
    Array.from(root.querySelectorAll('button')).find(
      (b) => (b.getAttribute('aria-label') ?? text(b)) === label,
    ) as HTMLButtonElement;
  const press = async (label: string, root: ParentNode = el) => {
    button(label, root).click();
    await settle();
  };
  const table = (caption: string) =>
    Array.from(el.querySelectorAll('table')).find(
      (t) => text(t.querySelector('caption')) === caption,
    ) as HTMLElement;
  const rows = () =>
    Array.from(
      table('Học viên của khóa học')?.querySelectorAll<HTMLElement>(
        'tbody tr',
      ) ?? [],
    );
  const row = (name: string) =>
    rows().find((tr) => text(tr).includes(name)) as HTMLElement;
  const figure = (label: string) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('ui-stat button')).find(
      (b) => text(b.querySelector('.stat__label')) === label,
    ) as HTMLButtonElement;
  const choose = async (name: string) => {
    row(name).querySelector<HTMLInputElement>('input')!.click();
    await settle();
  };
  const calls = (endpoint: AnyEndpoint) =>
    handle.mock.calls.filter(([called]) => called === endpoint);
  const lastRequest = (endpoint: AnyEndpoint) => calls(endpoint).at(-1)![1];
  const dialog = () => document.querySelector('[role=dialog]') as HTMLElement;

  it('starts with the people who need attention, and the figures of everyone', async () => {
    await open();
    expect(text(el.querySelector('h1'))).toBe('Mở CIF khách hàng cá nhân');
    expect(text(el.querySelector('ui-page-header'))).toContain(
      '0 câu hỏi chờ trả lời.',
    );
    expect(rows()).toHaveLength(4);
    expect(text(row('Nguyễn Thị Ánh'))).toContain('Quá hạn');
    expect(text(row('Phạm Quốc Đạt'))).toContain('Phiên bản cũ');
    expect(text(figure('Học viên'))).toContain('6');
    expect(text(figure('Chậm'))).toContain('Không học từ 7 ngày');
  });

  it('filters by a figure and by search, and keeps the search out of the URL', async () => {
    await open();
    figure('Quá hạn').click();
    await until(() => expect(rows()).toHaveLength(1));
    expect(figure('Quá hạn').getAttribute('aria-pressed')).toBe('true');
    expect(TestBed.inject(Router).url).toBe(`${PAGE}?state=overdue`);

    figure('Học viên').click();
    await settle();
    const search = el.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'Hà';
    search.dispatchEvent(new Event('input'));
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await until(() => expect(rows()).toHaveLength(1));
    expect(lastRequest(e.learners).query).toMatchObject({ q: 'Hà' });
    expect(TestBed.inject(Router).url).toBe(`${PAGE}?state=all`);
  });

  it('opens on the filters of the URL and ignores a broken one', async () => {
    await open(`${PAGE}?state=completed&team=x&page=-1`);
    expect(rows()).toHaveLength(1);
    expect(text(rows()[0])).toContain('Đỗ Hoàng Long');
    expect(lastRequest(e.learners).query).not.toHaveProperty('teamId');
  });

  it('reminds one person, then says the person was already reminded', async () => {
    await open();
    await press('Nhắc học Nguyễn Thị Ánh');
    expect(lastRequest(e.remind).body).toEqual({ userIds: ['200001'] });
    expect(text()).toContain('Đã nhắc 1 người.');
    expect(text(row('Nguyễn Thị Ánh'))).toContain('Đã nhắc hôm nay');
  });

  it('reminds chosen people and says who was not reminded and why', async () => {
    await open();
    await choose('Nguyễn Thị Ánh');
    await choose('Trần Văn Bình');
    expect(text()).toContain('Đã chọn 2 người');
    await press('Nhắc học', el.querySelector('[role=group]')!);
    expect(text()).toContain('Đã nhắc 1 người. 1 người chưa được nhắc.');
    expect(text()).toContain('Trần Văn Bình: Đã được nhắc hôm nay.');
    expect(text()).not.toContain('Đã chọn 2 người');
  });

  it('drops the choice when a filter changes, and cannot choose who allows nothing', async () => {
    await open();
    expect(row('Phạm Quốc Đạt').querySelector('input')?.disabled).toBe(true);
    await choose('Nguyễn Thị Ánh');
    figure('Chậm').click();
    await settle();
    expect(text()).not.toContain('Đã chọn');
  });

  it('extends one person with the due date on screen and a reason', async () => {
    await open();
    await press('Thao tác khác với Nguyễn Thị Ánh');
    document.querySelector<HTMLElement>('[role=menuitem]')!.click();
    await settle();
    expect(text(dialog())).toContain('Nguyễn Thị Ánh');
    const submit = async () => {
      dialog()
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { cancelable: true }));
      await settle();
    };
    await submit();
    expect(calls(e.extend)).toHaveLength(0);
    expect(text(dialog())).toContain('Nhập lý do gia hạn.');

    const date = dialog().querySelector<HTMLInputElement>(
      'ui-date-input input',
    )!;
    date.value = '01/02/2099';
    date.dispatchEvent(new Event('input'));
    date.dispatchEvent(new Event('change'));
    const reason = dialog().querySelector('textarea')!;
    reason.value = ' Nghỉ ốm ';
    reason.dispatchEvent(new Event('input'));
    await settle();
    await submit();
    expect(lastRequest(e.extend).body).toMatchObject({
      learners: [{ userId: '200001', shownDueAt: '2026-10-20T10:00:00Z' }],
      reason: 'Nghỉ ốm',
    });
    expect(dialog()).toBeNull();
    expect(text()).toContain('Đã gia hạn cho 1 người.');
  });

  it('says in words why a due date cannot move', async () => {
    await open();
    await press('Thao tác khác với Lê Minh Châu');
    expect(text(document.querySelector('[role=menu]'))).toContain(
      'Hạn này thuộc lộ trình của Nhóm.',
    );
    expect(
      document.querySelector('[role=menuitem]')?.getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('lists the people of a lesson with the version, and moves focus to them', async () => {
    await open(`${PAGE}?state=completed`);
    expect(text(table('Bài học hay dừng'))).toContain('2 đang dở');
    await press('Xem học viên đang dừng ở Hồ sơ mở CIF');
    expect(lastRequest(e.learners).query).toMatchObject({
      revisionId: '12',
      stoppedLessonId: '101',
    });
    await until(() => expect(rows()).toHaveLength(2));
    expect(text()).toContain('Đang dừng ở: Hồ sơ mở CIF');
    expect(document.activeElement?.classList).toContain('follow-up__people');
  });

  it('changes the version of the lesson table and shows every lesson on request', async () => {
    await open();
    const lessons = () => table('Bài học hay dừng');
    expect(lessons().querySelectorAll('tbody tr')).toHaveLength(1);
    el.querySelector<HTMLInputElement>('.lesson-stops__all input')!.click();
    await settle();
    expect(lessons().querySelectorAll('tbody tr')).toHaveLength(3);
    const version = el.querySelector<HTMLSelectElement>(
      '.lesson-stops__revision',
    )!;
    version.value = '11';
    version.dispatchEvent(new Event('change'));
    await settle();
    expect(lastRequest(e.lessons).query).toEqual({ revisionId: '11' });
    expect(text()).toContain('Không xác định được vị trí của 1 người.');
  });

  it('links a question to the bank only while it is there and the caller has the bank', async () => {
    await open();
    const links = () =>
      Array.from(
        table('Câu hỏi sai nhiều').querySelectorAll<HTMLAnchorElement>('a'),
      );
    expect(links().map((a) => a.getAttribute('href'))).toEqual([
      '/admin/questions?programId=1&q=CIF-Q01',
    ]);
    expect(text(table('Câu hỏi sai nhiều'))).toContain('Đã xóa khỏi ngân hàng');
    const profile = seedProfile('000002');
    fakeSession().user.set({
      ...profile,
      menus: profile.menus.filter((menu) => menu !== 'QUESTION_BANK'),
    });
    await settle();
    expect(links()).toHaveLength(0);
  });

  it('asks the inbox for this course only', async () => {
    await open();
    expect(text()).toContain('Không có câu hỏi nào đang chờ.');
    expect(
      lastRequest(feedbackEndpoints.instructorFeedback).query,
    ).toMatchObject({ courseId: '1', status: 'new' });
  });

  it('keeps the other parts when one fails, with its own retry', async () => {
    replies.set(e.lessons, backendRefusal('internalError'));
    await open();
    expect(rows()).toHaveLength(4);
    expect(text()).toContain('Không tải được bài học hay dừng');
    replies.delete(e.lessons);
    await press('Thử lại');
    expect(text()).not.toContain('Không tải được bài học hay dừng');
  });

  it('offers no action in a closed course', async () => {
    const overview = TestBed.inject(MockBackend);
    await open();
    const answer = MockBackend.prototype.handle.call(
      overview,
      e.overview,
      lastRequest(e.overview),
    ) as { status: number; body: { data: object } };
    replies.set(e.overview, {
      status: 200,
      body: envelopeOk({ ...answer.body.data, open: false }),
    });
    await harness.navigateByUrl('/admin/courses');
    await harness.navigateByUrl(PAGE);
    await settle();
    expect(text()).toContain('Khóa học đang không mở cho học viên.');
    expect(button('Nhắc học Nguyễn Thị Ánh')).toBeUndefined();
    expect(rows()[0].querySelector('input')).toBeNull();
  });

  it('says so when the course has no learners, and when the caller does not manage it', async () => {
    await open('/admin/courses/2/follow-up');
    expect(text()).toContain('Chưa có học viên nào');
    expect(el.querySelector('table')).toBeNull();

    replies.set(e.overview, backendRefusal('accessDenied'));
    await harness.navigateByUrl('/admin/courses/3/follow-up');
    await settle();
    expect(text()).toContain('Bạn không quản lý khóa học này');
    expect(el.querySelector('a[href="/admin/courses"]')).not.toBeNull();
  });
});
