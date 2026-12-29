import { TestBed } from '@angular/core/testing';
import {
  courseEndpoints,
  EDITING_CLOSE,
  editingEndpoints,
  type AnyEndpoint,
} from '@lms/contracts';
import { backendRefusal } from '@lms/mocks';
import { setUpAdminScreen } from '../../../core/dev/mock-api/admin-screen.testing';
import { MockBackend } from '../../../core/dev/mock-api/mock-api.interceptor';
import { MOCK_SOCKETS } from '../../../core/dev/mock-api/mock-socket.testing';
import { toDraftValue, type CourseDraftValue } from './course-draft';
import type { CourseEditor } from './course-editor';
import {
  lessonsOf,
  toSaveLessonCommand,
  toSaveStructureCommand,
} from './draft-parts';
import { storedCourse } from './saved-draft.testing';

const OFFLINE =
  'Không có kết nối trực tiếp. Thay đổi của người khác hiện khi bạn tải lại.';

describe('CourseEditor with somebody else in the draft', () => {
  const screen = setUpAdminScreen([MOCK_SOCKETS]);
  const backend = () => TestBed.inject(MockBackend);
  const latest = () => storedCourse(screen, 1);
  const revisionId = () => latest().revision.id;
  const lessons = () => lessonsOf(toDraftValue(latest()));
  const step = (label: string) =>
    screen.click(
      Array.from(
        screen.el.querySelectorAll<HTMLElement>('.stepper__step'),
      ).find((s) => s.textContent?.includes(label)),
    );
  const rows = () =>
    Array.from(
      screen.el.querySelectorAll<HTMLElement>('.course-outline__lesson'),
    );
  const title = () => screen.field('Tên khóa học') as HTMLInputElement;
  const lessonTitle = () =>
    screen.field('Tên bài học', screen.drawer()!) as HTMLInputElement;
  const openLesson = (index: number) =>
    screen.click(
      rows()[index].querySelector<HTMLButtonElement>(
        'button[aria-label="Sửa bài học"]',
      ) ?? undefined,
    );

  /** A colleague's call, seen by this page only through the channel. */
  async function they(
    endpoint: AnyEndpoint,
    body: unknown,
    params: Record<string, string> = {},
  ) {
    const reply = MockBackend.prototype.handle.call(backend(), endpoint, {
      params: { courseId: '1', revisionId: String(revisionId()), ...params },
      query: {},
      token: screen.lastCall(courseEndpoints.getCourse)?.token ?? null,
      body,
    });
    expect(reply?.body.status).toBe('SUCCESS');
    await screen.settle();
  }
  const theyRename = (index: number, name: string) =>
    they(
      courseEndpoints.saveLesson,
      toSaveLessonCommand({ ...lessons()[index], title: name }),
      { lessonId: String(lessons()[index].id) },
    );
  const theyArrange = (
    change: (value: CourseDraftValue) => CourseDraftValue,
  ) => {
    const detail = latest();
    return they(
      courseEndpoints.saveStructure,
      toSaveStructureCommand(change(toDraftValue(detail)), detail),
    );
  };

  beforeEach(async () => {
    sessionStorage.clear();
    await screen.open('/admin/courses/1/edit');
    await screen.click(screen.button('Mở bản nháp để sửa'));
    await step('Nội dung khóa học');
  });

  it('shows who has the draft open and beside which lesson, until they leave', async () => {
    expect(screen.text()).not.toContain('Đang cùng mở');
    const lan = backend().editing.join(revisionId(), 'Lan');
    lan.at(lessons()[1].id ?? null);
    await screen.settle();

    expect(screen.text()).toContain(`Lan ở bài “${lessons()[1].title.trim()}”`);
    expect(rows()[1].textContent).toContain('Lan đang mở bài này');
    expect(rows()[0].textContent).not.toContain('đang mở bài này');

    lan.leave();
    await screen.settle();
    expect(screen.text()).not.toContain('Lan');
  });

  it('tells the others which lesson is open here', async () => {
    const seen = vi.fn();
    const ticket = backend().editing.ticket(revisionId(), 'Lan');
    backend().editing.connect(ticket, { receive: seen, closed: vi.fn() });
    await openLesson(0);

    const people = seen.mock.calls.at(-1)?.[0].people;
    expect(people.find((p: { me: boolean }) => !p.me).lessons).toEqual([
      lessons()[0].id,
    ]);
  });

  it('shows a colleague’s saved lesson and order at once', async () => {
    await theyRename(0, 'Bài của đồng nghiệp');
    expect(rows()[0].textContent).toContain('Bài của đồng nghiệp');

    await theyArrange((value) => ({
      ...value,
      title: 'Tên mới của khóa',
      chapters: [...value.chapters].reverse(),
    }));
    expect(rows().at(-1)?.textContent).not.toContain('Bài của đồng nghiệp');
    await step('Thông tin cơ bản');
    expect(title().value).toBe('Tên mới của khóa');
    expect(screen.page<CourseEditor>().hasUnsavedChanges()).toBe(false);
  });

  it('keeps unsaved work in a part a colleague saved, and says so', async () => {
    await step('Thông tin cơ bản');
    await screen.type(title(), 'Tên của tôi');
    await theyArrange((value) => ({ ...value, title: 'Tên của Lan' }));

    expect(title().value).toBe('Tên của tôi');
    expect(screen.text()).toContain('Người khác vừa đổi chương, bài');
    expect(screen.page<CourseEditor>().hasUnsavedChanges()).toBe(true);
  });

  it('refreshes an open lesson nobody typed in, and keeps one that has been typed in', async () => {
    await openLesson(0);
    await theyRename(0, 'Lan sửa lần một');
    expect(lessonTitle().value).toBe('Lan sửa lần một');

    await screen.type(lessonTitle(), 'Tôi đang sửa');
    await theyRename(0, 'Lan sửa lần hai');
    expect(lessonTitle().value).toBe('Tôi đang sửa');
    expect(screen.text(screen.drawer()!)).toContain('vừa lưu bài này');

    await screen.click(screen.button('Lưu', screen.drawer()!));
    expect(screen.text()).toContain('đã lưu bài “Tôi đang sửa” trước bạn');
    expect(lessons()[0].title).toBe('Lan sửa lần hai');
  });

  it('saves the open lesson although a colleague moved it', async () => {
    const id = lessons()[0].id;
    await openLesson(0);
    await screen.type(lessonTitle(), 'Tôi đang sửa');
    await theyArrange((value) => ({
      ...value,
      chapters: [...value.chapters].reverse(),
    }));
    await screen.click(screen.button('Lưu', screen.drawer()!));

    expect(lessons().find((l) => l.id === id)?.title).toBe('Tôi đang sửa');
  });

  it('reads nothing again for its own saves', async () => {
    const reads = screen.callsTo(courseEndpoints.getCourse);
    await openLesson(0);
    await screen.type(lessonTitle(), 'Tôi vừa sửa');
    await screen.click(screen.button('Lưu', screen.drawer()!));

    expect(screen.callsTo(courseEndpoints.getCourse)).toBe(reads);
  });

  it('comes back by itself after a restart, with what it missed', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    backend().editing.drop();
    await theyRename(0, 'Lưu lúc mất kết nối');
    expect(rows()[0].textContent).not.toContain('Lưu lúc mất kết nối');

    await vi.waitFor(
      async () => {
        await screen.settle();
        expect(rows()[0].textContent).toContain('Lưu lúc mất kết nối');
      },
      { timeout: 3000 },
    );
    expect(screen.text()).not.toContain(OFFLINE);
  });

  it('says so in words when the channel cannot open, and still saves', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const answer = screen.calls.getMockImplementation();
    screen.calls.mockImplementation((endpoint, request) =>
      endpoint === editingEndpoints.ticket
        ? backendRefusal('internalError')
        : (answer ?? MockBackend.prototype.handle).call(
            backend(),
            endpoint,
            request,
          ),
    );
    backend().editing.drop();
    await vi.waitFor(
      async () => {
        await screen.settle();
        expect(screen.text()).toContain(OFFLINE);
      },
      { timeout: 3000 },
    );

    await openLesson(0);
    await screen.type(lessonTitle(), 'Vẫn lưu được');
    await screen.click(screen.button('Lưu', screen.drawer()!));
    expect(lessons()[0].title).toBe('Vẫn lưu được');
  });

  it('stops and says so when the author may no longer write the course', async () => {
    const tickets = screen.callsTo(editingEndpoints.ticket);
    backend().editing.drop(EDITING_CLOSE.notAllowed);
    await screen.settle();

    expect(screen.text()).toContain('Bạn không còn quyền soạn khóa học này');
    expect(screen.callsTo(editingEndpoints.ticket)).toBe(tickets);
  });

  it('shows the published course when a colleague publishes', async () => {
    await they(courseEndpoints.publish, {
      expectedVersion: latest().revision.rowVersion,
    });

    expect(screen.text()).toContain('Đây là bản đang xuất bản');
    expect(screen.text()).not.toContain(OFFLINE);
  });
});
