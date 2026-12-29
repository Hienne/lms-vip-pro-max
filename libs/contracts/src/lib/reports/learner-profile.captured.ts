/**
 * Answers captured on 2026-12-29 from a local backend with the demo data and a few test people,
 * signed in as `quantri.ban` (admin of org 1) and, for `withoutUnit`, as `quantri` (global admin).
 * `courses` is `GET .../LP0001/courses?size=1`: a person who enrolled while in another Nhóm.
 * `notFound` is the whole envelope for a code that does not exist; someone out of scope gets the same.
 */
export const capturedLearnerProfile = {
  overview: {
    generatedAt: '2026-12-29T07:01:46.931648300Z',
    userId: '000004',
    fullName: 'Học viên tiền gửi Demo',
    orgName: 'Ban Quản lý và phát triển Core Banking',
    teamName: 'Nhóm BA&QC Tiền gửi',
    accountStatus: 'active',
    counts: {
      courses: 5,
      completed: 1,
      inProgress: 1,
      notStarted: 3,
      overdue: 1,
    },
  },
  withoutUnit: {
    generatedAt: '2026-12-29T07:02:50.264012900Z',
    userId: 'LP0003',
    fullName: 'Phạm Không Đơn Vị',
    orgName: null,
    teamName: null,
    accountStatus: 'inactive',
    counts: {
      courses: 0,
      completed: 0,
      inProgress: 0,
      notStarted: 0,
      overdue: 0,
    },
  },
  courses: {
    items: [
      {
        courseId: 4,
        courseCode: 'FE-DEMO-C4',
        courseTitle: 'Văn hóa và quy chế làm việc',
        programName: 'Hội nhập cán bộ mới',
        status: 'completed',
        progressPercent: 100,
        assigned: false,
        mandatory: false,
        enrolledAt: '2026-12-22T06:55:59.543127Z',
        lastAccessAt: '2026-12-25T06:55:59.543127Z',
        completedAt: '2026-12-25T06:55:59.543127Z',
        dueAt: null,
        overdue: false,
        enrolledTeamName: 'Nhóm BA&QC Tiền gửi',
      },
    ],
    page: 0,
    size: 1,
    totalElements: 4,
    totalPages: 4,
  },
  notFound: {
    responseId: 'b262df22-349f-4aff-acda-3a230240e1ba',
    timestamp: '2026-12-29T07:02:52.571749200Z',
    status: 'ERROR',
    messageCode: 'LEARNING-NOT_FOUND',
    message: 'Không tìm thấy dữ liệu học tập phù hợp.',
    messageTitle: 'Không tìm thấy',
    data: null,
  },
} as const;
