import { Component, computed, input } from '@angular/core';
import type { FollowUpState as State } from '@lms/contracts';
import { Badge, Icon } from '@lms/ui';
import { STATE_VIEW } from '../../data-access/follow-up-copy';

/** The one badge of a learner's row. */
@Component({
  selector: 'app-follow-up-state',
  imports: [Badge, Icon],
  template: `<span uiBadge [tone]="view().tone"
    ><ui-icon [name]="view().icon ?? 'minus'" size="sm" />{{
      view().label
    }}</span
  >`,
})
export class FollowUpState {
  readonly state = input.required<State>();

  protected readonly view = computed(() => STATE_VIEW[this.state()]);
}
