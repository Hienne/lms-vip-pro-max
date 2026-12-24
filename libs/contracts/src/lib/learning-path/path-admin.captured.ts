/**
 * Responses captured from the local backend on 2026-12-24: two rows of the list as `quantri.ban` reads it, and, as the
 * instructor of the team reads them, a published path with a course paused since and a page of the course search. Recapture them from the local stack when the backend's views change.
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
      path: { pathId: 2, name: 'BA Tiền gửi', status: 'draft' },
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
} as const;
