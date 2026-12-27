import { Component, computed, inject, signal } from '@angular/core';
import { form, FormRoot, validate } from '@angular/forms/signals';
import { PATH_LIMITS } from '@lms/contracts';
import {
  Alert,
  Checkbox,
  Empty,
  ErrorState,
  Pagination,
  Search,
  Skeleton,
} from '@lms/ui';
import { LEARNER_STATE_VIEW } from '../../../components/path-learner-state/path-learner-state';
import { PathLearnersStore } from '../../data-access/learners.store';
import {
  CANDIDATES_PAGE_SIZE,
  CandidatesStore,
} from './data-access/candidates.store';

/** Ticks people of the Nhóm to give the path to; the choice is kept across searches and pages. */
@Component({
  selector: 'app-give-path-form',
  imports: [
    Alert,
    Checkbox,
    Empty,
    ErrorState,
    FormRoot,
    Pagination,
    Search,
    Skeleton,
  ],
  providers: [CandidatesStore],
  templateUrl: './give-path-form.html',
  styleUrl: './give-path-form.scss',
})
export class GivePathForm {
  protected readonly learners = inject(PathLearnersStore);
  protected readonly store = inject(CandidatesStore);
  protected readonly pageSize = CANDIDATES_PAGE_SIZE;
  protected readonly stateView = LEARNER_STATE_VIEW;

  private readonly model = signal<{ userIds: string[] }>({ userIds: [] });
  protected readonly giveForm = form(
    this.model,
    (path) => {
      validate(path.userIds, ({ value }) => {
        const chosen = value().length;
        if (chosen === 0) {
          return { kind: 'required', message: 'Chọn ít nhất một người.' };
        }
        return chosen > PATH_LIMITS.givenLearners
          ? {
              kind: 'max',
              message: `Mỗi lần giao tối đa ${PATH_LIMITS.givenLearners} người.`,
            }
          : null;
      });
    },
    {
      submission: {
        action: async () => this.learners.give(this.model().userIds),
      },
    },
  );

  protected readonly chosen = computed(() => new Set(this.model().userIds));
  protected readonly problem = computed(() => {
    const field = this.giveForm.userIds();
    return field.touched() ? field.errors()[0]?.message : undefined;
  });

  protected toggle(userId: string, checked: boolean): void {
    this.model.update(({ userIds }) => ({
      userIds: checked
        ? [...userIds, userId]
        : userIds.filter((id) => id !== userId),
    }));
  }
}
