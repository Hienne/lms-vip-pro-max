/**
 * Responses captured from the local backend on 2026-12-24: two rows of the list as `quantri.ban` reads it, and a draft
 * saved by the instructor of its team. Recapture them from the local stack when the backend's views change.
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
    description: 'Cho cán bộ BA và QC mới của nhóm.',
    status: 'draft',
    rowVersion: 4,
    stages: [
      {
        stageId: 8,
        name: 'Tuần đầu',
        description: 'Làm quen với phân hệ tiền gửi.',
        dueDays: 7,
      },
      { stageId: 9, name: 'Nghiệp vụ chính', description: null, dueDays: 30 },
    ],
  },
} as const;
