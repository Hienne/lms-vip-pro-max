import { TestBed } from '@angular/core/testing';
import { editingEndpoints } from '@lms/contracts';
import { NOW } from '@lms/ui';
import { setUpAdminScreen } from '../../../core/dev/mock-api/admin-screen.testing';
import { MockBackend } from '../../../core/dev/mock-api/mock-api.interceptor';
import { MOCK_SOCKETS } from '../../../core/dev/mock-api/mock-socket.testing';
import { storedCourse } from './saved-draft.testing';
import {
  IDLE_MS,
  RENEW_MS,
} from './components/flow-part/data-access/flow-mark.store';

const LESSON = 'Luồng giao dịch từ kênh đến sổ cái';

describe('CourseEditor with one editor for a Mô phỏng luồng', () => {
  const screen = setUpAdminScreen([
    MOCK_SOCKETS,
    // Reads the clock at each call, so a spec's fake timers move it.
    { provide: NOW, useValue: () => Date.now() },
  ]);
  const editing = () => TestBed.inject(MockBackend).editing;
  const drawer = () => screen.drawer()!;
  const lesson = () =>
    storedCourse(screen, 1)
      .chapters.flatMap((c) => c.lessons)
      .find((l) => l.lesson.title === LESSON)!;
  const flowId = () =>
    lesson().blocks.find((b) => b.block.blockType === 'flow')!.block.id;
  const context = () =>
    screen.field('Bối cảnh', drawer()) as HTMLTextAreaElement | undefined;
  const lan = () => editing().join(storedCourse(screen, 1).revision.id, 'Lan');
  const openLesson = () =>
    screen.click(
      Array.from(screen.el.querySelectorAll<HTMLElement>('ui-sortable-item'))
        .find((row) => row.textContent?.includes(LESSON))
        ?.querySelector<HTMLButtonElement>(
          'button[aria-label="Sửa bài học"]',
        ) ?? undefined,
    );
  const press = (label: string) => screen.click(screen.button(label, drawer()));

  beforeEach(async () => {
    sessionStorage.clear();
    await screen.open('/admin/courses/1/edit');
    await screen.click(screen.button('Mở bản nháp để sửa'));
    await screen.click(
      Array.from(
        screen.el.querySelectorAll<HTMLElement>('.stepper__step'),
      ).find((s) => s.textContent?.includes('Nội dung khóa học')),
    );
  });

  afterEach(() => vi.useRealTimers());

  async function editWithFakeTimer() {
    await openLesson();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await press('Sửa luồng');
  }

  it('shows who edits it and leaves the rest of the lesson editable', async () => {
    lan().edit(flowId(), lesson().lesson.id);
    await openLesson();

    expect(screen.text(drawer())).toContain('Lan đang sửa');
    expect(context()).toBeUndefined();
    expect(screen.button('Sửa luồng', drawer())).toBeUndefined();
    const title = screen.field('Tên bài học', drawer()) as HTMLInputElement;
    await screen.type(title, 'Tên mới');
    await press('Lưu');
    expect(screen.text()).toContain('Tên mới');
    expect(lesson()).toBeUndefined();
  });

  it('offers it again, without taking it, once the other person stopped', async () => {
    const guest = lan();
    guest.edit(flowId(), lesson().lesson.id);
    await openLesson();
    guest.stopEditing(flowId());
    await screen.settle();

    expect(context()).toBeUndefined();
    await press('Sửa luồng');
    expect(context()).toBeTruthy();
  });

  it('lets both people try it out', async () => {
    lan().edit(flowId(), lesson().lesson.id);
    await openLesson();
    await press('Xem thử');

    expect(document.body.textContent).toContain('Đây là màn hình của học viên');
  });

  it('gives the mark back when the lesson closes', async () => {
    await openLesson();
    await press('Sửa luồng');
    await press('Lưu');

    expect(screen.callsTo(editingEndpoints.releaseMark)).toBe(1);
  });

  it('can be taken over; the person before keeps their work and may save it', async () => {
    await openLesson();
    await press('Sửa luồng');
    await screen.type(context()!, 'Chữ của tôi');
    lan().edit(flowId(), lesson().lesson.id);
    await screen.settle();

    expect(context()).toBeUndefined();
    expect(screen.text(drawer())).toContain('Lan đang sửa luồng này thay bạn');
    expect(screen.text(drawer())).toContain('Chữ của tôi');
    await press('Lưu');
    expect(JSON.stringify(lesson())).toContain('Chữ của tôi');
  });

  it('takes it over from somebody after asking', async () => {
    lan().edit(flowId(), lesson().lesson.id);
    await openLesson();
    await press('Tiếp quản');
    await screen.click(screen.button('Tiếp quản', screen.alertDialog()!));

    expect(context()).toBeTruthy();
  });

  it('renews it every minute', async () => {
    await editWithFakeTimer();
    const taken = screen.callsTo(editingEndpoints.takeMark);
    for (let minute = 0; minute < 3; minute++) {
      vi.advanceTimersByTime(RENEW_MS);
      await screen.settle();
    }

    expect(screen.callsTo(editingEndpoints.takeMark)).toBe(taken + 3);
  });

  it('asks after 15 minutes without a change, then gives it up', async () => {
    await editWithFakeTimer();
    await screen.type(context()!, 'Chữ chưa lưu');
    vi.advanceTimersByTime(IDLE_MS);
    await screen.settle();
    expect(screen.text(screen.alertDialog()!)).toContain(
      'Bạn còn sửa luồng này không?',
    );
    expect(context()).toBeTruthy();

    vi.advanceTimersByTime(RENEW_MS);
    await screen.settle();
    expect(context()).toBeUndefined();
    expect(screen.text(drawer())).toContain('Chữ chưa lưu');
    expect(screen.callsTo(editingEndpoints.releaseMark)).toBe(1);

    // Coming back to the question later asks for the flow again.
    await screen.click(screen.button('Tiếp tục sửa', screen.alertDialog()!));
    expect(context()).toBeTruthy();
  });
});
