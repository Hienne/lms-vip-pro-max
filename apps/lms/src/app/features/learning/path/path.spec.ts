import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { learningPathEndpoints, type LearningPath } from '@lms/contracts';
import { backendRefusal, envelopeOk, learningPathFixtures } from '@lms/mocks';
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

describe('Path', () => {
  let el: HTMLElement;
  let handle: MockInstance<MockBackend['handle']>;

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
    handle = vi.spyOn(TestBed.inject(MockBackend), 'handle');
  });

  async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    TestBed.tick();
  }

  let harness: RouterTestingHarness;
  async function open(url: string, username = 'hocvien', userId = '000004') {
    signInToMockBackend(username);
    fakeSession().user.set(seedProfile(userId));
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await settle();
    el = harness.routeNativeElement as HTMLElement;
  }

  /** Answers one endpoint with `reply`, the rest as the mock does. */
  function serve(
    endpoint: (typeof learningPathEndpoints)[keyof typeof learningPathEndpoints],
    reply: ReturnType<MockBackend['handle']>,
  ) {
    const backend = TestBed.inject(MockBackend);
    handle.mockImplementation((e, request) =>
      e === endpoint
        ? reply
        : MockBackend.prototype.handle.call(backend, e, request),
    );
  }

  const text = (node: Element | null = el) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  const path = learningPathFixtures['000004'][0];
  const show = (over: Partial<LearningPath>) =>
    serve(learningPathEndpoints.path, {
      status: 200,
      body: envelopeOk({ ...path, ...over }),
    });
  const stages = () => Array.from(el.querySelectorAll('.path__stage'));
  const course = (title: string) =>
    Array.from(el.querySelectorAll('.path__course')).find((row) =>
      text(row).includes(title),
    ) as HTMLElement;

  it('names the path and links the course the server says is next', async () => {
    await open('/paths/1');
    expect(el.querySelectorAll('h1')).toHaveLength(1);
    expect(text()).toContain('1/5 khóa bắt buộc');
    const next = el.querySelector('ui-page-header a');
    expect(next?.getAttribute('href')).toBe('/course/4');
    expect(next?.getAttribute('aria-label')).toBe(
      'Học tiếp: Văn hóa & quy chế làm việc tại Ban',
    );
  });

  it('is an ordered list with every state in words, the open stage expanded', async () => {
    await open('/paths/1');
    expect(el.querySelector('ol')?.children).toHaveLength(4);
    const summaries = stages().map((s) => text(s.querySelector('summary')));
    expect(summaries[0]).toMatch(/Chặng 1 · Làm quen với Ban.*Đang học/);
    expect(summaries[1]).toContain('Hoàn thành');
    expect(summaries[2]).toContain('Chưa mở');
    expect(
      stages().map((s) => s.querySelector('details')?.hasAttribute('open')),
    ).toEqual([true, false, false, false]);
  });

  it('says what opens the next stage, and which stage comes before a later one', async () => {
    await open('/paths/1');
    expect(text(stages()[2])).toContain('Còn 2 khóa bắt buộc ở chặng đang học');
    expect(text(stages()[3])).toContain('Mở sau khi xong chặng 3');
  });

  it('calls the days a plan, never a deadline, and leaves them out when unset', async () => {
    await open('/paths/1');
    expect(text(stages()[0])).toContain('Dự kiến 7 ngày');
    expect(text(stages()[3])).not.toContain('Dự kiến');
    expect(text()).not.toContain('Hạn');
  });

  /** The first stage opened for the learner, with the deadline the server set. */
  const showOpened = (over: Partial<LearningPath['stages'][number]> = {}) =>
    show({
      own: true,
      stages: [
        {
          ...path.stages[0],
          openedAt: '2027-02-17T17:30:00Z',
          dueAt: '2027-02-25T16:59:59Z',
          ...over,
        },
        path.stages[2],
      ],
    });

  it('shows the deadline of the open stage instead of the plan, as a Vietnam day', async () => {
    showOpened();
    await open('/paths/1');
    expect(text(stages()[0])).toContain('Hạn 25/02/2027');
    expect(text(stages()[0])).not.toContain('Dự kiến');
    expect(text()).not.toContain('Quá hạn');
    expect(text(stages()[1])).toContain('Dự kiến 13 ngày');
  });

  it('says in words that the open stage is late, and still links its courses', async () => {
    showOpened({ overdue: true });
    await open('/paths/1');
    const late = stages()[0].querySelector('.path__late');
    expect(text(late)).toBe('Quá hạn');
    expect(late?.querySelector('ui-icon')).not.toBeNull();
    expect(text(stages()[0])).toContain('Hạn 25/02/2027');
    expect(course('Văn hóa').querySelector('a')).not.toBeNull();
  });

  it('says the next stage opens in a few minutes once the open one is done', async () => {
    show({
      own: true,
      stages: [
        { ...path.stages[0], requiredDone: 2 },
        { ...path.stages[2], remainingToUnlock: null, openingSoon: true },
        path.stages[3],
      ],
    });
    await open('/paths/1');
    expect(text(stages()[1])).toContain('Chưa mở');
    expect(text(stages()[1])).toContain('Chặng tiếp theo sẽ mở trong ít phút');
    expect(text(stages()[1])).not.toContain('Mở sau khi xong');
    expect(text(stages()[2])).toContain('Mở sau khi xong chặng 2');
  });

  it('names the paused course that holds the open stage of an own path', async () => {
    show({ own: true });
    await open('/paths/1');
    expect(text(stages()[0].querySelector('summary'))).toContain(
      'Chờ khóa “An toàn thông tin cho cán bộ CNTT” mở lại',
    );
  });

  it('does not say a path to look at is waiting for a course', async () => {
    await open('/paths/1');
    expect(text(stages()[0].querySelector('summary'))).not.toContain('mở lại');
  });

  it('sends nobody to ask for an assignment that an own path gives by itself', async () => {
    show({
      ...learningPathFixtures['000007'][0],
      own: true,
    });
    await open('/paths/1');
    expect(text(course('Quy trình quản lý thay đổi'))).toContain(
      'Chờ được giao',
    );
    expect(text()).not.toContain('Hãy liên hệ');
  });

  it('links a course the learner can act on, also in a locked stage', async () => {
    await open('/paths/1');
    const optional = course('Thanh toán liên ngân hàng');
    expect(optional.querySelector('a')?.getAttribute('href')).toBe('/course/7');
    expect(text(optional)).toContain('Tự chọn');
    expect(text(course('Văn hóa'))).toContain('Đang học · 50%');
  });

  it('gives the reason and no link for a course that cannot be opened', async () => {
    await open('/paths/1');
    for (const [title, reason] of [
      ['Vận hành cuối ngày', 'Chờ được giao'],
      ['An toàn thông tin', 'Tạm chưa học được'],
    ]) {
      expect(course(title).querySelector('a')).toBeNull();
      expect(text(course(title))).toContain(reason);
    }
  });

  it('keeps a completed course completed when it can no longer be opened', async () => {
    const stage = path.stages[1];
    show({
      stages: [
        {
          ...stage,
          courses: [
            { ...stage.courses[0], action: null, blockedReason: 'unavailable' },
          ],
        },
      ],
    });
    await open('/paths/1');
    expect(text(course('Tiền gửi'))).toContain('Hoàn thành');
    expect(text()).not.toContain('Tạm chưa học được');
  });

  it('tells a learner with nothing to start whom to ask', async () => {
    await open('/paths/1', 'hocvien.tichhop', '000007');
    expect(el.querySelector('ui-page-header a')).toBeNull();
    expect(text()).toContain('Các khóa tiếp theo cần được giao');
  });

  it('says when the whole path is done', async () => {
    show({ state: 'completed', nextCourseId: null, stages: [path.stages[1]] });
    await open('/paths/1');
    expect(text()).toContain('Bạn đã hoàn thành lộ trình này.');
    expect(text()).not.toContain('cần được giao');
  });

  it.each(['/paths/999', '/paths/abc'])('is not found at %s', async (url) => {
    await open(url);
    expect(text(el.querySelector('h1'))).toBe('Không tìm thấy lộ trình học');
    expect(el.querySelector('a')?.getAttribute('href')).toBe('/paths');
  });

  it('offers a retry when the path cannot be read', async () => {
    serve(learningPathEndpoints.path, backendRefusal('internalError'));
    await open('/paths/1');
    expect(text()).toContain('Không tải được lộ trình học');
    expect(el.querySelectorAll('button')).toHaveLength(1);
  });
});
