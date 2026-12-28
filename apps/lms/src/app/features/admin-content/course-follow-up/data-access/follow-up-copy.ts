import type { FollowUpResultCode, FollowUpState } from '@lms/contracts';
import type { StatusView } from '../../../../shared/status/status-view';

/** One badge per row: the state the server chose. */
export const STATE_VIEW: Readonly<Record<FollowUpState, StatusView>> = {
  overdue: { label: 'Quá hạn', icon: 'clock', tone: 'danger' },
  slow: { label: 'Chậm', icon: 'circle-pause', tone: 'warning' },
  not_started: { label: 'Chưa học', icon: 'minus', tone: 'neutral' },
  not_open: { label: 'Chưa mở', icon: 'lock', tone: 'neutral' },
  in_progress: { label: 'Đang học', icon: 'play', tone: 'info' },
  completed: { label: 'Đã hoàn thành', icon: 'circle-check', tone: 'success' },
};

type Refusal = Exclude<FollowUpResultCode, 'DONE'>;

/** Why nothing happened, in a table cell or a menu item. */
export const SHORT_REASON: Readonly<Record<Refusal, string>> = {
  ALREADY_REMINDED_TODAY: 'Đã nhắc hôm nay',
  COMPLETED: 'Đã hoàn thành',
  NO_OBLIGATION: 'Không được giao',
  NO_DUE_DATE: 'Không có hạn',
  NOT_OPEN_YET: 'Chưa đến ngày mở',
  MANAGED_BY_PATH: 'Hạn thuộc lộ trình',
  NOT_ALLOWED: 'Người khác giao',
  NOT_LATER: 'Hạn mới không muộn hơn',
  CHANGED: 'Hạn vừa thay đổi',
  NOT_A_LEARNER: 'Không còn học khóa này',
};

/** The same reasons as full sentences, in the list of results. */
export const LONG_REASON: Readonly<Record<Refusal, string>> = {
  ALREADY_REMINDED_TODAY: 'Đã được nhắc hôm nay. Mỗi ngày nhắc một lần.',
  COMPLETED: 'Đã hoàn thành khóa học.',
  NO_OBLIGATION: 'Tự đăng ký hoặc đã được thu hồi, nên không có hạn.',
  NO_DUE_DATE: 'Lượt giao không đặt hạn.',
  NOT_OPEN_YET: 'Chưa đến ngày bắt đầu học.',
  MANAGED_BY_PATH:
    'Hạn này thuộc lộ trình của Nhóm. Trưởng nhóm đổi hạn trong lộ trình.',
  NOT_ALLOWED: 'Hạn do người khác đặt. Hãy nhờ người giao gia hạn.',
  NOT_LATER: 'Hạn mới phải muộn hơn hạn hiện tại của người này.',
  CHANGED: 'Hạn vừa thay đổi. Xem lại hạn mới trong danh sách rồi thử lại.',
  NOT_A_LEARNER: 'Không còn trong danh sách học viên của khóa.',
};
