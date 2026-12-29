import { TestBed } from '@angular/core/testing';
import {
  assignmentEndpoints,
  courseEndpoints,
  editingEndpoints,
} from '@lms/contracts';
import { setUpAdminScreen } from '../../../core/dev/mock-api/admin-screen.testing';
import { MockBackend } from '../../../core/dev/mock-api/mock-api.interceptor';
import { signInToMockBackend } from '../../../core/dev/mock-api/mock-backend.testing';

const GUEST = '000003';
const GUEST_NAME = 'Quản trị Ban Demo';

describe('CourseEditor with a Người cùng soạn', () => {
  const screen = setUpAdminScreen();
  const step = (label: string) =>
    screen.click(
      Array.from(
        screen.el.querySelectorAll<HTMLElement>('.stepper__step'),
      ).find((s) => s.textContent?.includes(label)),
    );
  const followUpLink = () =>
    screen.el.querySelector('a[href="/admin/courses/1/follow-up"]');
  const openPanel = () => screen.click(screen.button('Người cùng soạn'));

  /** `url` opened by `quantri`, the signed-in person of the screen, as somebody invited to `courseId`. */
  async function openAsInvited(
    courseId = '1',
    url = `/admin/courses/${courseId}/edit`,
  ) {
    const backend = TestBed.inject(MockBackend);
    const token = signInToMockBackend('giangvien');
    backend.handle(editingEndpoints.inviteCollaborator, {
      token,
      params: { courseId },
      query: {},
      body: { userId: '000002' },
    });
    await screen.open(url);
  }

  beforeEach(() => sessionStorage.clear());

  it('invites somebody at once and removes them after asking', async () => {
    await screen.open('/admin/courses/1/edit');
    await openPanel();
    expect(screen.text(screen.drawer()!)).toContain('Chưa mời ai cùng soạn.');
    await screen.click(screen.button(`Mời ${GUEST_NAME}`, screen.drawer()!));

    expect(screen.lastCall(editingEndpoints.inviteCollaborator)?.body).toEqual({
      userId: GUEST,
    });
    expect(
      screen.button(`Mời ${GUEST_NAME}`, screen.drawer()!),
    ).toBeUndefined();
    await screen.click(screen.button(`Gỡ ${GUEST_NAME}`, screen.drawer()!));
    await screen.click(screen.button('Gỡ', screen.alertDialog()!));
    expect(screen.text(screen.drawer()!)).toContain('Chưa mời ai cùng soạn.');
  });

  it('writes lessons but only reads what the managing person decides', async () => {
    await openAsInvited();
    await screen.click(screen.button('Mở bản nháp để sửa'));

    expect(screen.field('Tên khóa học').matches(':disabled')).toBe(true);
    expect(screen.text()).toContain('chỉ người quản lý khóa học sửa được');
    await step('Nội dung khóa học');
    expect(screen.button('Thêm chương')?.matches(':disabled')).toBe(false);
    await step('Bài kiểm tra & điều kiện');
    expect(
      screen.field('Điểm thưởng khi hoàn thành').matches(':disabled'),
    ).toBe(true);
  });

  it('offers "Theo dõi" to the person who manages the course', async () => {
    await screen.open('/admin/courses/1/edit');
    expect(followUpLink()).not.toBeNull();
  });

  it('does not offer "Theo dõi" to somebody invited', async () => {
    await openAsInvited();
    expect(screen.button('Mở bản nháp để sửa')).toBeDefined();
    expect(followUpLink()).toBeNull();
  });

  it('leaves publishing, assigning and sharing to the managing person', async () => {
    await openAsInvited('6');
    await step('Đối tượng & xuất bản');
    expect(screen.button('Xuất bản khóa học')).toBeUndefined();
    expect(screen.text()).toContain('Người quản lý khóa học xuất bản');
    expect(screen.callsTo(courseEndpoints.shares)).toBe(0);
    expect(screen.callsTo(assignmentEndpoints.courseAssignments)).toBe(0);
  });

  it('sees the others and may leave', async () => {
    await openAsInvited();
    await openPanel();
    expect(screen.text(screen.drawer()!)).not.toContain('Mời thêm');
    await screen.click(screen.button('Rời khóa học', screen.drawer()!));
    await screen.click(screen.button('Rời khóa học', screen.alertDialog()!));

    // Loads the list's own chunk, which takes over a second on a busy machine.
    await vi.waitFor(() => expect(screen.url()).toBe('/admin/courses'), {
      timeout: 5000,
    });
  });

  it('is told in the course list, without the actions of who manages it', async () => {
    await openAsInvited('1', '/admin/courses');
    const row = Array.from(screen.el.querySelectorAll('tr')).find((r) =>
      r.textContent?.includes('Được mời soạn'),
    )!;

    expect(screen.button('Thêm thao tác', row)).toBeUndefined();
    expect(screen.button('Sửa', row)).toBeTruthy();
  });
});
