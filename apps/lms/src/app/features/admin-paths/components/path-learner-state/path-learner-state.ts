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

/** The open stage is done and the server opens the next one within minutes. */
const OPENING_SOON: StateView = {
  label: 'Sắp mở chặng tiếp',
  icon: 'play',
  tone: 'info',
};

/** What one person has to do with the path; a late follower reads "Quá hạn", one between two stages "Sắp mở chặng tiếp". */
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
  readonly openingSoon = input(false, { transform: booleanAttribute });

  protected readonly view = computed(() => {
    if (this.overdue()) return OVERDUE;
    return this.openingSoon() ? OPENING_SOON : LEARNER_STATE_VIEW[this.state()];
  });
}
