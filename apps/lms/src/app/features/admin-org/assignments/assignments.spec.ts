import { TestBed } from '@angular/core/testing';
import {
  assignmentEndpoints,
  type RevisionChangeCommand,
  courseEndpoints,
  type AssignCourseCommand,
  type RescheduleAssignmentCommand,
} from '@lms/contracts';
import { backendRefusal, envelopeOk, seedCourseDetails } from '@lms/mocks';
import { setUpAdminScreen } from '../../../core/dev/mock-api/admin-screen.testing';
import { MockBackend } from '../../../core/dev/mock-api/mock-api.interceptor';

/** The date box shows dd/mm/yyyy; the model keeps yyyy-mm-dd. */
const vn = (iso: string) => iso.split('-').reverse().join('/');

describe('Assignments', () => {
  const screen = setUpAdminScreen();
  const rows = () =>
    Array.from(screen.el.querySelectorAll('tbody tr')).map((r) =>
      screen.text(r),
    );
  const courseSelect = () =>
    screen.el.querySelector<HTMLSelectElement>('.assignments__filter select')!;
  const option = (label: string) =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (o) => o.textContent?.includes(label),
    );

  /** The assign drawer, or null while it is closed. */
  const editor = () =>
    document
      .querySelector('app-assign-form')
      ?.closest<HTMLElement>('[role="dialog"]') ?? null;

  /** Opens the assign drawer on the first course and adds org 1 with its subtree as the target. */
  async function startAssigning(): Promise<HTMLElement> {
    await screen.open('/admin/assignments');
    await screen.click(screen.button('Giao khóa học'));
    const drawer = editor()!;
    expect(drawer).not.toBeNull();
    const course = screen.field('Khóa học', drawer) as HTMLSelectElement;
    expect(course.value).toBe('');
    await screen.choose(course, course.options[1].value);
    await screen.choose(
      screen.field('Đơn vị', drawer) as HTMLSelectElement,
      '1',
    );
    await screen.click(screen.button('Thêm', drawer));
    return drawer;
  }

  const submit = (drawer: HTMLElement) =>
    screen.click(
      drawer.querySelector<HTMLButtonElement>('ui-form-actions [type=submit]')!,
    );

  it('lists the caller’s org assignments across every course, then filters one course', async () => {
    await screen.open('/admin/assignments');

    expect(courseSelect().value).toBe('');
    expect(screen.lastCall(assignmentEndpoints.orgAssignments)).toMatchObject({
      query: { assigningOrgId: '1', page: '0', size: '10', sort: 'id,desc' },
    });
    expect(
      screen.lastCall(assignmentEndpoints.orgAssignments)?.query,
    ).not.toHaveProperty('courseId');
    expect(screen.text()).toContain('Chưa có lượt giao');

    const courseId = courseSelect().options[1].value;
    await screen.choose(courseSelect(), courseId);
    expect(
      screen.lastCall(assignmentEndpoints.orgAssignments)?.query,
    ).toMatchObject({ courseId });
    expect(Array.from(courseSelect().options).every((o) => o.text.trim())).toBe(
      true,
    );
  });

  it('asks for the chosen page size from the first page', async () => {
    const drawer = await startAssigning();
    await submit(drawer);
    const picker = screen.el.querySelector<HTMLSelectElement>(
      'ui-pagination select',
    );
    expect(picker).not.toBeNull();
    await screen.choose(picker!, '20');
    expect(screen.lastCall(assignmentEndpoints.orgAssignments)).toMatchObject({
      query: { page: '0', size: '20' },
    });
  });

  it('opens the assign drawer on the course a link names', async () => {
    const published = seedCourseDetails().filter(
      (d) => d.course.publishedRevisionId,
    );
    const linked = String(published[published.length - 1].course.id);
    await screen.open(`/admin/assignments?course=${linked}`);

    const drawer = editor()!;
    expect(drawer).not.toBeNull();
    expect((screen.field('Khóa học', drawer) as HTMLSelectElement).value).toBe(
      linked,
    );
    expect(courseSelect().value).toBe(linked);
  });

  it('shows the selected course assignments before opening a new assignment', async () => {
    const published = seedCourseDetails().filter(
      (d) => d.course.publishedRevisionId,
    );
    const linked = String(published[published.length - 1].course.id);
    await screen.open(`/admin/assignments?course=${linked}&view=list`);

    expect(editor()).toBeNull();
    expect(courseSelect().value).toBe(linked);
    await screen.click(screen.button('Giao khóa học'));
    expect(
      (screen.field('Khóa học', editor()!) as HTMLSelectElement).value,
    ).toBe(linked);
  });

  it('assigns the published revision to the chosen targets, then closes and lists it with its counts', async () => {
    const drawer = await startAssigning();
    await screen.click(option('Nhóm học tập'));
    await screen.choose(
      screen.field('Nhóm học tập', drawer) as HTMLSelectElement,
      '1',
    );
    await screen.click(screen.button('Thêm', drawer));
    await screen.type(
      screen.field('Tên đợt giao', drawer) as HTMLInputElement,
      'Cán bộ mới quý IV',
    );
    expect(screen.text(drawer)).toContain('Cán bộ mới 2026');
    await submit(drawer);

    const body = screen.lastCall(assignmentEndpoints.assignCourse)
      ?.body as AssignCourseCommand;
    const course = screen.lastCall(courseEndpoints.getCourse);
    expect(course).toBeDefined();
    expect(body).toMatchObject({
      assigningOrgId: 1,
      title: 'Cán bộ mới quý IV',
      requirement: 'mandatory',
      enrollmentMode: 'continue',
      reminderEnabled: true,
      reminderDaysBefore: 3,
      targets: [
        { targetType: 'org', orgId: 1, includeDescendants: true },
        { targetType: 'learning_group', groupId: 1 },
      ],
    });
    expect(body.revisionId).toBeGreaterThan(0);
    expect(body.idempotencyKey).toMatch(/^assign-/);
    expect(Date.parse(body.dueAt!)).toBeGreaterThan(Date.parse(body.startAt));

    expect(editor()).toBeNull();
    expect(screen.drawer()).toBeNull();
    expect(rows()[0]).toContain('Cán bộ mới quý IV');
    expect(rows()[0]).toContain('Đơn vị ·');
    expect(rows()[0]).toContain('và 1 đối tượng khác');
    expect(rows()[0]).toMatch(/\d+% · \d+\/\d+ xong/);
    const firstRow = screen.el.querySelector('tbody tr')!;
    const date = (iso: string) =>
      new Date(iso).toLocaleDateString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    const time = screen.text(
      firstRow.querySelector('[data-label="Thời gian"]')!,
    );
    expect(time.match(/\d{2}\/\d{2}\/\d{4}/g)).toEqual([
      date(body.startAt),
      date(body.dueAt!),
    ]);
  });

  it('needs a target and a due date after the start', async () => {
    await screen.open('/admin/assignments');
    await screen.click(screen.button('Giao khóa học'));
    const drawer = editor()!;
    const start = screen.field('Ngày bắt đầu', drawer) as HTMLInputElement;
    await screen.type(
      screen.field('Hạn hoàn thành', drawer) as HTMLInputElement,
      vn('2020-01-01'),
    );
    await submit(drawer);

    expect(screen.text(drawer)).toContain('Thêm ít nhất một đối tượng.');
    expect(screen.text(drawer)).toContain('Hạn phải sau ngày bắt đầu.');
    expect(start.value).not.toBe('');
    expect(screen.callsTo(assignmentEndpoints.assignCourse)).toBe(0);
  });

  it('sends the same idempotency key when a failed assign is retried', async () => {
    const backend = TestBed.inject(MockBackend);
    const original: MockBackend['handle'] = (endpoint, request) =>
      MockBackend.prototype.handle.call(backend, endpoint, request);
    screen.calls.mockImplementation((endpoint, request) =>
      endpoint === assignmentEndpoints.assignCourse
        ? backendRefusal('internalError')
        : original(endpoint, request),
    );
    const drawer = await startAssigning();
    await submit(drawer);
    const first = (
      screen.lastCall(assignmentEndpoints.assignCourse)
        ?.body as AssignCourseCommand
    ).idempotencyKey;
    expect(editor()).not.toBeNull();

    screen.calls.mockImplementation(original);
    await submit(drawer);

    expect(screen.callsTo(assignmentEndpoints.assignCourse)).toBe(2);
    expect(
      (
        screen.lastCall(assignmentEndpoints.assignCourse)
          ?.body as AssignCourseCommand
      ).idempotencyKey,
    ).toBe(first);
  });

  it('lists the chosen targets and drops one on request', async () => {
    const drawer = await startAssigning();
    const course = screen.field('Khóa học', drawer) as HTMLSelectElement;
    expect(course.options[1].text).toContain(' · ');
    expect(screen.text(drawer)).toContain('và đơn vị cấp dưới');
    await screen.type(
      screen.field('Tên đợt giao', drawer) as HTMLInputElement,
      'Đào tạo tháng 11',
    );
    await screen.click(
      drawer.querySelector<HTMLButtonElement>('.assign-form__target button')!,
    );
    expect(drawer.querySelector('.assign-form__target')).toBeNull();
    expect(screen.text(drawer)).toContain('Học viên được xác định lúc giao');
    expect(
      screen.page<{ hasUnsavedChanges(): boolean }>().hasUnsavedChanges(),
    ).toBe(true);
  });

  it('retries loading courses in the editor without losing the draft', async () => {
    const backend = TestBed.inject(MockBackend);
    const original: MockBackend['handle'] = (endpoint, request) =>
      MockBackend.prototype.handle.call(backend, endpoint, request);
    screen.calls.mockImplementation((endpoint, request) =>
      endpoint === courseEndpoints.instructorCourses
        ? backendRefusal('internalError')
        : original(endpoint, request),
    );
    await screen.open('/admin/assignments?course=1');
    expect(screen.text(editor()!)).toContain('Không tải được khóa học');
    await screen.type(
      screen.field('Tên đợt giao', editor()!) as HTMLInputElement,
      'Bản nháp cần giữ',
    );
    screen.calls.mockImplementation(original);
    await screen.click(screen.button('Thử lại', editor()!));
    expect(screen.text(editor()!)).not.toContain('Không tải được khóa học');
    expect(
      (screen.field('Tên đợt giao', editor()!) as HTMLInputElement).value,
    ).toBe('Bản nháp cần giữ');
    expect(
      (screen.field('Khóa học', editor()!) as HTMLSelectElement).options.length,
    ).toBeGreaterThan(1);
  });

  it('returns to the list on cancel without creating an assignment', async () => {
    await startAssigning();
    await screen.click(screen.button('Hủy', editor()!));
    expect(editor()).toBeNull();
    expect(courseSelect()).not.toBeNull();
    expect(screen.callsTo(assignmentEndpoints.assignCourse)).toBe(0);
    expect(
      screen.page<{ hasUnsavedChanges(): boolean }>().hasUnsavedChanges(),
    ).toBe(false);
    expect(screen.el.querySelectorAll('h1')).toHaveLength(1);
  });

  it('previews revision changes, blocks transfer after interaction and sends an explicit relearning request', async () => {
    const drawer = await startAssigning();
    await submit(drawer);
    const backend = TestBed.inject(MockBackend);
    screen.calls.mockImplementation((endpoint, request) => {
      if (endpoint === assignmentEndpoints.revisionChangePreview)
        return {
          status: 200,
          body: envelopeOk({
            enrollmentId: 120,
            expectedVersion: 3,
            currentRevisionId: 31,
            currentRevisionNo: 1,
            targetRevisionId: 45,
            targetRevisionNo: 2,
            learningStatus: 'in_progress',
            activeObligations: 2,
            impactToken: 'snapshot-1',
            canTransfer: false,
            canRelearn: true,
            blockReason:
              'Học viên đã có tương tác hoặc kết quả; cần tạo lần học lại để giữ lịch sử.',
          }),
        };
      if (endpoint === assignmentEndpoints.changeRevision)
        return backendRefusal('stateConflict');
      return MockBackend.prototype.handle.call(backend, endpoint, request);
    });
    await screen.click(
      screen.el.querySelector<HTMLButtonElement>('tbody tr button')!,
    );
    const detail = screen.drawer()!;
    await screen.click(screen.button('Phiên bản / học lại', detail));
    const mode = screen.field('Cách xử lý', detail) as HTMLSelectElement;
    expect(mode.value).toBe('relearn');
    expect(
      Array.from(mode.options).find((o) => o.value === 'transfer_unstarted')
        ?.disabled,
    ).toBe(true);
    await screen.click(screen.button('Xác nhận thay đổi', detail));
    expect(screen.callsTo(assignmentEndpoints.changeRevision)).toBe(0);
    await screen.type(
      screen.field('Lý do', detail) as HTMLTextAreaElement,
      'Đào tạo lại nội dung mới',
    );
    await screen.click(screen.button('Xác nhận thay đổi', detail));
    const body = screen.lastCall(assignmentEndpoints.changeRevision)
      ?.body as RevisionChangeCommand;
    expect(body).toMatchObject({
      enrollmentId: 120,
      expectedVersion: 3,
      targetRevisionId: 45,
      impactToken: 'snapshot-1',
      mode: 'relearn',
      reason: 'Đào tạo lại nội dung mới',
      dueAt: null,
    });
    expect(body.idempotencyKey).toBeTruthy();
    expect(screen.text(detail)).toContain('Cập nhật phiên bản học');
  });

  it('transfers eligible selected learners and reports those who cannot transfer', async () => {
    const drawer = await startAssigning();
    await submit(drawer);
    const backend = TestBed.inject(MockBackend);
    let previews = 0;
    screen.calls.mockImplementation((endpoint, request) => {
      if (endpoint === assignmentEndpoints.revisionChangePreview) {
        previews++;
        return {
          status: 200,
          body: envelopeOk({
            enrollmentId: 120,
            expectedVersion: 3,
            currentRevisionId: 31,
            currentRevisionNo: 1,
            targetRevisionId: 45,
            targetRevisionNo: 2,
            learningStatus: 'not_started',
            activeObligations: 1,
            impactToken: 'snapshot',
            canTransfer: previews === 1,
            canRelearn: true,
            blockReason: previews === 1 ? null : 'Học viên đã bắt đầu.',
          }),
        };
      }
      if (endpoint === assignmentEndpoints.changeRevision)
        return {
          status: 200,
          body: envelopeOk({
            previousEnrollmentId: 120,
            enrollmentId: 121,
            assignmentId: 5000,
            revisionId: 45,
          }),
        };
      return MockBackend.prototype.handle.call(backend, endpoint, request);
    });
    await screen.click(
      screen.el.querySelector<HTMLButtonElement>('tbody tr button')!,
    );
    const detail = screen.drawer()!;
    const choices = detail.querySelectorAll<HTMLInputElement>(
      'input[aria-label^="Chọn "]',
    );
    await screen.click(choices[0]);
    await screen.click(choices[1]);
    await screen.type(
      screen.field('Lý do chuyển', detail) as HTMLTextAreaElement,
      'Cập nhật nội dung',
    );
    await screen.click(screen.button('Chuyển học viên đã chọn', detail));
    expect(screen.callsTo(assignmentEndpoints.revisionChangePreview)).toBe(2);
    expect(screen.callsTo(assignmentEndpoints.changeRevision)).toBe(1);
    expect(screen.text(detail)).toContain('Đã chuyển sang phiên bản mới.');
    expect(screen.text(detail)).toContain('Học viên đã bắt đầu.');
  });

  it('revokes one learner with a reason', async () => {
    const drawer = await startAssigning();
    await submit(drawer);
    await screen.click(
      screen.el.querySelector<HTMLButtonElement>('tbody tr button')!,
    );
    const detail = screen.drawer()!;
    await screen.click(screen.button('Thu hồi Học viên tiền gửi Demo', detail));
    await screen.click(
      detail.querySelector<HTMLButtonElement>('form [type=submit]')!,
    );
    expect(screen.text(detail)).toContain('Nhập lý do thu hồi.');
    expect(screen.callsTo(assignmentEndpoints.revokeRecipient)).toBe(0);

    await screen.type(
      screen.field('Lý do thu hồi', detail) as HTMLTextAreaElement,
      'Chuyển công tác',
    );
    await screen.click(
      detail.querySelector<HTMLButtonElement>('form [type=submit]')!,
    );

    expect(screen.lastCall(assignmentEndpoints.revokeRecipient)?.body).toEqual({
      reason: 'Chuyển công tác',
    });
    expect(screen.text(detail)).toContain('Đã thu hồi');
    expect(screen.text(detail)).toContain('Chuyển công tác');
  });

  it('creates a learning group, then saves its members with the group version', async () => {
    await screen.open('/admin/assignments');
    await screen.click(
      screen.el.querySelectorAll<HTMLElement>('[role="tab"]')[1],
    );
    expect(rows()[0]).toContain('Cán bộ mới 2026');

    await screen.click(screen.button('Tạo nhóm'));
    let drawer = screen.drawer()!;
    await screen.type(
      screen.field('Mã nhóm', drawer) as HTMLInputElement,
      'KT-01',
    );
    await screen.type(
      screen.field('Tên nhóm', drawer) as HTMLInputElement,
      'Kế toán giao dịch',
    );
    await submit(drawer);

    expect(screen.lastCall(assignmentEndpoints.createGroup)?.body).toEqual({
      ownerOrgId: 1,
      code: 'KT-01',
      name: 'Kế toán giao dịch',
    });
    drawer = screen.drawer()!;
    expect(screen.text(drawer)).toContain('Thành viên · Kế toán giao dịch');
    expect(screen.text(drawer)).toContain('Nhóm chưa có thành viên.');

    await screen.choose(
      screen.field('Thêm thành viên', drawer) as HTMLSelectElement,
      '000004',
    );
    await screen.click(screen.button('Thêm', drawer));
    expect(screen.text(drawer)).toContain('Học viên tiền gửi Demo');
    await submit(drawer);

    expect(screen.lastCall(assignmentEndpoints.replaceMembers)?.body).toEqual({
      expectedVersion: 0,
      userIds: ['000004'],
    });
    expect(screen.drawer()).toBeNull();
    expect(rows().some((r) => r.includes('Kế toán giao dịch'))).toBe(true);
  });

  /** Assigns org 1 to the first course and returns the listed row. */
  async function assignedRow(): Promise<HTMLElement> {
    const drawer = await startAssigning();
    await submit(drawer);
    return screen.el.querySelector<HTMLElement>('tbody tr')!;
  }

  it('reminds the learners who have not finished, once a day', async () => {
    const row = await assignedRow();
    await screen.click(screen.button('Nhắc học', row));
    expect(screen.callsTo(assignmentEndpoints.remindAssignment)).toBe(1);
    expect(screen.text(document.body)).toMatch(/Đã gửi nhắc \d+ học viên/);

    await screen.click(screen.button('Nhắc học', row));
    expect(screen.text(document.body)).toContain('Không có học viên cần nhắc');
  });

  /** Changes what the server answers to one endpoint. */
  function patchAnswer(target: unknown, change: Record<string, unknown>) {
    const backend = TestBed.inject(MockBackend);
    screen.calls.mockImplementation((endpoint, request) => {
      const reply = MockBackend.prototype.handle.call(
        backend,
        endpoint,
        request,
      );
      if (endpoint !== target) return reply;
      const json = JSON.parse(JSON.stringify(reply));
      Object.assign(json.body.data, change);
      return json;
    });
  }

  it('tells how many reminded learners also get an email', async () => {
    const row = await assignedRow();
    patchAnswer(assignmentEndpoints.remindAssignment, {
      reminded: 12,
      emailExpected: 10,
      withoutEmail: 2,
    });
    await screen.click(screen.button('Nhắc học', row));
    expect(screen.text(document.body)).toContain('Đã gửi nhắc 12 học viên');
    expect(screen.text(document.body)).toContain(
      'Học viên nhận thông báo trong ứng dụng. 10 người sẽ nhận thêm email, 2 người chưa có email.',
    );
  });

  it('says nothing about email when the server sends none', async () => {
    const row = await assignedRow();
    patchAnswer(assignmentEndpoints.remindAssignment, {
      reminded: 12,
      emailExpected: null,
      withoutEmail: null,
    });
    await screen.click(screen.button('Nhắc học', row));
    expect(screen.text(document.body)).toContain(
      'Học viên nhận thông báo trong ứng dụng.',
    );
    expect(screen.text(document.body)).not.toContain('nhận thêm email');
  });

  it.each([
    [
      { emailed: 9, withoutEmail: 2, notAllowed: 0, failed: 0 },
      '9 người đã được gửi, 2 người chưa có email',
    ],
    [
      { emailed: 0, withoutEmail: 0, notAllowed: 1, failed: 3 },
      '0 người đã được gửi, 0 người chưa có email, 1 người có địa chỉ ngoài danh sách được phép, 3 người gửi lỗi',
    ],
  ])(
    'shows the email counts of an assignment: %o',
    async (emailSummary, line) => {
      const row = await assignedRow();
      patchAnswer(assignmentEndpoints.getAssignment, { emailSummary });
      await screen.click(row.querySelector<HTMLButtonElement>('button')!);
      const facts = screen.text(
        screen.drawer()!.querySelector('.assignment-detail__facts')!,
      );
      expect(facts).toContain('Email nhắc học');
      expect(facts).toContain(line);
    },
  );

  it('shows no email counts when the server sends none', async () => {
    const row = await assignedRow();
    patchAnswer(assignmentEndpoints.getAssignment, { emailSummary: null });
    await screen.click(row.querySelector<HTMLButtonElement>('button')!);
    expect(screen.text(screen.drawer()!)).not.toContain('Email nhắc học');
  });

  it('warns that a new schedule replaces the due dates given to single people', async () => {
    const row = await assignedRow();
    await screen.click(screen.button('Sửa hạn', row));
    expect(screen.text(screen.drawer()!)).not.toContain('hạn riêng');
    await screen.click(screen.button('Hủy', screen.drawer()!));

    const backend = TestBed.inject(MockBackend);
    screen.calls.mockImplementation((endpoint, request) => {
      const reply = MockBackend.prototype.handle.call(
        backend,
        endpoint,
        request,
      );
      if (endpoint !== assignmentEndpoints.getAssignment) return reply;
      const json = JSON.parse(JSON.stringify(reply));
      json.body.data.recipients[0].effectiveDueAt = '2028-01-01T10:00:00Z';
      return json;
    });
    await screen.click(screen.button('Sửa hạn', row));
    expect(screen.text(screen.drawer()!)).toContain(
      '1 người đang có hạn riêng.',
    );
  });

  it('changes the schedule with the assignment version', async () => {
    const row = await assignedRow();
    await screen.click(screen.button('Sửa hạn', row));
    const drawer = screen.drawer()!;
    expect(screen.text(drawer)).toContain('Sửa lượt giao');
    await screen.type(
      screen.field('Hạn hoàn thành', drawer) as HTMLInputElement,
      vn('2027-02-01'),
    );
    await submit(drawer);

    const body = screen.lastCall(assignmentEndpoints.rescheduleAssignment)
      ?.body as RescheduleAssignmentCommand;
    expect(body).toMatchObject({ expectedVersion: 0, reminderEnabled: true });
    expect(new Date(body.dueAt!).getFullYear()).toBe(2027);
    expect(screen.drawer()).toBeNull();
  });

  it('shows an assignment made by a path read-only, with a link to the path', async () => {
    const own = await startAssigning();
    const backend = TestBed.inject(MockBackend);
    // Nothing on a screen creates one yet: the answers of an ordinary assignment, made by path 12.
    screen.calls.mockImplementation((endpoint, request) => {
      const reply = MockBackend.prototype.handle.call(
        backend,
        endpoint,
        request,
      );
      if (
        endpoint !== assignmentEndpoints.orgAssignments &&
        endpoint !== assignmentEndpoints.getAssignment
      )
        return reply;
      const json = JSON.parse(JSON.stringify(reply));
      const patch = (item: {
        assignment: Record<string, unknown>;
        recipients?: Record<string, unknown>[];
      }) => {
        Object.assign(item.assignment, {
          pathId: 12,
          assignedBy: 'SYSTEM',
          title: null,
          dueAt: null,
        });
        if (item.recipients)
          item.recipients[0]['effectiveDueAt'] = '2027-02-25T16:59:59Z';
      };
      const data = json.body.data;
      if (data.items) data.items.forEach(patch);
      else patch(data);
      return json;
    });
    await submit(own);

    const row = screen.el.querySelector<HTMLElement>('tbody tr')!;
    expect(screen.text(row)).toContain('Theo lộ trình');
    expect(screen.text(row)).toContain('Hạn theo từng người');
    for (const action of ['Nhắc học', 'Sửa hạn', 'Thu hồi'])
      expect(screen.button(action, row)).toBeUndefined();
    expect(screen.button('Xem lộ trình', row)?.getAttribute('href')).toBe(
      '/admin/paths/12',
    );

    await screen.click(row.querySelector<HTMLButtonElement>('button')!);
    const detail = screen.drawer()!;
    expect(screen.text(detail)).toContain('Lượt giao này do lộ trình tạo');
    expect(screen.text(detail)).toContain('Tự động theo lộ trình');
    expect(screen.text(detail)).toContain('Hạn 25/02/2027');
    expect(screen.button('Xem lộ trình', detail)?.getAttribute('href')).toBe(
      '/admin/paths/12',
    );
    expect(detail.querySelector('input[type=checkbox]')).toBeNull();
    expect(screen.button('Phiên bản / học lại', detail)).toBeUndefined();
    expect(screen.button('Thu hồi', detail)).toBeUndefined();
  });

  it('revokes a whole assignment with a reason', async () => {
    const row = await assignedRow();
    await screen.click(screen.button('Thu hồi', row));
    const dialog = screen.drawer()!;
    expect(screen.text(dialog)).toContain('Thu hồi lượt giao?');
    await submit(dialog);
    expect(screen.text(dialog)).toContain('Nhập lý do thu hồi.');
    expect(screen.callsTo(assignmentEndpoints.revokeAssignment)).toBe(0);

    await screen.type(
      screen.field('Lý do thu hồi', dialog) as HTMLTextAreaElement,
      'Đổi kế hoạch đào tạo',
    );
    await submit(dialog);

    expect(screen.lastCall(assignmentEndpoints.revokeAssignment)?.body).toEqual(
      {
        reason: 'Đổi kế hoạch đào tạo',
      },
    );
    expect(screen.drawer()).toBeNull();
    expect(rows()[0]).toContain('Đã thu hồi');
    expect(
      screen.button('Nhắc học', screen.el.querySelector('tbody tr')!),
    ).toBeUndefined();
  });
});
