import {
  Component,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import { ROLEPLAY_LIMITS, type FlowModel, type Roleplay } from '@lms/contracts';
import {
  Alert,
  Button,
  DrawerOutlet,
  Field,
  Icon,
  IconButton,
  Input,
  SectionCard,
  Select,
  Switch,
  Textarea,
} from '@lms/ui';
import { RoleplayEditorStore } from './data-access/roleplay-editor.store';
import { RoleplayPreview } from './roleplay-preview';
import { RoleplayResults } from './roleplay-results';

/**
 * The "Nhập vai" part of a Mô phỏng luồng block in the lesson form: turn it on, pick the Vai, write
 * the context and the Quyết định của Vai. Plain fields only, so it works by keyboard and below the
 * 3D editor's minimum width. An unfinished Kịch bản can be saved; what it misses is listed here.
 */
@Component({
  selector: 'app-roleplay-editor',
  imports: [
    Alert,
    Button,
    DrawerOutlet,
    Field,
    Icon,
    IconButton,
    Input,
    RoleplayPreview,
    RoleplayResults,
    SectionCard,
    Select,
    Switch,
    Textarea,
  ],
  providers: [RoleplayEditorStore],
  templateUrl: './roleplay-editor.html',
  styleUrl: './roleplay-editor.scss',
})
export class RoleplayEditor {
  readonly flow = input.required<FlowModel>();
  readonly roleplay = input.required<Roleplay | null>();
  readonly roleplayChange = output<Roleplay | null>();
  /** The block is done only when the learner has finished the run. */
  readonly mustFinish = input.required<boolean>();
  readonly mustFinishChange = output<boolean>();
  /** The saved course whose results to show; none on a new course. */
  readonly courseId = input<number>();

  protected readonly store = inject(RoleplayEditorStore);
  protected readonly limits = ROLEPLAY_LIMITS;

  constructor() {
    // The lesson form's values come in; the store's edits go back out.
    effect(() => {
      const flow = this.flow();
      untracked(() => this.store.setFlow(flow));
    });
    effect(() => {
      const roleplay = this.roleplay();
      untracked(() => this.store.load(roleplay));
    });
    effect(() => {
      const roleplay = this.store.roleplay$();
      untracked(() => {
        if (roleplay !== this.roleplay()) this.roleplayChange.emit(roleplay);
      });
    });
  }

  protected known(id: string | null): boolean {
    return id === null || this.flow().objects.some((o) => o.id === id);
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
