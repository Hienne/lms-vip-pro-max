import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import type { FlowModel, Roleplay } from '@lms/contracts';
import { Alert, Button, Card, DrawerOutlet, Icon } from '@lms/ui';
import { FlowPlayer } from '../../../../../shared/flow/flow-player/flow-player';
import { FlowDigest } from '../flow-digest/flow-digest';
import { RoleplayPreview } from '../roleplay-editor/roleplay-preview';
import { RoleplayResults } from '../roleplay-editor/roleplay-results';
import { FlowMarkStore } from './data-access/flow-mark.store';

/**
 * A Mô phỏng luồng and its Kịch bản in the lesson form: to read until the author asks to edit it,
 * because one person at a time does. The editors are the projected content; the host renders them
 * while `editable()`.
 */
@Component({
  selector: 'app-flow-part',
  imports: [
    Alert,
    Button,
    Card,
    DrawerOutlet,
    FlowDigest,
    FlowPlayer,
    Icon,
    RoleplayPreview,
    RoleplayResults,
  ],
  providers: [FlowMarkStore],
  templateUrl: './flow-part.html',
  styleUrl: './flow-part.scss',
  host: { '(input)': 'mark.touch()' },
})
export class FlowPart {
  readonly flow = input.required<FlowModel>();
  readonly roleplay = input.required<Roleplay | null>();
  /** The stored block; none on a block that was just added. */
  readonly blockId = input<number>();
  /** The course whose results to show; none when there are none to see. */
  readonly courseId = input<number>();

  protected readonly mark = inject(FlowMarkStore);
  protected readonly previewing = signal(false);
  readonly editable = this.mark.editable$;

  protected readonly role = computed(() => {
    const id = this.roleplay()?.role;
    return this.flow().objects.find((object) => object.id === id)?.name;
  });

  constructor() {
    this.mark.follow(this.blockId);
    effect(() => {
      this.flow();
      this.roleplay();
      untracked(() => this.mark.touch());
    });
  }
}
