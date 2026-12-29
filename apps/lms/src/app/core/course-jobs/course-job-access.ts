import { computed, inject, Injectable } from '@angular/core';
import { SessionStore } from '../session/session.store';

/** The roles the server lets start a course generation (its job API). */
const COURSE_MANAGER_ROLES: readonly string[] = [
  'INSTRUCTOR',
  'ADMIN',
  'SUPER_ADMIN',
];

/**
 * Shows the retired "Tạo bằng AI" jobs in the course editor and the owl. Off: no job can be started
 * any more (courses are drafted with a Trợ lý ngoài), and nobody waits for the ones queued before.
 */
export const AI_COURSE_JOBS_ENABLED = false;

/**
 * Whether the signed-in user follows AI course jobs. It only decides what to show: the server
 * refuses everyone else.
 */
@Injectable({ providedIn: 'root' })
export class CourseJobAccess {
  private readonly session = inject(SessionStore);

  private readonly roles = computed(() =>
    (this.session.user$()?.grants ?? []).map((grant) => grant.roleCode),
  );

  /** An instructor or an admin. */
  readonly canGenerate$ = computed(
    () =>
      AI_COURSE_JOBS_ENABLED &&
      this.roles().some((role) => COURSE_MANAGER_ROLES.includes(role)),
  );
}
