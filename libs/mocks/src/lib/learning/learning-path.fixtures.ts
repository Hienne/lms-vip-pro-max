import type { LearningPath, PathCourse } from '@lms/contracts';

const course = (
  courseId: number,
  title: string,
  over: Partial<PathCourse> = {},
): PathCourse => ({
  courseId,
  title,
  required: true,
  state: 'not_started',
  progressPercent: null,
  completedAt: null,
  action: 'study',
  blockedReason: null,
  ...over,
});

/**
 * Each learner's paths as the server would answer them: fixed results, never computed here. `hocvien` (000004) is in
 * the first stage and has finished a course of a later one; `hocvien.tichhop` (000007) waits for an assignment.
 */
export const learningPathFixtures: Readonly<
  Record<string, readonly LearningPath[]>
> = {
  '000004': [
    {
      pathId: 1,
      name: 'Người mới: 30 ngày đầu',
      description: 'Những khóa cần học trong tháng đầu làm việc tại Ban.',
      audience: 'Cán bộ mới vào Ban',
      state: 'in_progress',
      requiredDone: 1,
      requiredTotal: 5,
      nextCourseId: 4,
      own: false,
      stages: [
        {
          stageId: 1,
          name: 'Làm quen với Ban',
          description: 'Biết đầu mối, quy chế và nguyên tắc bảo mật.',
          dueDays: 7,
          state: 'open',
          requiredDone: 0,
          requiredTotal: 2,
          remainingToUnlock: null,
          openingSoon: false,
          openedAt: null,
          dueAt: null,
          overdue: false,
          courses: [
            course(4, 'Văn hóa & quy chế làm việc tại Ban', {
              state: 'in_progress',
              progressPercent: 50,
            }),
            course(6, 'An toàn thông tin cho cán bộ CNTT', {
              action: null,
              blockedReason: 'unavailable',
            }),
          ],
        },
        {
          stageId: 2,
          name: 'Hiểu Core Banking',
          description: null,
          dueDays: 10,
          state: 'completed',
          requiredDone: 1,
          requiredTotal: 1,
          remainingToUnlock: null,
          openingSoon: false,
          openedAt: null,
          dueAt: null,
          overdue: false,
          courses: [
            course(5, 'Phân hệ Tiền gửi', {
              state: 'completed',
              progressPercent: 100,
              completedAt: '2026-12-10T03:00:00Z',
            }),
          ],
        },
        {
          stageId: 3,
          name: 'Làm việc trên hệ thống',
          description: null,
          dueDays: 13,
          state: 'locked',
          requiredDone: 0,
          requiredTotal: 1,
          remainingToUnlock: 2,
          openingSoon: false,
          openedAt: null,
          dueAt: null,
          overdue: false,
          courses: [
            course(2, 'Quy trình quản lý thay đổi (Change Management)', {
              state: 'in_progress',
              progressPercent: 100,
            }),
            course(7, 'Phân hệ Thanh toán liên ngân hàng', {
              required: false,
              action: 'enroll',
            }),
          ],
        },
        {
          stageId: 4,
          name: 'Theo dõi vận hành',
          description: null,
          dueDays: null,
          state: 'locked',
          requiredDone: 0,
          requiredTotal: 1,
          remainingToUnlock: null,
          openingSoon: false,
          openedAt: null,
          dueAt: null,
          overdue: false,
          courses: [
            course(3, 'Vận hành cuối ngày (EOD/COB)', {
              action: null,
              blockedReason: 'awaiting_assignment',
            }),
          ],
        },
      ],
    },
  ],
  '000007': [
    {
      pathId: 1,
      name: 'Người mới: 30 ngày đầu',
      description: 'Những khóa cần học trong tháng đầu làm việc tại Ban.',
      audience: 'Cán bộ mới vào Ban',
      state: 'not_started',
      requiredDone: 0,
      requiredTotal: 1,
      nextCourseId: null,
      own: false,
      stages: [
        {
          stageId: 1,
          name: 'Làm quen với Ban',
          description: null,
          dueDays: 7,
          state: 'open',
          requiredDone: 0,
          requiredTotal: 1,
          remainingToUnlock: null,
          openingSoon: false,
          openedAt: null,
          dueAt: null,
          overdue: false,
          courses: [
            course(2, 'Quy trình quản lý thay đổi (Change Management)', {
              action: null,
              blockedReason: 'awaiting_assignment',
            }),
          ],
        },
      ],
    },
  ],
};
