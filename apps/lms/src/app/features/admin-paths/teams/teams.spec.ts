import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { pathAdminEndpoints, type AnyEndpoint } from '@lms/contracts';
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

describe('PathTeams', () => {
  let el: HTMLElement;
  let harness: RouterTestingHarness;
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
    el = harness.routeNativeElement as HTMLElement;
  }

  async function open(url: string) {
    signInToMockBackend('quantri');
    fakeSession().user.set(seedProfile('000002'));
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await settle();
  }

  /** Answers one endpoint with `reply`, the rest as the mock does. */
  function serve(
    endpoint: AnyEndpoint,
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
  const button = (label: string, root: ParentNode = el) =>
    Array.from(root.querySelectorAll('button')).find(
      (b) => (b.getAttribute('aria-label') ?? text(b)) === label,
    );

  const row = (team: string) =>
    Array.from(el.querySelectorAll('tbody tr')).find((tr) =>
      text(tr).includes(team),
    ) as HTMLElement;
  const team = (over: object = {}) => ({
    teamId: 7,
    teamName: 'Nhóm BA&QC Tiền gửi',
    orgId: 1,
    orgName: 'Ban Quản lý và phát triển Core Banking',
    path: null,
    ...over,
  });
  const teams = (...rows: object[]) =>
    serve(pathAdminEndpoints.teams, { status: 200, body: envelopeOk(rows) });

  it('shows every Nhóm with the state of its path in words', async () => {
    await open('/admin/paths');
    expect(text(el.querySelector('h1'))).toBe('Lộ trình của nhóm');
    expect(el.querySelectorAll('tbody tr')).toHaveLength(15);
    expect(text(row('Ban Giám đốc'))).toContain('Chưa có');
    expect(text(row('Nhóm BA&QC CIF'))).toContain('Đang dùng');
    expect(text(row('Nhóm BA&QC Tiền gửi'))).toContain('Nháp');
    expect(
      row('Nhóm BA&QC Tiền gửi').querySelector('a')?.getAttribute('href'),
    ).toBe('/admin/paths/102');
    expect(button('Tạo lộ trình', row('Nhóm BA&QC Tiền gửi'))).toBeUndefined();
  });

  it('counts learners and late learners, and links to them', async () => {
    await open('/admin/paths');
    const links = Array.from(
      row('Nhóm BA&QC CIF').querySelectorAll('a[href*=learners]'),
    );
    expect(links.map((a) => [text(a), a.getAttribute('href')])).toEqual([
      ['2', '/admin/paths/101/learners'],
      ['1', '/admin/paths/101/learners?overdue=true'],
    ]);
    expect(
      row('Nhóm BA&QC Tiền gửi').querySelector('a[href*=learners]'),
    ).toBeNull();
  });

  it('creates a draft named after the Nhóm and opens it', async () => {
    await open('/admin/paths');
    button('Tạo lộ trình', row('Ban Giám đốc'))?.click();
    await settle();
    const dialog = document.querySelector('[role=dialog]') as HTMLElement;
    expect(dialog.querySelector('input')?.value).toBe('Lộ trình Ban Giám đốc');
    dialog
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() =>
      expect(TestBed.inject(Router).url).toBe('/admin/paths/1000'),
    );
    await settle();
    expect(text(el.querySelector('h1'))).toBe('Lộ trình Ban Giám đốc');
  });

  it('says why a path could not be created', async () => {
    await open('/admin/paths');
    serve(pathAdminEndpoints.create, backendRefusal('learningDuplicate'));
    button('Tạo lộ trình', row('Ban Giám đốc'))?.click();
    await settle();
    const dialog = document.querySelector('[role=dialog]') as HTMLElement;
    dialog
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(text(dialog.querySelector('ui-alert'))).toContain(
      'Mã hoặc đối tượng này đã được sử dụng.',
    );
  });

  it('names the units, one table each, only when the Nhóm belong to several', async () => {
    const titles = () =>
      Array.from(el.querySelectorAll('ui-section-card h2')).map((h) => text(h));
    await open('/admin/paths');
    expect(titles()).toEqual(['Nhóm bạn quản lý']);

    teams(
      team(),
      team({ teamId: 8, teamName: 'Nhóm Thẻ', orgId: 2, orgName: 'Ban Thẻ' }),
    );
    await harness.navigateByUrl('/paths');
    await harness.navigateByUrl('/admin/paths');
    await settle();
    expect(titles()).toEqual([
      'Ban Quản lý và phát triển Core Banking',
      'Ban Thẻ',
    ]);
    expect(row('Nhóm Thẻ').closest('ui-section-card')?.textContent).toContain(
      'Ban Thẻ',
    );
    expect(text(row('Nhóm Thẻ').querySelector('td'))).toBe('Nhóm Thẻ');
  });

  it('opens the draft of the only Nhóm straight away', async () => {
    teams(
      team({
        path: {
          pathId: 102,
          name: 'BA Tiền gửi',
          status: 'draft',
          activeLearners: 0,
          overdueLearners: 0,
        },
      }),
    );
    await open('/admin/paths');
    await vi.waitFor(() =>
      expect(TestBed.inject(Router).url).toBe('/admin/paths/102'),
    );
  });

  it('stays on the list when the only Nhóm has no path', async () => {
    teams(team());
    await open('/admin/paths');
    expect(TestBed.inject(Router).url).toBe('/admin/paths');
    expect(button('Tạo lộ trình')).toBeDefined();
  });

  it('says when there is no Nhóm, and offers a retry when the list fails', async () => {
    serve(pathAdminEndpoints.teams, backendRefusal('internalError'));
    await open('/admin/paths');
    expect(text()).toContain('Không tải được danh sách nhóm');
    teams();
    button('Thử lại')?.click();
    await settle();
    expect(text()).toContain('Bạn chưa quản lý nhóm nào');
  });
});
