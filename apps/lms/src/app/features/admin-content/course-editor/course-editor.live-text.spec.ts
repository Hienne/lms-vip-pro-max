import { TestBed } from '@angular/core/testing';
import {
  courseEndpoints,
  editingEndpoints,
  type LiveDocument,
} from '@lms/contracts';
import * as Y from 'yjs';
import { setUpAdminScreen } from '../../../core/dev/mock-api/admin-screen.testing';
import { MockBackend } from '../../../core/dev/mock-api/mock-api.interceptor';
import { MOCK_SOCKETS } from '../../../core/dev/mock-api/mock-socket.testing';
import { KeptTexts } from '../../../core/session/kept-texts';
import { pasteLesson } from './components/lesson-rich-text/paste-lesson.testing';
import { toDraftValue } from './course-draft';
import type { CourseEditor } from './course-editor';
import {
  lessonFragment,
  serverDoc,
  toBase64,
} from './data-access/live-text/live-text';
import { lessonsOf } from './draft-parts';
import { storedCourse } from './saved-draft.testing';

const USER = '000002';

describe('CourseEditor when several people type in one text', () => {
  const screen = setUpAdminScreen([MOCK_SOCKETS]);
  const editing = () => TestBed.inject(MockBackend).editing;
  const latest = () => storedCourse(screen, 1);
  const revisionId = () => latest().revision.id;
  const lessons = () => lessonsOf(toDraftValue(latest()));
  /** The first lesson with a text block, and that block. */
  const at = () =>
    lessons().findIndex((l) => l.blocks.some((b) => b.blockType === 'text'));
  const textBlock = () =>
    lessons()[at()].blocks.find((b) => b.blockType === 'text')!;
  const block = () => textBlock().id!;
  const live = () => editing().text(block()) as LiveDocument;
  const drawer = () => screen.drawer()!;
  const editor = () =>
    drawer().querySelector<HTMLElement>('.lesson-text-editor__body')!;
  const row = () =>
    Array.from(
      screen.el.querySelectorAll<HTMLElement>('.course-outline__lesson'),
    )[at()];
  const openLesson = () =>
    screen.click(
      row().querySelector<HTMLButtonElement>(
        'button[aria-label="Sửa bài học"]',
      ) ?? undefined,
    );
  const steps = () =>
    screen.click(
      Array.from(
        screen.el.querySelectorAll<HTMLElement>('.stepper__step'),
      ).find((s) => s.textContent?.includes('Nội dung khóa học')),
    );
  async function type(text: string) {
    pasteLesson(editor(), { text });
    await screen.settle();
  }
  /** The change a colleague makes in the text as the server holds it. */
  function change(words: string): string {
    const doc = serverDoc(live());
    const before = Y.encodeStateVector(doc);
    const paragraph = new Y.XmlElement('paragraph');
    paragraph.insert(0, [new Y.XmlText(words)]);
    lessonFragment(doc).insert(lessonFragment(doc).length, [paragraph]);
    return toBase64(Y.encodeStateAsUpdate(doc, before));
  }
  const until = (check: () => void, timeout = 6000) =>
    vi.waitFor(
      async () => {
        await screen.settle();
        check();
      },
      { timeout, interval: 50 },
    );

  async function open() {
    editing().liveText = true;
    await screen.open('/admin/courses/1/edit');
    await screen.click(screen.button('Mở bản nháp để sửa'));
    await steps();
  }
  /** A colleague publishes, as the backend tells it: the texts go, then the pages hear by whom. */
  async function theyPublish() {
    vi.spyOn(
      TestBed.inject(MockBackend)['learning'],
      'callerName',
    ).mockReturnValue('Lan');
    const reply = MockBackend.prototype.handle.call(
      TestBed.inject(MockBackend),
      courseEndpoints.publish,
      {
        params: { courseId: '1', revisionId: String(revisionId()) },
        query: {},
        token: screen.lastCall(courseEndpoints.getCourse)?.token ?? null,
        body: { expectedVersion: latest().revision.rowVersion },
      },
    );
    expect(reply?.body.status).toBe('SUCCESS');
    await screen.settle();
  }

  /** To the last step and "Xuất bản"; the seeded quiz lesson has no quiz yet, so it goes first. */
  async function askToPublish() {
    await screen.click(
      Array.from(
        screen.el.querySelectorAll<HTMLElement>(
          '.course-outline__lesson button[aria-label="Xóa bài học"]',
        ),
      ).at(-1),
    );
    await screen.click(screen.button('Xóa', screen.alertDialog()!));
    await screen.click(screen.button('Lưu nháp'));
    await screen.click(
      Array.from(screen.el.querySelectorAll<HTMLElement>('.stepper__step')).at(
        -1,
      ),
    );
    await screen.click(screen.button('Xuất bản khóa học'));
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('opens a stored lesson for everybody without calling it changed', async () => {
    await open();
    await openLesson();

    expect(screen.callsTo(editingEndpoints.createText)).toBe(1);
    expect(screen.text(drawer())).toContain('Đã lưu');
    expect(screen.page<CourseEditor>().hasUnsavedChanges()).toBe(false);
    await screen.click(screen.button('Hủy', drawer()));
    expect(screen.alertDialog()).toBeNull();
    expect(screen.drawer()).toBeNull();
  });

  it('shows what a colleague types, and gives them what is typed here', async () => {
    await open();
    await openLesson();
    const lan = editing().join(revisionId(), 'Lan');
    lan.type(block(), change('Lan viết thêm'));
    await screen.settle();
    expect(editor().textContent).toContain('Lan viết thêm');

    await type('Tôi viết ');
    expect(screen.text(drawer())).toContain('Đang lưu');
    await until(() =>
      expect(lessonFragment(serverDoc(live())).toString()).toContain(
        'Tôi viết',
      ),
    );
    await until(() => expect(textBlock().body).toContain('Tôi viết'));
    expect(textBlock().body).toContain('Lan viết thêm');
    expect(screen.page<CourseEditor>().hasUnsavedChanges()).toBe(false);
  }, 15_000);

  it('takes back only what was typed here', async () => {
    await open();
    await openLesson();
    const lan = editing().join(revisionId(), 'Lan');
    await type('Của tôi ');
    lan.type(block(), change('Của Lan'));
    await screen.settle();
    expect(editor().textContent).toContain('Của tôi');

    await screen.click(screen.button('Undo', drawer()));
    expect(editor().textContent).not.toContain('Của tôi');
    expect(editor().textContent).toContain('Của Lan');

    await screen.click(screen.button('Redo', drawer()));
    expect(editor().textContent).toContain('Của tôi');
  });

  it('saves the lesson’s settings without touching the text others type', async () => {
    await open();
    await openLesson();
    const lan = editing().join(revisionId(), 'Lan');
    const title = screen.field('Tên bài học', drawer()) as HTMLInputElement;
    await screen.type(title, 'Tên mới');
    lan.type(block(), change('Chữ của Lan'));
    await screen.settle();
    await screen.click(screen.button('Lưu', drawer()));

    expect(lessons()[at()].title).toBe('Tên mới');
    expect(lessonFragment(serverDoc(live())).toString()).toContain(
      'Chữ của Lan',
    );
  });

  it('closes the HTML source while a colleague is in the lesson, and says why', async () => {
    await open();
    await openLesson();
    await screen.click(screen.button('HTML', drawer()));
    const source = drawer().querySelector<HTMLTextAreaElement>(
      'textarea[aria-label*="HTML"]',
    )!;
    await screen.type(source, '<p>Viết trong mã HTML</p>');

    const lan = editing().join(revisionId(), 'Lan');
    lan.at(lessons()[at()].id ?? null);
    await screen.settle();
    expect(screen.text(drawer())).toContain(
      'Không mở được mã HTML khi Lan đang mở bài này',
    );
    expect(screen.button('HTML', drawer())?.disabled).toBe(true);
    expect(editor().textContent).toContain('Viết trong mã HTML');

    lan.leave();
    await screen.settle();
    expect(screen.button('HTML', drawer())?.disabled).toBe(false);
  });

  it('keeps typed text while offline, says so, and sends it afterwards', async () => {
    await open();
    await openLesson();
    editing().drop();
    await screen.settle();
    expect(screen.text(drawer())).toContain(
      'Mất kết nối, chữ của bạn được giữ trên máy này',
    );
    await type('Gõ lúc mất mạng ');

    await until(() =>
      expect(lessonFragment(serverDoc(live())).toString()).toContain(
        'Gõ lúc mất mạng',
      ),
    );
    await until(() => expect(screen.text(drawer())).toContain('Đã lưu'));
    expect(TestBed.inject(KeptTexts).of(USER, 1)).toEqual([]);
  }, 15_000);

  it('offers text whose live text is gone as a new lesson', async () => {
    TestBed.inject(KeptTexts).keep(USER, {
      id: 'cũ',
      courseId: 1,
      block: 999_999,
      lessonTitle: 'Bài đã xóa',
      documentId: 'document-cũ',
      change: '',
      html: '<p>Chữ chưa kịp gửi</p>',
      keptAt: Date.now(),
    });
    await open();

    expect(screen.text()).toContain('Bài đã xóa');
    await screen.click(screen.button('Giữ bản của tôi thành bài mới'));
    expect(
      Array.from(screen.el.querySelectorAll('.course-outline__lesson')).some(
        (l) => l.textContent?.includes('Bài đã xóa'),
      ),
    ).toBe(true);
    expect(TestBed.inject(KeptTexts).of(USER, 1)).toEqual([]);
  });

  it('writes by version when typing together is switched off', async () => {
    await open();
    editing().liveText = false;
    await openLesson();
    expect(screen.text(drawer())).not.toContain('tự lưu khi gõ');
    await type('Lưu theo bài ');
    await screen.click(screen.button('Lưu', drawer()));
    expect(textBlock().body).toContain('Lưu theo bài');
  });

  it('names the people in a lesson before it is deleted', async () => {
    await open();
    const lan = editing().join(revisionId(), 'Lan');
    lan.at(lessons()[at()].id ?? null);
    await screen.settle();
    await screen.click(
      row().querySelector<HTMLButtonElement>(
        'button[aria-label="Xóa bài học"]',
      ) ?? undefined,
    );
    expect(screen.text(screen.alertDialog()!)).toContain('Lan đang mở bài này');
  });

  it('tells who published, and offers what was not sent', async () => {
    await open();
    await openLesson();
    await type('Chưa kịp gửi ');
    await theyPublish();

    expect(screen.text()).toContain('đã xuất bản bản nháp này');
    expect(screen.text()).toContain('Bài bạn đã sửa hoặc thêm');
    await screen.click(screen.button('Mở bản nháp mới'));
    await screen.click(screen.button('Giữ bản của tôi thành bài mới'));
    expect(screen.text()).toContain('(bản của tôi)');
    expect(TestBed.inject(KeptTexts).of(USER, 1)).toEqual([]);
  });

  it('only says who published when everything typed here was stored', async () => {
    await open();
    await openLesson();
    await theyPublish();

    expect(screen.drawer()).toBeNull();
    expect(screen.text()).toContain('Lan đã xuất bản khóa học này');
    expect(screen.text()).not.toContain('Bài bạn đã sửa hoặc thêm');
  });

  it('publishes what was typed until that moment, and names who is here', async () => {
    await open();
    await openLesson();
    const lan = editing().join(revisionId(), 'Lan');
    lan.at(lessons()[at()].id ?? null);
    lan.type(block(), change('Lan vừa gõ xong'));
    await type('Tôi cũng vậy ');
    await screen.click(screen.button('Hủy', drawer()));
    const lesson = lessons()[at()].title.trim();
    await askToPublish();
    const question = screen.alertDialog()!;
    expect(screen.text(question)).toContain(`Lan đang ở bài “${lesson}”`);
    expect(screen.text(question)).toContain('chưa bấm Lưu thì không');
    await screen.click(screen.button('Xuất bản', question));

    await until(() => expect(screen.callsTo(courseEndpoints.publish)).toBe(1));
    await until(() => {
      expect(textBlock().body).toContain('Lan vừa gõ xong');
      expect(textBlock().body).toContain('Tôi cũng vậy');
    });
    expect(editing().text(block())).toBeUndefined();
  }, 15_000);

  it('publishes nothing while a text is too long, names it and lets everybody go on', async () => {
    await open();
    await openLesson();
    const lan = editing().join(revisionId(), 'Lan');
    lan.type(block(), change('a'.repeat(100_001)));
    await screen.settle();
    await screen.click(screen.button('Hủy', drawer()));
    const lesson = lessons()[at()].title.trim();
    await askToPublish();
    await screen.click(screen.button('Xuất bản', screen.alertDialog()!));

    await until(() =>
      expect(document.body.textContent).toContain(
        `Chưa xuất bản được vì nội dung chưa lưu xong hoặc quá dài ở bài: “${lesson}”`,
      ),
    );
    expect(screen.callsTo(courseEndpoints.publish)).toBe(0);
    expect(screen.callsTo(editingEndpoints.resumeEditing)).toBe(1);
  }, 15_000);
});
