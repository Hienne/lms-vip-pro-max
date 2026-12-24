import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
import type { PathEditor } from './editor';

describe('PathEditor', () => {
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

  const page = () => harness.routeDebugElement?.componentInstance as PathEditor;
  const stages = () =>
    Array.from(el.querySelectorAll<HTMLElement>('ui-sortable-item'));
  const field = (label: string, root: ParentNode = el) => {
    const found = Array.from(root.querySelectorAll('label')).find((l) =>
      text(l).startsWith(label),
    );
    return document.getElementById(
      found?.getAttribute('for') ?? '',
    ) as HTMLInputElement;
  };
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const names = () => stages().map((s) => field('Tên chặng', s).value);
  const save = async () => {
    el.querySelector('form')?.dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await settle();
  };
  const sent = () =>
    handle.mock.calls
      .filter(([endpoint]) => endpoint === pathAdminEndpoints.save)
      .map(([, request]) => request.body);

  it('shows the draft with its stages in order', async () => {
    await open('/admin/paths/102');
    expect(text(el.querySelector('h1'))).toBe('BA Tiền gửi');
    expect(text(el.querySelector('ui-page-header'))).toContain(
      'Nhóm BA&QC Tiền gửi',
    );
    expect(field('Tên lộ trình').value).toBe('BA Tiền gửi');
    expect(names()).toEqual(['Tuần đầu', 'Nghiệp vụ chính']);
    expect(field('Số ngày', stages()[1]).value).toBe('30');
    expect(page().hasUnsavedChanges()).toBe(false);
  });

  it('adds, moves and removes stages, and saves the tree with the ids it had', async () => {
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    await open('/admin/paths/102');
    button('Thêm chặng')?.click();
    await settle();
    const added = stages()[2];
    expect(document.activeElement).toBe(field('Tên chặng', added));
    type(field('Tên chặng', added), 'Tự làm');
    type(field('Số ngày', added), '14');
    await settle();
    button('Chuyển lên', added)?.click();
    await settle();
    expect(names()).toEqual(['Tuần đầu', 'Tự làm', 'Nghiệp vụ chính']);
    expect(announce).toHaveBeenCalledWith('Đã chuyển Tự làm lên vị trí 2');
    button('Xóa chặng 1')?.click();
    await settle();
    expect(page().hasUnsavedChanges()).toBe(true);
    expect(text()).toContain('Có thay đổi chưa lưu');

    await save();
    expect(sent()).toEqual([
      {
        expectedVersion: 1,
        name: 'BA Tiền gửi',
        description: 'Cho cán bộ BA và QC mới của nhóm.',
        stages: [
          { stageId: null, name: 'Tự làm', description: null, dueDays: 14 },
          {
            stageId: 203,
            name: 'Nghiệp vụ chính',
            description: null,
            dueDays: 30,
          },
        ],
      },
    ]);
    expect(page().hasUnsavedChanges()).toBe(false);

    // The next save carries the version and the stage id the server just gave.
    type(field('Tên lộ trình'), 'BA Tiền gửi 2');
    await settle();
    await save();
    expect(sent()[1]).toMatchObject({
      expectedVersion: 2,
      stages: [{ stageId: 1000 }, { stageId: 203 }],
    });
  });

  it('does not send a stage without a name or a number of days', async () => {
    await open('/admin/paths/102');
    button('Thêm chặng')?.click();
    await settle();
    await save();
    expect(sent()).toEqual([]);
    expect(text(stages()[2])).toContain('Nhập tên chặng.');
    expect(text(stages()[2])).toContain('Nhập số ngày từ 1 đến 365.');
    expect(document.activeElement).toBe(field('Tên chặng', stages()[2]));
  });

  it('keeps what was typed after a conflict and reloads on request', async () => {
    await open('/admin/paths/102');
    type(field('Tên lộ trình'), 'Tên của tôi');
    await settle();
    serve(pathAdminEndpoints.save, backendRefusal('learningConflict'));
    await save();
    expect(text(el.querySelector('ui-alert'))).toContain(
      'Lộ trình đã được người khác sửa',
    );
    expect(field('Tên lộ trình').value).toBe('Tên của tôi');

    button('Tải lại')?.click();
    await settle();
    expect(field('Tên lộ trình').value).toBe('BA Tiền gửi');
    expect(el.querySelector('ui-alert')).toBeNull();
    expect(page().hasUnsavedChanges()).toBe(false);
  });

  it('only shows a path that is in use', async () => {
    await open('/admin/paths/101');
    expect(text()).toContain('Đang dùng');
    expect(button('Lưu nháp')).toBeUndefined();
    expect(el.querySelector('fieldset')?.disabled).toBe(true);
  });

  it('points back to the list when the path does not exist', async () => {
    await open('/admin/paths/999');
    expect(text(el.querySelector('h1'))).toBe('Không tìm thấy lộ trình');
    expect(el.querySelector('ui-empty a')?.getAttribute('href')).toBe(
      '/admin/paths',
    );
  });

  it('offers no retry when the path belongs to another Nhóm', async () => {
    serve(pathAdminEndpoints.path, backendRefusal('accessDenied'));
    await open('/admin/paths/102');
    expect(text()).toContain('Không mở được lộ trình');
    expect(button('Thử lại')).toBeUndefined();
  });
});
