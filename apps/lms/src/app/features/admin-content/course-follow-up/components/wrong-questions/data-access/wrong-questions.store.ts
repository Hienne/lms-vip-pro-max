import {
  computed,
  inject,
  Injectable,
  linkedSignal,
  signal,
} from '@angular/core';
import {
  courseFollowUpEndpoints,
  type FollowUpQuestion,
  type FollowUpQuestions,
} from '@lms/contracts';
import { serverData } from '../../../../../../core/data-access/server-data';
import { EndpointClient } from '../../../../../../core/http/endpoint-client';
import { SessionStore } from '../../../../../../core/session/session.store';
import { CourseFollowUpStore } from '../../../data-access/course-follow-up.store';

const STEP = 10;
/** The most rows one request may ask for. */
const MAX_ROWS = 100;

/** The questions of the course's quizzes people get wrong most. */
@Injectable()
export class WrongQuestionsStore {
  private readonly client = inject(EndpointClient);
  private readonly page = inject(CourseFollowUpStore);
  private readonly session = inject(SessionStore);

  private readonly state = {
    quizId: signal<number | undefined>(undefined),
    size: signal(STEP),
    /** Kept while more rows load. */
    shown: linkedSignal<
      FollowUpQuestions | undefined,
      FollowUpQuestions | undefined
    >({
      source: (): FollowUpQuestions | undefined => this.questionsData.value(),
      computation: (next, previous) => next ?? previous?.value,
    }),
  };

  private readonly questionsData = serverData(
    ({ courseId, ...query }: QuestionsRequest) =>
      this.client.call(courseFollowUpEndpoints.questions, {
        params: { courseId },
        query,
      }),
    {
      params: (): QuestionsRequest | undefined => {
        const courseId = this.page.courseId$();
        const quizId = this.state.quizId();
        return courseId === undefined
          ? undefined
          : {
              courseId,
              ...(quizId ? { quizId } : {}),
              page: 0,
              size: this.state.size(),
            };
      },
    },
  );

  // Selectors
  readonly loadError$ = this.questionsData.error;
  readonly isLoading$ = this.questionsData.isLoading;
  readonly result$ = this.state.shown.asReadonly();
  readonly quizId$ = this.state.quizId.asReadonly();
  readonly rows$ = computed(() =>
    (this.result$()?.questions.items ?? []).map((question) => ({
      ...question,
      id: `${question.questionId}-${question.questionVersion}`,
      bankLink: this.bankLink(question),
    })),
  );
  readonly hasMore$ = computed(
    () =>
      this.rows$().length < (this.result$()?.questions.totalElements ?? 0) &&
      this.state.size() < MAX_ROWS,
  );

  // Setters
  private setQuizId(id: number | undefined): void {
    this.state.quizId.set(id);
  }

  private setSize(size: number): void {
    this.state.size.set(size);
  }

  // Commands
  filterQuiz(value: string): void {
    this.setSize(STEP);
    this.setQuizId(Number(value) || undefined);
  }

  showMore(): void {
    this.setSize(Math.min(this.state.size() + STEP, MAX_ROWS));
  }

  retry(): void {
    this.questionsData.reload();
  }

  /** The bank's list searched for this question; null when it is gone or the caller has no bank. */
  private bankLink({
    inBank,
    bankProgramId,
    code,
  }: FollowUpQuestion): Record<string, string> | null {
    return inBank &&
      bankProgramId &&
      code &&
      this.session.menus$().includes('QUESTION_BANK')
      ? { programId: `${bankProgramId}`, q: code }
      : null;
  }
}

interface QuestionsRequest {
  readonly courseId: number;
  readonly quizId?: number;
  readonly page: number;
  readonly size: number;
}
