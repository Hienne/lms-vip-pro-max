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
    Array.from(el.querySelectorAll<HTMLElement>('.path-editor__item'));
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
  const sentTo = (target: AnyEndpoint) =>
    handle.mock.calls
      .filter(([endpoint]) => endpoint === target)
      .map(([, request]) => request.body);
  const sent = () => sentTo(pathAdminEndpoints.save);
  /** The open drawer or question, which live outside the page. */
  const overlay = () =>
    document.querySelector<HTMLElement>('.cdk-overlay-container')!;
  const press = async (label: string, root: ParentNode = el) => {
    button(label, root)?.click();
    await settle();
  };
  const courses = (stage: number) =>
    Array.from(
      stages()[stage].querySelectorAll<HTMLElement>('[role=listitem]'),
    );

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
          {
            stageId: null,
            name: 'Tự làm',
            description: null,
            dueDays: 14,
            courses: [],
          },
          {
            stageId: 203,
            name: 'Nghiệp vụ chính',
            description: null,
            dueDays: 30,
            courses: [{ courseId: 5, required: false }],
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

  it('does not send a stage without a name, and asks for no number of days', async () => {
    await open('/admin/paths/102');
    button('Thêm chặng')?.click();
    await settle();
    await save();
    expect(sent()).toEqual([]);
    expect(text(stages()[2])).toContain('Nhập tên chặng.');
    expect(text(stages()[2])).not.toContain('Nhập số ngày từ 1 đến 365.');
    expect(document.activeElement).toBe(field('Tên chặng', stages()[2]));

    const days = field('Số ngày', stages()[2]);
    expect(days.getAttribute('aria-required')).toBeNull();
    expect(text(stages()[2])).toContain('Để trống nếu chặng không có hạn.');
    type(days, '366');
    type(field('Tên chặng', stages()[2]), 'Tự làm');
    await settle();
    await save();
    expect(sent()).toEqual([]);
    expect(text(stages()[2])).toContain('Nhập số ngày từ 1 đến 365.');

    type(days, '');
    await settle();
    await save();
    expect(sent()[0]).toMatchObject({
      stages: [{ dueDays: 7 }, { dueDays: 30 }, { dueDays: null }],
    });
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
    expect(text()).not.toContain('Lộ trình đã được người khác sửa');
    expect(page().hasUnsavedChanges()).toBe(false);
  });

  it('applies a change of a path in use after asking with the numbers of the server', async () => {
    await open('/admin/paths/101');
    expect(text(el.querySelector('ui-page-header'))).toContain('Đang dùng');
    expect(button('Lưu nháp')).toBeUndefined();
    // Its course was paused after the path went out.
    expect(text(el.querySelector('ui-alert[tone=warning]'))).toContain(
      'An toàn thông tin',
    );
    expect(text(courses(0)[1])).toContain('Đang tạm dừng');
    expect(button('Lưu và áp dụng')?.disabled).toBe(true);

    type(field('Số ngày', stages()[0]), '30');
    courses(0)[1].querySelector('input')?.click();
    await settle();
    await save();
    expect(sentTo(pathAdminEndpoints.preview)).toMatchObject([
      { expectedVersion: 3, stages: [{ stageId: 201, dueDays: 30 }] },
    ]);
    expect(text(overlay())).toContain(
      '2 người đang theo lộ trình bị ảnh hưởng. Thêm 1 khóa bắt buộc.',
    );
    expect(sent()).toEqual([]);

    await press('Hủy', overlay());
    expect(sent()).toEqual([]);
    expect(page().hasUnsavedChanges()).toBe(true);

    await save();
    await press('Áp dụng', overlay());
    expect(sent()).toEqual(sentTo(pathAdminEndpoints.preview).slice(1));
    expect(page().hasUnsavedChanges()).toBe(false);
    expect(field('Số ngày', stages()[0]).value).toBe('30');
  });

  it('says that nobody is affected when only a name changes', async () => {
    await open('/admin/paths/101');
    type(field('Tên lộ trình'), 'Tên mới');
    await settle();
    await save();
    expect(text(overlay())).toContain(
      'Không ai đang theo lộ trình bị ảnh hưởng.',
    );
  });

  it('points at what blocks a change of a path in use, a new stage included', async () => {
    await open('/admin/paths/101');
    await press('Thêm chặng');
    type(field('Tên chặng', stages()[1]), 'Tự làm');
    await settle();
    await save();
    expect(text(el.querySelector('ui-alert'))).toContain(
      'Chưa áp dụng được thay đổi',
    );
    expect(text(stages()[1])).toContain('Chặng cần ít nhất một khóa bắt buộc.');
    expect(sent()).toEqual([]);

    await press('Xóa chặng 2');
    await press('Xóa chặng 1');
    await save();
    expect(text(el.querySelector('ui-alert'))).toContain(
      'Lộ trình cần ít nhất một chặng.',
    );
  });

  it('offers to reload when a path in use was changed by someone else', async () => {
    await open('/admin/paths/101');
    type(field('Tên lộ trình'), 'Tên của tôi');
    await settle();
    serve(pathAdminEndpoints.preview, backendRefusal('learningConflict'));
    await save();
    expect(text(el.querySelector('ui-alert'))).toContain(
      'Lộ trình đã được người khác sửa',
    );
    await press('Tải lại');
    expect(field('Tên lộ trình').value).toBe('BA CIF: 60 ngày đầu');
    expect(text()).not.toContain('Lộ trình đã được người khác sửa');
  });

  it('only shows a retired path', async () => {
    await open('/admin/paths/101');
    type(field('Tên lộ trình'), 'Tên mới');
    await settle();
    await press('Ngừng dùng');
    expect(text(overlay())).toContain('Những thay đổi chưa lưu sẽ mất.');
    await press('Ngừng dùng', overlay());
    expect(el.querySelector('fieldset')?.disabled).toBe(true);
    expect(button('Lưu và áp dụng')).toBeUndefined();
    expect(text()).toContain('Phát hành lại để sửa lộ trình này.');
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

  it('adds searched courses to a stage, and orders, frees and removes them', async () => {
    await open('/admin/paths/102');
    expect(courses(1).map((row) => text(row))).toEqual([
      expect.stringContaining('Phân hệ tiền gửi'),
    ]);

    await press('Thêm khóa vào chặng 2');
    const option = (title: string) =>
      Array.from(overlay().querySelectorAll<HTMLLabelElement>('label')).find(
        (label) => text(label).includes(title),
      );
    // Paused courses are not offered, and a course has one place in the path.
    expect(option('An toàn thông tin')).toBeUndefined();
    expect(option('Tổng quan')?.querySelector('input')?.disabled).toBe(true);
    expect(text(option('Tổng quan'))).toContain('Đã ở chặng 1');
    option('EOD/COB')?.click();
    option('Quy trình quản lý thay đổi')?.click();
    await settle();
    await press('Xong', overlay());
    expect(courses(1)).toHaveLength(3);

    await press('Chuyển lên', courses(1)[1]);
    courses(1)[2].querySelector('input')?.click();
    await settle();
    await press('Bỏ Phân hệ tiền gửi', stages()[1]);
    await save();
    expect(sent()[0]).toMatchObject({
      stages: [
        { stageId: 202 },
        {
          stageId: 203,
          courses: [
            { courseId: 3, required: true },
            { courseId: 2, required: false },
          ],
        },
      ],
    });
  });

  it('shows each publishing problem at its stage or course', async () => {
    await open('/admin/paths/102');
    await press('Phát hành');
    expect(text(overlay())).toContain('tự nhận lộ trình');
    expect(sentTo(pathAdminEndpoints.publish)).toEqual([]);
    await press('Phát hành', overlay());

    expect(sent()).toEqual([]);
    expect(sentTo(pathAdminEndpoints.publish)).toEqual([
      { expectedVersion: 1 },
    ]);
    expect(text(el.querySelector('ui-alert'))).toContain(
      'Chưa phát hành được lộ trình',
    );
    expect(text(el.querySelector('ui-alert'))).toContain('Có 2 chỗ cần sửa');
    expect(text(stages()[0])).not.toContain('ít nhất một khóa bắt buộc');
    expect(text(courses(0)[1])).toContain('Khóa đang tạm dừng.');
    expect(text(stages()[1])).toContain('Chặng cần ít nhất một khóa bắt buộc.');
  });

  it('moves to the first invalid field instead of publishing', async () => {
    await open('/admin/paths/102');
    type(field('Tên lộ trình'), '');
    await settle();
    await press('Phát hành');
    expect(document.activeElement).toBe(field('Tên lộ trình'));
    expect(text()).toContain('Nhập tên lộ trình.');
    expect(sentTo(pathAdminEndpoints.publish)).toEqual([]);
  });

  it('saves what was changed before it publishes, then retires and publishes again', async () => {
    await open('/admin/paths/102');
    await press('Bỏ An toàn thông tin', stages()[0]);
    courses(1)[0].querySelector('input')?.click();
    await settle();
    await press('Phát hành');
    await press('Phát hành', overlay());
    expect(sent()).toHaveLength(1);
    expect(sentTo(pathAdminEndpoints.publish)).toEqual([
      { expectedVersion: 2 },
    ]);
    expect(text(el.querySelector('ui-page-header'))).toContain('Đang dùng');
    expect(page().hasUnsavedChanges()).toBe(false);

    await press('Ngừng dùng');
    await press('Ngừng dùng', overlay());
    expect(sentTo(pathAdminEndpoints.archive)).toEqual([
      { expectedVersion: 3 },
    ]);
    expect(text(el.querySelector('ui-page-header'))).toContain('Ngừng dùng');
    expect(button('Phát hành lại')).toBeDefined();
  });
});
