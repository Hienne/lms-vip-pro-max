import { Component, computed, input, output } from '@angular/core';
import { Alert, AlertAction, Button, FmtDatetimePipe } from '@lms/ui';
import type { RefusedSave } from '../../data-access/course-editor.store';
import type { KeptVersion } from '../../kept-version';

/**
 * Somebody else saved, or published, the draft before the author did. Says who and when, and offers
 * the ways on; the page carries them out. Nothing is lost before the author chooses.
 */
@Component({
  selector: 'app-refused-save',
  imports: [Alert, AlertAction, Button, FmtDatetimePipe],
  templateUrl: './refused-save.html',
  styleUrl: './refused-save.scss',
})
export class RefusedSaveNotice {
  readonly refused = input.required<RefusedSave>();
  /** The author's version: what the form holds, or what was set aside to look at the newer one. */
  readonly version = input.required<KeptVersion>();
  /** The course has a draft to add lessons to; false once this one was published. */
  readonly hasDraft = input.required<boolean>();
  readonly busy = input(false);

  readonly viewLatest = output();
  readonly keepMine = output();
  readonly openDraft = output();
  readonly discardMine = output();

  protected readonly by = computed(() => this.refused().by ?? 'Người khác');
  protected readonly heading = computed(() => {
    const { part, published } = this.refused();
    if (published) return `${this.by()} đã xuất bản bản nháp này`;
    if (part === 'draft') return `${this.by()} đã lưu bản nháp này trước bạn`;
    if (part === 'structure')
      return `${this.by()} đã đổi chương, bài hoặc thông tin khóa học trước bạn`;
    return `${this.by()} đã lưu bài “${this.changedTitles()}” trước bạn`;
  });
  protected readonly changedTitles = computed(() => {
    const { value, lessons } = this.version();
    const changed = new Set(lessons);
    return value.chapters
      .flatMap((chapter) => chapter.lessons)
      .filter((lesson) => changed.has(lesson.key))
      .map((lesson) => lesson.title.trim() || 'Bài chưa đặt tên')
      .join(', ');
  });
  protected readonly others = computed(() => this.version().others.join(', '));
}
