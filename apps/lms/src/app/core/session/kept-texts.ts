import { inject, Injectable } from '@angular/core';
import { LOCAL_STORAGE } from '../storage/local-storage';

const PREFIX = 'lms.keptText:';
/** Text nobody came back for within this time is dropped. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** What somebody typed in a live text that the server does not have yet. */
export interface KeptText {
  /** One open text of one page: two tabs never write over each other. */
  readonly id: string;
  readonly courseId: number;
  readonly block: number;
  readonly lessonTitle: string;
  /** The live text the change belongs to; it cannot be merged into another one. */
  readonly documentId: string;
  /** The Yjs change, base64. */
  readonly change: string;
  /** The whole text, for when there is nothing left to merge the change into. */
  readonly html: string;
  readonly keptAt: number;
}

/**
 * Typed text that must survive a closed tab: it stays in this browser until the server has it.
 * Every key carries the user, so another person on the same browser never gets to see it, and
 * signing out removes it.
 */
@Injectable({ providedIn: 'root' })
export class KeptTexts {
  private readonly storage = inject(LOCAL_STORAGE);

  private readonly indexKey = (userId: string) => PREFIX + userId;
  private readonly textKey = (userId: string, id: string) =>
    `${PREFIX}${userId}:${id}`;

  private ids(userId: string): readonly string[] {
    try {
      const ids: unknown = JSON.parse(
        this.storage?.getItem(this.indexKey(userId)) ?? '[]',
      );
      return Array.isArray(ids) ? ids.map(String) : [];
    } catch {
      return [];
    }
  }

  /** False when the browser cannot keep it: storage is full, closed or missing. */
  keep(userId: string, text: KeptText): boolean {
    const { storage } = this;
    if (!storage) return false;
    try {
      storage.setItem(this.textKey(userId, text.id), JSON.stringify(text));
      const ids = this.ids(userId);
      if (!ids.includes(text.id))
        storage.setItem(
          this.indexKey(userId),
          JSON.stringify([...ids, text.id]),
        );
      return true;
    } catch {
      return false;
    }
  }

  /** What this user left behind in a course. */
  of(userId: string, courseId: number, now = Date.now()): readonly KeptText[] {
    return this.ids(userId).flatMap((id) => {
      const text = this.read(userId, id);
      if (!text || now - text.keptAt > MAX_AGE_MS) {
        this.drop(userId, id);
        return [];
      }
      return text.courseId === courseId ? [text] : [];
    });
  }

  private read(userId: string, id: string): KeptText | null {
    try {
      return JSON.parse(
        this.storage?.getItem(this.textKey(userId, id)) ?? 'null',
      ) as KeptText | null;
    } catch {
      return null;
    }
  }

  /** Removes a text; with `keptAt`, only while nobody has written a newer one under the same id. */
  drop(userId: string, id: string, keptAt?: number): void {
    if (keptAt !== undefined && this.read(userId, id)?.keptAt !== keptAt)
      return;
    try {
      this.storage?.removeItem(this.textKey(userId, id));
      this.storage?.setItem(
        this.indexKey(userId),
        JSON.stringify(this.ids(userId).filter((other) => other !== id)),
      );
    } catch {
      // Closed storage holds nothing to remove.
    }
  }

  /** Signing out: nothing of this user stays in the browser. */
  clear(userId: string): void {
    for (const id of this.ids(userId)) this.drop(userId, id);
    try {
      this.storage?.removeItem(this.indexKey(userId));
    } catch {
      // As above.
    }
  }
}
