import { Component, effect, inject, input, untracked } from '@angular/core';
import type { FlowModel, Roleplay } from '@lms/contracts';
import { ErrorState, Skeleton, Table, TablePrimary, TableWrap } from '@lms/ui';
import { RoleplayResultsStore } from './data-access/roleplay-results.store';

/** How the learners of the course did in a Kịch bản, per decision: totals only, never a name. */
@Component({
  selector: 'app-roleplay-results',
  imports: [ErrorState, Skeleton, Table, TablePrimary, TableWrap],
  providers: [RoleplayResultsStore],
  templateUrl: './roleplay-results.html',
  styleUrl: './roleplay-results.scss',
})
export class RoleplayResults {
  readonly courseId = input.required<number>();
  readonly flow = input.required<FlowModel>();
  readonly roleplay = input.required<Roleplay>();

  protected readonly store = inject(RoleplayResultsStore);

  constructor() {
    effect(() => {
      const subject = {
        courseId: this.courseId(),
        flow: this.flow(),
        roleplay: this.roleplay(),
      };
      untracked(() => this.store.setSubject(subject));
    });
  }
}
