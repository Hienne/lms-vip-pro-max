import type { Router, UrlTree } from '@angular/router';
import { z } from 'zod';

/** The navigation state a link to "Hồ sơ học tập" carries: the URL of its page, filters included. */
export interface ProfileLinkState {
  readonly from: string;
}

const StateSchema = z.object({
  from: z.string().regex(/^\/(reports(?=[/?]|$)|admin\/users\/[^/?]+$)/),
});

const REPORT = '/reports/progress?view=learners';

/**
 * Where the way back leads. The state lives in the history entry, so it survives a reload; a page
 * opened from a bookmark falls back to the learner view of the progress report.
 */
export function profileOrigin(router: Router): {
  readonly state: ProfileLinkState;
  readonly link: UrlTree;
  readonly label: string;
  /** False on the way back to a user page, which is no replacement for a link to the reports. */
  readonly isReport: boolean;
} {
  const parsed = StateSchema.safeParse(
    router.currentNavigation()?.extras.state ?? history.state,
  );
  const state = parsed.success ? parsed.data : { from: REPORT };
  const isReport = state.from.startsWith('/reports');
  return {
    state,
    isReport,
    link: router.parseUrl(state.from),
    label: isReport ? 'Về báo cáo' : 'Về trang người dùng',
  };
}
