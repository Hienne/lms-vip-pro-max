import { booleanAttribute, Component, computed, input } from '@angular/core';
import type { PathLearnerState as State } from '@lms/contracts';
import { Badge, Icon, type BadgeTone, type IconName } from '@lms/ui';

interface StateView {
  readonly label: string;
  readonly icon: IconName;
  readonly tone: BadgeTone;
}

export const LEARNER_STATE_VIEW: Readonly<Record<State, StateView>> = {
  active: { label: 'Đang theo', icon: 'play', tone: 'info' },
  completed: { label: 'Đã xong', icon: 'circle-check', tone: 'success' },
  withdrawn: { label: 'Đã thu hồi', icon: 'rotate-ccw', tone: 'neutral' },
  left: { label: 'Đã rời nhóm', icon: 'log-out', tone: 'neutral' },
  existing: { label: 'Có mặt từ trước', icon: 'user', tone: 'neutral' },
};

const OVERDUE: StateView = { label: 'Quá hạn', icon: 'clock', tone: 'danger' };

/** What one person has to do with the path; a late follower reads "Quá hạn". */
@Component({
  selector: 'app-path-learner-state',
  imports: [Badge, Icon],
  template: `<span uiBadge [tone]="view().tone"
    ><ui-icon [name]="view().icon" size="sm" />{{ view().label }}</span
  >`,
})
export class PathLearnerState {
  readonly state = input.required<State>();
  readonly overdue = input(false, { transform: booleanAttribute });

  protected readonly view = computed(() =>
    this.overdue() ? OVERDUE : LEARNER_STATE_VIEW[this.state()],
  );
}
