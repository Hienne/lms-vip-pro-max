import {
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { COURSE_LIMITS } from '@lms/contracts';
import { Button, Card, Icon, Textarea } from '@lms/ui';
import { lessonEditorHtml } from '../../../../../shared/content/markdown/lesson-html';

const TOO_LONG = `Tệp Markdown tối đa ${COURSE_LIMITS.body} ký tự.`;

/** Markdown typed or read from a file, shown as it will look, then handed over as HTML. */
@Component({
  selector: 'app-markdown-import',
  imports: [Button, Card, Icon, Textarea],
  templateUrl: './markdown-import.html',
})
export class MarkdownImport {
  readonly disabled = input(false);
  /** Characters the body can still take. */
  readonly room = input.required<number>();
  readonly inserted = output<string>();
  readonly cancelled = output<void>();

  protected readonly limit = COURSE_LIMITS.body;
  protected readonly text = signal('');
  protected readonly error = signal('');
  protected readonly html = computed(() =>
    lessonEditorHtml(this.text(), 'markdown', this.document),
  );
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  protected changed(text: string): void {
    this.text.set(text);
    this.error.set('');
  }

  protected async picked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > COURSE_LIMITS.body * 4) {
      this.error.set(TOO_LONG);
      return;
    }
    let text: string | undefined;
    try {
      text = await file.text();
    } catch {
      // Told below.
    }
    if (this.destroyRef.destroyed) return;
    if (text === undefined)
      this.error.set('Không đọc được tệp Markdown. Hãy chọn lại tệp.');
    else if (text.length > COURSE_LIMITS.body) this.error.set(TOO_LONG);
    else this.changed(text);
  }

  protected insert(): void {
    const html = this.html();
    if (this.disabled() || !this.text().trim()) return;
    if (html.length > this.room())
      this.error.set(
        `Nội dung sau khi chèn vượt giới hạn ${COURSE_LIMITS.body} ký tự.`,
      );
    else this.inserted.emit(html);
  }
}
