import { Dialog } from '@angular/cdk/dialog';
import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { editingEndpoints, type CourseCollaborator } from '@lms/contracts';
import { confirm } from '@lms/ui';
import { filter } from 'rxjs';
import { invalidation } from '../../../../../../core/data-access/invalidation';
import { serverData } from '../../../../../../core/data-access/server-data';
import { serverMutation } from '../../../../../../core/data-access/server-mutation';
import { EndpointClient } from '../../../../../../core/http/endpoint-client';
import { CourseEditorStore } from '../../../data-access/course-editor.store';

/**
 * The people invited to write the open course. Who manages it invites and removes; the invited see
 * each other and may leave.
 */
@Injectable()
export class CourseCollaboratorsStore {
  private readonly client = inject(EndpointClient);
  private readonly editor = inject(CourseEditorStore);
  private readonly dialog = inject(Dialog);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changes = invalidation();
  private readonly state = { query: signal('') };

  private readonly people = serverData(
    (courseId: number) =>
      this.client.call(editingEndpoints.collaborators, {
        params: { courseId },
      }),
    { params: () => this.editor.courseId$(), reloadOn: this.changes },
  );

  private readonly found = serverData(
    ({ courseId, q }: { courseId: number; q: string }) =>
      this.client.call(editingEndpoints.collaboratorCandidates, {
        params: { courseId },
        query: q ? { q } : {},
      }),
    {
      params: () => {
        const courseId = this.editor.courseId$();
        return courseId && this.manages$()
          ? { courseId, q: this.state.query() }
          : undefined;
      },
      reloadOn: this.changes,
    },
  );

  private readonly inviting = serverMutation(
    ({ userId }: { userId: string; name: string }) =>
      this.client.call(editingEndpoints.inviteCollaborator, {
        params: { courseId: this.editor.courseId$() as number },
        body: { userId },
      }),
    {
      errors: 'toast',
      success: ({ name }) => `Đã mời ${name} cùng soạn`,
      invalidates: this.changes,
    },
  );

  private readonly removing = serverMutation(
    ({ userId }: { userId: string; name: string }) => this.remove(userId),
    {
      errors: 'toast',
      success: ({ name }) => `Đã gỡ ${name}`,
      invalidates: this.changes,
    },
  );

  private readonly leaving = serverMutation(
    (userId: string) => this.remove(userId),
    {
      errors: 'toast',
      success: () => 'Bạn đã rời khóa học',
      onSuccess: () => void this.router.navigate(['/admin/courses']),
    },
  );

  readonly manages$ = this.editor.manages$;
  readonly people$ = computed(() => this.people.value() ?? []);
  readonly isLoading$ = this.people.isLoading;
  readonly loadError$ = this.people.error;
  readonly query$ = this.state.query.asReadonly();
  readonly candidates$ = computed(() => this.found.value() ?? []);
  readonly isSearching$ = this.found.isLoading;
  readonly searchError$ = this.found.error;
  readonly isBusy$ = computed(
    () =>
      this.inviting.isPending() ||
      this.removing.isPending() ||
      this.leaving.isPending(),
  );

  retryLoad(): void {
    this.people.reload();
  }

  retrySearch(): void {
    this.found.reload();
  }

  search(query: string): void {
    this.state.query.set(query.trim().slice(0, 100));
  }

  invite(userId: string, name: string): void {
    this.inviting.run({ userId, name });
  }

  askToRemove({ userId, fullName: name }: CourseCollaborator): void {
    this.ask(
      `Gỡ ${name}?`,
      `${name} không sửa được khóa học này nữa. Phần ${name} đã lưu vẫn còn.`,
      'Gỡ',
    ).subscribe(() => this.removing.run({ userId, name }));
  }

  askToLeave({ userId }: CourseCollaborator): void {
    this.ask(
      'Rời khóa học này?',
      'Bạn không sửa được khóa học này nữa, trừ khi được mời lại. Phần bạn đã lưu vẫn còn; thay đổi chưa lưu sẽ mất.',
      'Rời khóa học',
    ).subscribe(() => this.leaving.run(userId));
  }

  private remove(userId: string) {
    return this.client.call(editingEndpoints.removeCollaborator, {
      params: { courseId: this.editor.courseId$() as number, userId },
    });
  }

  private ask(title: string, message: string, confirmLabel: string) {
    return confirm(this.dialog, {
      title,
      message,
      confirmLabel,
      tone: 'danger',
    }).pipe(filter(Boolean), takeUntilDestroyed(this.destroyRef));
  }
}
