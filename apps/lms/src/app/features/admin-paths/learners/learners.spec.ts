import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { pathAdminEndpoints, type AnyEndpoint } from '@lms/contracts';
import { backendRefusal } from '@lms/mocks';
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

describe('PathLearners', () => {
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

  const rows = () => Array.from(el.querySelectorAll<HTMLElement>('tbody tr'));
  const row = (name: string) =>
    rows().find((tr) => text(tr).includes(name)) as HTMLElement;
  const names = () => rows().map((tr) => text(tr.querySelector('td')));
  const dialog = () => document.querySelector('[role=dialog]') as HTMLElement;
  const submit = async () => {
    dialog()
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  };
  const press = async (label: string, root: ParentNode = el) => {
    button(label, root)?.click();
    await settle();
  };
  const sentTo = (target: AnyEndpoint) =>
    handle.mock.calls
      .filter(([endpoint]) => endpoint === target)
      .map(([, request]) => request);

  it('shows the stage, progress, due date and state of each person', async () => {
    await open('/admin/paths/101/learners');
    expect(text(el.querySelector('h1'))).toBe('Người học');
    expect(text(el.querySelector('ui-page-header'))).toContain(
      'BA CIF: 60 ngày đầu · Nhóm BA&QC CIF',
    );
    expect(rows()).toHaveLength(12);
    const late = text(row('Nguyễn Thị Ánh'));
    expect(late).toContain('Nền tảng CIF');
    expect(late).toContain('3/9 khóa bắt buộc');
    expect(late).toContain('20/12/2026');
    expect(late).toContain('Quá hạn');
    const cell = (name: string, label: string) =>
      text(row(name).querySelector(`td[data-label="${label}"]`));
    expect(cell('Trần Văn Bình', 'Chặng đang học')).toBe('Nền tảng CIF');
    expect(cell('Trần Văn Bình', 'Trạng thái')).toBe('Sắp mở chặng tiếp');
    expect(text(row('Lê Minh Châu'))).toContain('Đã xong');
    expect(text(row('Đỗ Hoàng Long'))).toContain('Có mặt từ trước');
    expect(row('Đỗ Hoàng Long').querySelector('button')).toBeNull();
  });

  it('filters late people and states with paging, and keeps the choices in the URL', async () => {
    await open('/admin/paths/101/learners?size=10&page=2');
    expect(names()).toEqual(['Phan Thanh Sơn', 'Tạ Bảo Trâm']);

    const state = el.querySelector('select[aria-label="Trạng thái"]');
    (state as HTMLSelectElement).value = 'active';
    state?.dispatchEvent(new Event('change'));
    await settle();
    expect(names()).toEqual(['Nguyễn Thị Ánh', 'Trần Văn Bình']);
    el.querySelector<HTMLInputElement>('input[type=checkbox]')?.click();
    await settle();
    expect(names()).toEqual(['Nguyễn Thị Ánh']);
    expect(TestBed.inject(Router).url).toBe(
      '/admin/paths/101/learners?state=active&overdue=true&size=10',
    );
    expect(sentTo(pathAdminEndpoints.learners).at(-1)?.query).toEqual({
      page: '0',
      size: '10',
      state: 'active',
      overdue: 'true',
    });

    await press('Xóa bộ lọc');
    expect(rows()).toHaveLength(10);
  });

  it('gives the path to chosen people, across pages, and asks for at least one', async () => {
    await open('/admin/paths/101/learners');
    await press('Giao thêm');
    const option = (name: string) =>
      Array.from(dialog().querySelectorAll('label')).find((label) =>
        text(label).includes(name),
      );
    expect(option('Trần Văn Bình')).toBeUndefined();
    expect(text(option('Phạm Quốc Đạt'))).toContain('Lý do: Giao nhầm người');
    await submit();
    expect(text(dialog())).toContain('Chọn ít nhất một người.');
    expect(sentTo(pathAdminEndpoints.give)).toEqual([]);

    option('Phạm Quốc Đạt')?.click();
    option('Đỗ Hoàng Long')?.click();
    await settle();
    expect(text(dialog())).toContain('Đã chọn 2 người');
    await submit();
    expect(sentTo(pathAdminEndpoints.give).map((r) => r.body)).toEqual([
      { userIds: ['100004', '100006'] },
    ]);
    expect(dialog()).toBeNull();
    expect(text(row('Đỗ Hoàng Long'))).toContain('Đang theo');
  });

  it('takes the path back with a reason', async () => {
    await open('/admin/paths/101/learners');
    await press('Thu hồi lộ trình của Trần Văn Bình');
    expect(text(dialog())).toContain('Thu hồi lộ trình của Trần Văn Bình');
    await submit();
    expect(text(dialog())).toContain('Nhập lý do thu hồi.');

    const reason = dialog().querySelector('textarea') as HTMLTextAreaElement;
    reason.value = ' Giao nhầm ';
    reason.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    await submit();
    const [request] = sentTo(pathAdminEndpoints.withdraw);
    expect(request.params).toEqual({ pathId: '101', userId: '100002' });
    expect(request.body).toEqual({ reason: 'Giao nhầm' });
    expect(text(row('Trần Văn Bình'))).toContain('Đã thu hồi');
  });

  it('keeps the reason when the server refuses to take the path back', async () => {
    await open('/admin/paths/101/learners');
    await press('Thu hồi lộ trình của Trần Văn Bình');
    serve(pathAdminEndpoints.withdraw, backendRefusal('stateConflict'));
    const reason = dialog().querySelector('textarea') as HTMLTextAreaElement;
    reason.value = 'Nhầm';
    reason.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    await submit();
    expect(dialog().querySelector('ui-alert')).not.toBeNull();
    expect(reason.value).toBe('Nhầm');
  });

  it('gives a draft to nobody, and refuses the manager of another Nhóm', async () => {
    await open('/admin/paths/102/learners');
    expect(text()).toContain('Lộ trình chưa phát hành');
    expect(button('Giao thêm')).toBeUndefined();

    serve(pathAdminEndpoints.path, backendRefusal('accessDenied'));
    await harness.navigateByUrl('/admin/paths');
    await harness.navigateByUrl('/admin/paths/101/learners');
    await settle();
    expect(text()).toContain('Không mở được lộ trình');
    expect(button('Thử lại')).toBeUndefined();
  });
});
