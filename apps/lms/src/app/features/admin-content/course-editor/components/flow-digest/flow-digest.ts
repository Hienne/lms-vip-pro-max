import { Component, computed, input } from '@angular/core';
import type { FlowModel } from '@lms/contracts';
import { stepRouteShort } from '../../../../../shared/flow/flow-support';

/** What a Mô phỏng luồng holds, to read: the counts and the steps in order. */
@Component({
  selector: 'app-flow-digest',
  templateUrl: './flow-digest.html',
  styleUrl: './flow-digest.scss',
})
export class FlowDigest {
  readonly flow = input.required<FlowModel>();

  protected readonly rows = computed(() => {
    const flow = this.flow();
    return flow.steps.map((step) => ({
      id: step.id,
      title: step.title,
      route: stepRouteShort(flow, step),
    }));
  });
}
