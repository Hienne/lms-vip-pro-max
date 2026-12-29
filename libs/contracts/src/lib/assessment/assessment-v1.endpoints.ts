import { z } from 'zod';
import {
  CourseDetailSchema,
  CreateCourseCommandSchema,
  SaveDraftCommandSchema,
} from '../course/course.schema';
import { defineEndpoint } from '../http/endpoint';
import { PageQuerySchema, PageSchema } from '../http/page';
import { XLSX_MIME_TYPE } from '../organization/organization.schema';
import {
  QuizSummaryPageSchema,
  QuizSummaryQuerySchema,
  AssessmentItemStatusV1Schema,
  AssessmentVersionQuerySchema,
  CompetencyV1Schema,
  QuestionSummaryV1Schema,
  QuestionDetailV1Schema,
  QuestionQueryV1Schema,
  QuestionRequestV1Schema,
  QuestionImportCommandSchema,
  QuestionImportQuerySchema,
  QuestionImportResultSchema,
  QuizRequestV1Schema,
  QuizDetailV1Schema,
  QuizPoolRequestV1Schema,
  ExhaustedLearnerSchema,
  QuizAttemptGrantRequestSchema,
  QuizAttemptGrantSchema,
} from './assessment-v1.schema';

export const CompetencyCommandSchema = z.object({
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(255),
  description: z.string().max(4000).nullable(),
  parentId: z.number().int().positive().nullable(),
  sortNo: z.number().int().nonnegative(),
  status: AssessmentItemStatusV1Schema,
});

/** The backend's quiz authoring endpoints the app calls (/api/v1/quizzes). */
export const CourseExamCommandSchema = z.object({
  courseId: z.number().int().positive().optional(),
  revisionId: z.number().int().positive().optional(),
  course: CreateCourseCommandSchema.optional(),
  draft: SaveDraftCommandSchema.optional(),
  quizId: z.number().int().positive().optional(),
  expectedQuizVersion: z.number().int().nonnegative().optional(),
  quiz: QuizRequestV1Schema.omit({ courseId: true }).extend({
    courseId: z.number().int().positive().optional(),
  }),
  pool: QuizPoolRequestV1Schema,
  lessonTarget: z
    .object({
      chapter: z.number().int().nonnegative(),
      lesson: z.number().int().nonnegative(),
    })
    .optional(),
});
export type CourseExamCommand = z.infer<typeof CourseExamCommandSchema>;

/**
 * Saves one exam of a draft and links it: `lessonId` names the quiz lesson it belongs to, none is
 * the final exam. `quizId` is a draft quiz to change; without it a new one is made.
 * `replacedQuizId` is the quiz the page sees at that place: another one there is a conflict.
 */
export const DraftExamCommandSchema = z.object({
  lessonId: z.number().int().positive().nullable(),
  quizId: z.number().int().positive().nullable(),
  expectedQuizVersion: z.number().int().nonnegative().nullable(),
  replacedQuizId: z.number().int().positive().nullable(),
  quiz: QuizRequestV1Schema,
  pool: QuizPoolRequestV1Schema,
});
export type DraftExamCommand = z.infer<typeof DraftExamCommandSchema>;

export const assessmentV1Endpoints = {
  /** One exam of a draft with its pool and its link; nothing else of the course is sent. */
  saveDraftExam: defineEndpoint({
    method: 'put',
    path: '/api/v1/courses/{courseId}/revisions/{revisionId}/exam',
    params: z.object({
      courseId: z.number().int(),
      revisionId: z.number().int(),
    }),
    body: DraftExamCommandSchema,
    response: CourseDetailSchema,
  }),
  /** Creates a course together with its first exam, or saves a whole draft with one. */
  saveCourseExam: defineEndpoint({
    method: 'post',
    path: '/api/v1/course-exams',
    body: CourseExamCommandSchema,
    response: CourseDetailSchema,
  }),
  /** Authoring options from the shared competency catalogue, not a mock assessment-options API. */
  competencies: defineEndpoint({
    method: 'get',
    path: '/api/v1/competencies',
    query: z.object({ status: AssessmentItemStatusV1Schema.optional() }),
    response: z.array(CompetencyV1Schema),
  }),
  createCompetency: defineEndpoint({
    method: 'post',
    path: '/api/v1/competencies',
    body: CompetencyCommandSchema,
    response: CompetencyV1Schema,
  }),
  updateCompetency: defineEndpoint({
    method: 'put',
    path: '/api/v1/competencies/{id}',
    params: z.object({ id: z.number().int().positive() }),
    query: AssessmentVersionQuerySchema,
    body: CompetencyCommandSchema,
    response: CompetencyV1Schema,
  }),
  deleteCompetency: defineEndpoint({
    method: 'delete',
    path: '/api/v1/competencies/{id}',
    params: z.object({ id: z.number().int().positive() }),
    query: AssessmentVersionQuerySchema,
    response: z.unknown(),
  }),
  /** Server-paged summaries; answers are fetched only on opening a question detail. */
  questions: defineEndpoint({
    method: 'get',
    path: '/api/v1/questions',
    query: QuestionQueryV1Schema,
    response: PageSchema(QuestionSummaryV1Schema),
  }),
  /** The Excel template of the question import (an `.xlsx` file, no envelope). */
  questionImportTemplate: defineEndpoint({
    method: 'get',
    path: '/api/v1/questions/import-template',
    responseType: 'blob',
    response: z.instanceof(Blob).refine((blob) => blob.type === XLSX_MIME_TYPE),
  }),
  /**
   * Checks (`dryRun=true`) or imports up to 1000 questions into a course's bank from an `.xlsx`
   * file. An invalid file is an `ASSESSMENT-IMPORT_INVALID` refusal and nothing is written.
   */
  importQuestions: defineEndpoint({
    method: 'post',
    path: '/api/v1/questions/import',
    query: QuestionImportQuerySchema,
    body: QuestionImportCommandSchema,
    encoding: 'multipart',
    response: QuestionImportResultSchema,
  }),
  question: defineEndpoint({
    method: 'get',
    path: '/api/v1/questions/{id}',
    params: z.object({ id: z.number().int().positive() }),
    response: QuestionDetailV1Schema,
  }),
  createQuestion: defineEndpoint({
    method: 'post',
    path: '/api/v1/questions',
    body: QuestionRequestV1Schema,
    response: QuestionDetailV1Schema,
  }),
  /** expectedVersion is a query parameter, not part of the JSON body. */
  updateQuestion: defineEndpoint({
    method: 'put',
    path: '/api/v1/questions/{id}',
    params: z.object({ id: z.number().int().positive() }),
    query: AssessmentVersionQuerySchema,
    body: QuestionRequestV1Schema,
    response: QuestionDetailV1Schema,
  }),
  bulkQuestionStatus: defineEndpoint({
    method: 'post',
    path: '/api/v1/questions/bulk-status',
    body: z.object({
      ids: z.array(z.number().int().positive()).min(1).max(100),
      status: AssessmentItemStatusV1Schema,
    }),
    response: z.object({ affected: z.number().int() }),
  }),
  bulkDeleteQuestions: defineEndpoint({
    method: 'post',
    path: '/api/v1/questions/bulk-delete',
    body: z.object({
      ids: z.array(z.number().int().positive()).min(1).max(100),
    }),
    response: z.object({ affected: z.number().int() }),
  }),
  quiz: defineEndpoint({
    method: 'get',
    path: '/api/v1/quizzes/{id}',
    params: z.object({ id: z.number().int().positive() }),
    response: QuizDetailV1Schema,
  }),
  /** Learners with zero remaining attempts, already filtered and paged by the server. */
  exhaustedLearners: defineEndpoint({
    method: 'get',
    path: '/api/v1/quizzes/{quizId}/exhausted-learners',
    params: z.object({ quizId: z.number().int().positive() }),
    query: PageQuerySchema.pick({ page: true, size: true }).extend({
      userId: z.string().max(20).optional(),
    }),
    response: PageSchema(ExhaustedLearnerSchema),
  }),
  /** Grants attempts only if the learner is still exhausted when the server writes the grant. */
  grantExhaustedLearnerAttempts: defineEndpoint({
    method: 'post',
    path: '/api/v1/quizzes/{quizId}/grants',
    params: z.object({ quizId: z.number().int().positive() }),
    query: z.object({ requireExhausted: z.literal(true) }),
    body: QuizAttemptGrantRequestSchema,
    response: QuizAttemptGrantSchema,
  }),
  createQuiz: defineEndpoint({
    method: 'post',
    path: '/api/v1/quizzes',
    body: QuizRequestV1Schema,
    response: QuizDetailV1Schema,
  }),
  updateQuiz: defineEndpoint({
    method: 'put',
    path: '/api/v1/quizzes/{id}',
    params: z.object({ id: z.number().int().positive() }),
    query: AssessmentVersionQuerySchema,
    body: QuizRequestV1Schema,
    response: QuizDetailV1Schema,
  }),
  /** Pool replacement is separate from settings and returns the new row version. */
  replacePool: defineEndpoint({
    method: 'put',
    path: '/api/v1/quizzes/{id}/questions',
    params: z.object({ id: z.number().int().positive() }),
    query: AssessmentVersionQuerySchema,
    body: QuizPoolRequestV1Schema,
    response: QuizDetailV1Schema,
  }),
  publishQuiz: defineEndpoint({
    method: 'post',
    path: '/api/v1/quizzes/{id}/publish',
    params: z.object({ id: z.number().int().positive() }),
    body: AssessmentVersionQuerySchema,
    response: QuizDetailV1Schema,
  }),
  closeQuiz: defineEndpoint({
    method: 'post',
    path: '/api/v1/quizzes/{id}/close',
    params: z.object({ id: z.number().int().positive() }),
    body: AssessmentVersionQuerySchema,
    response: QuizDetailV1Schema,
  }),
  /**
   * The quizzes of one course, with how many were graded and passed. The caller must be able to
   * manage the course; the course editor lists them to pick a quiz lesson's quiz.
   */
  courseQuizList: defineEndpoint({
    method: 'get',
    path: '/api/v1/quizzes',
    query: QuizSummaryQuerySchema,
    response: QuizSummaryPageSchema,
  }),
} as const;
