import { InjectionToken } from '@angular/core';
import type { RoleplayAnswer, RoleplayAnswerBody } from '@lms/contracts';
import type { Observable } from 'rxjs';

/**
 * Who says whether an action is right. The learner's asks the server, which alone holds the answer
 * key; the author's preview grades from the Kịch bản being written and stores nothing.
 */
export interface RoleplayGrader {
  answer(body: RoleplayAnswerBody): Observable<RoleplayAnswer>;
}

export const ROLEPLAY_GRADER = new InjectionToken<RoleplayGrader>(
  'ROLEPLAY_GRADER',
);
