import { TestBed } from '@angular/core/testing';
import { courseEndpoints, type AnyEndpoint } from '@lms/contracts';
import {
  envelopeError,
  NAPAS_FLOW,
  NAPAS_ROLEPLAY,
  type FakeReply,
  type FakeRequest,
} from '@lms/mocks';
import { setUpAdminScreen } from '../../../core/dev/mock-api/admin-screen.testing';
import { MockBackend } from '../../../core/dev/mock-api/mock-api.interceptor';
import { FakeHasher } from './data-access/fake-hasher.testing';
import { Sha256Hasher } from './data-access/sha256-hasher';
import { savedDraft } from './saved-draft.testing';

const LESSON = 'Luồng giao dịch từ kênh đến sổ cái';

/** Writing a Kịch bản from the course editor: lesson form, save, reopen, publish. */
describe('CourseEditor with a Kịch bản', () => {
  const screen = setUpAdminScreen([
    { provide: Sha256Hasher, useValue: new FakeHasher() },
  ]);
  const step = (label: string) =>
    screen.click(
      Array.from(
        screen.el.querySelectorAll<HTMLElement>('.stepper__step'),
      ).find((s) => s.textContent?.includes(label)),
    );
  const openLesson = () =>
    screen.click(
      Array.from(screen.el.querySelectorAll<HTMLElement>('ui-sortable-item'))
        .find((row) => row.textContent?.includes(LESSON))
        ?.querySelector<HTMLButtonElement>(
          'button[aria-label="Sửa bài học"]',
        ) ?? undefined,
    );
  const editFlow = async () => {
    await openLesson();
    await screen.click(screen.button('Sửa luồng', screen.drawer()!));
  };
  const sentFlow = () =>
    savedDraft(screen)
      .chapters.flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks)
      .find((b) => b.blockType === 'flow')!;

  async function openDraft() {
    await screen.open('/admin/courses/1/edit');
    await screen.click(screen.button('Mở bản nháp để sửa'));
    await step('Nội dung khóa học');
    await editFlow();
  }

  it('saves what the author changed and shows it again', async () => {
    await openDraft();
    const context = () =>
      screen.field('Bối cảnh', screen.drawer()!) as HTMLTextAreaElement;
    expect(context().value).toBe(NAPAS_ROLEPLAY.context);
    await screen.type(context(), 'Khách chuyển 50 triệu.');
    await screen.click(screen.button('Lưu', screen.drawer()!));
    await screen.click(screen.button('Lưu nháp'));

    expect(sentFlow().flow).toEqual(NAPAS_FLOW);
    expect(sentFlow().roleplay).toEqual({
      ...NAPAS_ROLEPLAY,
      context: 'Khách chuyển 50 triệu.',
    });
    await editFlow();
    expect(context().value).toBe('Khách chuyển 50 triệu.');
  });

  it('shows how the learners of the course did, from the server', async () => {
    await openDraft();
    expect(screen.drawer()!.textContent).toContain('Kết quả của học viên');
    expect(screen.drawer()!.textContent).toContain(
      'Chưa có học viên nào trả lời.',
    );
  });

  it('requires the run from the switch, and forgets it with the Kịch bản', async () => {
    await openDraft();
    const required = () =>
      Array.from(screen.drawer()!.querySelectorAll('label'))
        .find((l) => l.textContent?.includes('Cần hoàn thành nhập vai'))
        ?.querySelector('input');
    expect(required()!.checked).toBe(false);
    await screen.click(required()!);
    expect(required()!.checked).toBe(true);
    await screen.click(screen.button('Lưu', screen.drawer()!));
    await screen.click(screen.button('Lưu nháp'));
    expect(sentFlow().completionMode).toBe('roleplay');

    await editFlow();
    expect(required()!.checked).toBe(true);
    await screen.click(screen.button('Bỏ kịch bản', screen.drawer()!));
    await screen.click(screen.button('Bỏ kịch bản', screen.alertDialog()!));
    await screen.click(screen.button('Lưu', screen.drawer()!));
    await screen.click(screen.button('Lưu nháp'));
    expect(sentFlow().completionMode).toBe('manual');
  });

  it('drops the Kịch bản, then turns Nhập vai on again', async () => {
    await openDraft();
    await screen.click(screen.button('Bỏ kịch bản', screen.drawer()!));
    await screen.click(screen.button('Bỏ kịch bản', screen.alertDialog()!));
    expect(screen.button('Bật Nhập vai', screen.drawer()!)).toBeTruthy();
    await screen.click(screen.button('Bật Nhập vai', screen.drawer()!));
    await screen.click(screen.button('Lưu', screen.drawer()!));
    // The outline names the block and what is missing.
    expect(screen.text()).toContain('chưa chọn Vai cho Nhập vai.');
    await screen.click(screen.button('Lưu nháp'));
    expect(sentFlow().roleplay).toMatchObject({ role: null, decisions: [] });
    expect(sentFlow().roleplay?.key).not.toBe(NAPAS_ROLEPLAY.key);
  });

  it('shows every problem the server names when it refuses to publish', async () => {
    await screen.open('/admin/courses/6/edit');
    await step('Đối tượng & xuất bản');
    const problems = [
      'Bài “A”, khối “B”: quyết định ở bước 5 chưa có đáp án đúng.',
      'Bài “A”, khối “B”: chưa có bối cảnh cho Nhập vai.',
    ];
    const original = (endpoint: AnyEndpoint, request: FakeRequest) =>
      MockBackend.prototype.handle.call(
        TestBed.inject(MockBackend),
        endpoint,
        request,
      ) as FakeReply;
    screen.calls.mockImplementation((endpoint, request) =>
      endpoint === courseEndpoints.publish
        ? {
            status: 200,
            body: envelopeError(
              'LEARNING-NOT_PUBLISHABLE',
              'Chưa thể xuất bản',
              'Khóa học chưa đủ nội dung bắt buộc để xuất bản.',
              problems.map((message, i) => ({
                field: `chapters[0].lessons[0].blocks[${i}].roleplay`,
                code: 'REQUIRED',
                message,
              })),
            ),
          }
        : original(endpoint, request),
    );
    await screen.click(screen.button('Xuất bản khóa học'));
    await screen.click(screen.button('Xuất bản', screen.alertDialog()!));
    for (const problem of problems) expect(screen.text()).toContain(problem);
  });
});
