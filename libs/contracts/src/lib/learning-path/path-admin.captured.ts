/**
 * Responses captured from the local backend on 2026-12-25: two rows of the list as `quantri.ban` reads it, and, as the
 * instructor of the team reads them, a published path with a course paused since, a page of the course search and the
 * first people of a path, one of them between two stages; and the preview of an edit that leaves two stages without a
 * required course. Recapture them from the local stack when the backend's views change.
 */
export const capturedPathAdmin = {
  teams: [
    {
      teamId: 6,
      teamName: 'Nhóm BA&QC Thẻ',
      orgId: 1,
      orgName: 'Ban Quản lý và phát triển Core Banking',
      path: null,
    },
    {
      teamId: 7,
      teamName: 'Nhóm BA&QC Tiền gửi',
      orgId: 1,
      orgName: 'Ban Quản lý và phát triển Core Banking',
      path: {
        pathId: 2,
        name: 'BA Tiền gửi',
        status: 'published',
        activeLearners: 3,
        overdueLearners: 1,
      },
    },
  ],
  path: {
    pathId: 2,
    teamId: 7,
    teamName: 'Nhóm BA&QC Tiền gửi',
    orgName: 'Ban Quản lý và phát triển Core Banking',
    name: 'BA Tiền gửi',
    description: null,
    status: 'published',
    rowVersion: 5,
    stages: [
      {
        stageId: 5,
        name: 'B',
        description: null,
        dueDays: 14,
        courses: [
          {
            courseId: 3,
            code: 'FE-DEMO-C3',
            title: 'Vận hành cuối ngày EOD/COB',
            required: true,
            issue: 'paused',
          },
          {
            courseId: 5,
            code: 'FE-DEMO-C5',
            title: 'Phân hệ tiền gửi',
            required: false,
            issue: null,
          },
          {
            courseId: 1,
            code: 'FE-DEMO-C1',
            title: 'Tổng quan hệ thống Core Banking',
            required: true,
            issue: null,
          },
        ],
      },
      {
        stageId: 4,
        name: 'A',
        description: null,
        dueDays: null,
        courses: [
          {
            courseId: 2,
            code: 'FE-DEMO-C2',
            title: 'Quy trình quản lý thay đổi',
            required: true,
            issue: null,
          },
        ],
      },
    ],
  },
  preview: {
    affectedLearners: 1,
    requiredAdded: 0,
    requiredRemoved: 3,
    problems: [
      {
        field: 'stages[0].courses',
        code: 'REQUIRED',
        message: 'Chặng cần ít nhất một khóa bắt buộc.',
      },
      {
        field: 'stages[1].courses',
        code: 'REQUIRED',
        message: 'Chặng cần ít nhất một khóa bắt buộc.',
      },
    ],
  },
  courses: {
    items: [
      {
        courseId: 6,
        code: 'FE-DEMO-C6',
        title: 'An toàn thông tin',
        programName: 'An toàn thông tin',
      },
      {
        courseId: 5,
        code: 'FE-DEMO-C5',
        title: 'Phân hệ tiền gửi',
        programName: 'Nền tảng nghiệp vụ Core Banking',
      },
    ],
    page: 0,
    size: 2,
    totalElements: 6,
    totalPages: 3,
  },
  learners: {
    items: [
      {
        userId: '000004',
        fullName: 'Học viên tiền gửi Demo',
        state: 'active',
        currentStageName: 'Tuần đầu',
        requiredDone: 0,
        requiredTotal: 3,
        dueAt: '2026-12-22T16:59:59Z',
        openingSoon: false,
        overdue: true,
        endReason: null,
      },
      {
        userId: '100001',
        fullName: 'Nguyễn Thị Ánh',
        state: 'active',
        currentStageName: 'Tuần đầu',
        requiredDone: 2,
        requiredTotal: 3,
        dueAt: '2026-12-22T16:59:59Z',
        openingSoon: true,
        overdue: false,
        endReason: null,
      },
      {
        userId: '100002',
        fullName: 'Trần Văn Bình',
        state: 'active',
        currentStageName: 'Tuần đầu',
        requiredDone: 0,
        requiredTotal: 3,
        dueAt: '2027-01-01T16:59:59Z',
        openingSoon: false,
        overdue: false,
        endReason: null,
      },
      {
        userId: '100007',
        fullName: 'Bùi Ngọc Mai',
        state: 'existing',
        currentStageName: null,
        requiredDone: 0,
        requiredTotal: 3,
        dueAt: null,
        openingSoon: false,
        overdue: false,
        endReason: null,
      },
    ],
    page: 0,
    size: 4,
    totalElements: 13,
    totalPages: 4,
  },
} as const;
