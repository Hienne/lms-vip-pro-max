import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  learningPathEndpoints,
  type LearningPathSummary,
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

describe('Paths', () => {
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

  const summary = (
    over: Partial<LearningPathSummary> = {},
  ): LearningPathSummary => ({
    pathId: 1,
    name: 'Người mới: 30 ngày đầu',
    audience: 'Cán bộ mới vào Ban',
    state: 'in_progress',
    requiredDone: 1,
    requiredTotal: 4,
    currentStageName: 'Làm quen với Ban',
    own: false,
    ...over,
  });
  const list = (items: LearningPathSummary[]) =>
    serve(learningPathEndpoints.paths, {
      status: 200,
      body: envelopeOk(items),
    });

  it('opens the only path straight away', async () => {
    await open('/paths');
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/paths/1'));
    await settle();
    el = harness.routeNativeElement as HTMLElement;
    expect(text(el.querySelector('h1'))).toBe('Người mới: 30 ngày đầu');
  });

  it('lists several paths with the progress and the stage the server sent', async () => {
    list([
      summary(),
      summary({
        pathId: 2,
        name: 'BA Tiền gửi',
        audience: null,
        state: 'completed',
        requiredDone: 9,
        requiredTotal: 9,
        currentStageName: null,
      }),
    ]);
    await open('/paths');
    expect(TestBed.inject(Router).url).toBe('/paths');
    const rows = Array.from(el.querySelectorAll('ul a'));
    expect(rows.map((row) => row.getAttribute('href'))).toEqual([
      '/paths/1',
      '/paths/2',
    ]);
    expect(text(rows[0])).toContain('1/4 khóa bắt buộc');
    expect(text(rows[0])).toContain('Chặng hiện tại: Làm quen với Ban');
    expect(text(rows[1])).toContain('Đã hoàn thành');
  });

  const sections = () =>
    Array.from(el.querySelectorAll('ui-section-card')).map((card) => [
      text(card.querySelector('h2')),
      ...Array.from(card.querySelectorAll('ul a')).map((a) =>
        a.getAttribute('href'),
      ),
    ]);

  it('keeps the paths of the learner apart from the ones for reference', async () => {
    list([
      summary(),
      summary({ pathId: 2, name: 'BA Tiền gửi', own: true }),
      summary({ pathId: 3, name: 'BA Thẻ' }),
    ]);
    await open('/paths');
    expect(sections()).toEqual([
      ['Lộ trình của tôi', '/paths/2'],
      ['Tham khảo', '/paths/1', '/paths/3'],
    ]);
  });

  it('leaves out the section that would be empty', async () => {
    list([summary(), summary({ pathId: 3, name: 'BA Thẻ' })]);
    await open('/paths');
    expect(sections()).toEqual([['Tham khảo', '/paths/1', '/paths/3']]);
  });

  it('points to the catalogue when the unit has no path', async () => {
    list([]);
    await open('/paths');
    expect(text()).toContain('Đơn vị của bạn chưa có lộ trình học');
    expect(el.querySelector('ui-empty a')?.getAttribute('href')).toBe(
      '/catalog',
    );
  });

  it('offers a retry when the list cannot be read', async () => {
    serve(learningPathEndpoints.paths, backendRefusal('internalError'));
    await open('/paths');
    expect(text()).toContain('Không tải được lộ trình học');
    list([]);
    el.querySelector<HTMLButtonElement>('button')?.click();
    await settle();
    expect(text()).toContain('Đơn vị của bạn chưa có lộ trình học');
  });
});
