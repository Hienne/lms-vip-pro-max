import { computed, inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  learnerProfileEndpoints as api,
  type AccountStatus,
} from '@lms/contracts';
import { map } from 'rxjs';
import { serverData } from '../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../core/http/endpoint-client';
import { ProfileAttemptsStore } from './profile-attempts.store';
import {
  ProfileCoursesStore,
  type CourseFilter,
} from './profile-courses.store';
import { profileOrigin } from '../../data-access/profile-origin';

/** An account that cannot sign in any more says so next to the name; an active one says nothing. */
const ACCOUNT_NOTE: Record<AccountStatus, string | null> = {
  active: null,
  locked: 'Tài khoản đã khóa',
  inactive: 'Tài khoản ngừng hoạt động',
};

/**
 * "Hồ sơ học tập" of one person. The server decides who may open it, from the person's present unit
 * and Nhóm, on every request; it answers the same for an unknown code and for someone out of scope.
 */
@Injectable()
export class LearnerProfileStore {
  private readonly client = inject(EndpointClient);
  private readonly route = inject(ActivatedRoute);
  private readonly courses = inject(ProfileCoursesStore);
  private readonly attempts = inject(ProfileAttemptsStore);

  private readonly userId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('userId') ?? '')),
    { requireSync: true },
  );

  private readonly profileData = serverData(
    (userId: string) => this.client.call(api.overview, { params: { userId } }),
    { params: () => this.userId() },
  );

  /** The report, with its filters, or the user page the reader came from. */
  readonly origin = profileOrigin(inject(Router));

  readonly profile$ = this.profileData.value;
  /** Each figure is the number of rows its filter lists, so pressing it shows them. */
  readonly figures$ = computed(
    (): readonly { label: string; value: number; filter: CourseFilter }[] => {
      const counts = this.profile$()?.counts;
      return counts
        ? [
            { label: 'Khóa học', value: counts.courses, filter: 'all' },
            {
              label: 'Đã hoàn thành',
              value: counts.completed,
              filter: 'completed',
            },
            {
              label: 'Đang học',
              value: counts.inProgress,
              filter: 'in_progress',
            },
            {
              label: 'Chưa học',
              value: counts.notStarted,
              filter: 'not_started',
            },
            { label: 'Quá hạn', value: counts.overdue, filter: 'overdue' },
          ]
        : [];
    },
  );
  /** Undefined when the person follows no Lộ trình học: the part is then left out. */
  readonly paths$ = computed(() => {
    const paths = this.profile$()?.paths;
    return paths?.length ? paths : undefined;
  });
  readonly isLoading$ = this.profileData.isLoading;
  readonly error$ = this.profileData.error;
  /** Every part is refused on its own, so a person who moves while the page is open closes all of it. */
  private readonly errors = computed(() => [
    this.error$(),
    this.courses.error$(),
    this.attempts.error$(),
  ]);
  readonly isForbidden$ = computed(() =>
    this.errors().some((error) => error?.kind === 'forbidden'),
  );
  readonly isNotFound$ = computed(() =>
    this.errors().some((error) => error?.messageCode === 'LEARNING-NOT_FOUND'),
  );
  /** Staff code, unit, Nhóm and the account note, without the ones the person does not have. */
  readonly identity$ = computed(() => {
    const person = this.profile$();
    return person
      ? [
          person.userId,
          person.orgName,
          person.teamName,
          ACCOUNT_NOTE[person.accountStatus],
        ]
          .filter(Boolean)
          .join(' · ')
      : '';
  });

  retry(): void {
    this.profileData.reload();
  }
}
