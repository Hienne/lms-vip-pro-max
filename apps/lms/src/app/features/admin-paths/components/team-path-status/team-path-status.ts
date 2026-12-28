import { Component, computed, input } from '@angular/core';
import type { TeamPathStatus as Status } from '@lms/contracts';
import { Badge, Icon, type BadgeTone, type IconName } from '@lms/ui';

const VIEW: Readonly<
  Record<
    Status | 'none',
    {
      readonly label: string;
      readonly icon: IconName;
      readonly tone: BadgeTone;
    }
  >
> = {
  none: { label: 'Chưa có', icon: 'minus', tone: 'neutral' },
  draft: { label: 'Nháp', icon: 'pen-line', tone: 'neutral' },
  published: { label: 'Đang dùng', icon: 'circle-check', tone: 'success' },
  archived: { label: 'Ngừng dùng', icon: 'archive', tone: 'neutral' },
};

/** The state of a Nhóm's path; null is a Nhóm without one. */
@Component({
  selector: 'app-team-path-status',
  imports: [Badge, Icon],
  template: `<span uiBadge [tone]="view().tone"
    ><ui-icon [name]="view().icon" size="sm" />{{ view().label }}</span
  >`,
})
export class TeamPathStatus {
  readonly status = input.required<Status | null>();

  protected readonly view = computed(() => VIEW[this.status() ?? 'none']);
}
