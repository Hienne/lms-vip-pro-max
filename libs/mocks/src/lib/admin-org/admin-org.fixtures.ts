import type { Role } from '@lms/contracts';
import { refusal } from '../error-envelopes';
import { SEED_FUNCTIONS, SEED_GRANTS, SEED_ROLES } from '../backend/seed';

// The mock-only admin data: the role editor.
// Ported from lms-mockup/src/api/admin.js and re-keyed to the backend seed: the roles are the
// backend's five, whose screens are its `role_functions`, plus one custom role to edit.

const codeOf = (functionId: number): string => {
  const found = SEED_FUNCTIONS.find((f) => f.id === functionId);
  if (!found) throw new Error(`No seed function ${functionId}`);
  return found.code;
};

/** The mock server refuses to edit the administrator roles. */
const LOCKED_ROLES = ['SUPER_ADMIN', 'ADMIN'];

export const roleFixtures: readonly Role[] = [
  ...SEED_ROLES.map((role) => ({
    id: role.code.toLowerCase(),
    name: role.name,
    description: role.description,
    system: true,
    menus: role.functionIds.map(codeOf) as Role['menus'],
    locked: LOCKED_ROLES.includes(role.code),
    userCount: new Set(
      SEED_GRANTS.filter((g) => g.roleId === role.roleId).map((g) => g.userId),
    ).size,
  })),
  {
    id: 'content-lead',
    name: 'Chuyên viên nội dung',
    description: 'Quản lý khóa học và câu hỏi, xem báo cáo.',
    system: false,
    menus: ['PROFILE', 'COURSE_MANAGEMENT', 'QUESTION_BANK', 'REPORTING'],
    locked: false,
    userCount: 0,
  },
];

export const saveRoleRejected = refusal(
  'Không lưu được vai trò',
  'Tên vai trò đã tồn tại.',
);
export const systemRoleLocked = refusal(
  'Vai trò bị khóa',
  'Vai trò hệ thống này bị khóa, không thể sửa.',
);
export const deleteRoleNotPermitted = refusal(
  'Không xóa được vai trò',
  'Không thể xóa vai trò hệ thống.',
);
export const deleteRoleRejected = refusal(
  'Không xóa được vai trò',
  'Vai trò đang được gán cho người dùng — hãy chuyển họ sang vai trò khác trước.',
);
export const roleMissing = refusal(
  'Không tìm thấy vai trò',
  'Vai trò không tồn tại.',
);
