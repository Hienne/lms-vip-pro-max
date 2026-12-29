import {
  authV1Endpoints,
  courseEndpoints,
  CourseDetailSchema,
  type AnyEndpoint,
  type CourseDetail,
  type SaveLessonCommand,
  type SaveStructureCommand,
} from '@lms/contracts';
import { FakeBackend, type FakeReply } from '../backend/fake-backend';
import { SEED_PASSWORD } from '../backend/seed';

describe('saving a draft in parts on the mock backend', () => {
  let backend: FakeBackend;
  let token: string;
  let page: CourseDetail;

  const call = (
    endpoint: AnyEndpoint,
    body: unknown,
    params: Record<string, string> = {},
  ): FakeReply =>
    backend.handle(endpoint, {
      token: endpoint === authV1Endpoints.login ? null : token,
      params,
      query: {},
      body,
    }) as FakeReply;
  const detailOf = (reply: FakeReply) =>
    CourseDetailSchema.parse(reply.body.data);

  beforeEach(() => {
    backend = new FakeBackend();
    token = (
      call(authV1Endpoints.login, {
        username: 'giangvien',
        password: SEED_PASSWORD,
      }).body.data as { accessToken: string }
    ).accessToken;
    const lesson = (title: string) => ({
      title,
      lessonType: 'content',
      estimatedDurationSeconds: 600,
      isRequired: true,
      blocks: [],
    });
    page = detailOf(
      call(courseEndpoints.createCourse, {
        ownerOrgId: 1,
        code: 'PARTS-1',
        draft: {
          title: 'Khóa nhiều người soạn',
          defaultRequirement: 'optional',
          objectives: [],
          rewardPoints: 0,
          chapters: [
            { title: 'Chương 1', lessons: [lesson('A'), lesson('B')] },
          ],
        },
      }),
    );
  });

  const revision = () => ({
    courseId: String(page.course.id),
    revisionId: String(page.revision.id),
  });
  const rows = (detail: CourseDetail) => detail.chapters[0].lessons;
  /** Saves the lesson at `index` as the page that read `from` would. */
  const saveLesson = (from: CourseDetail, index: number, title: string) => {
    const { lesson } = rows(from)[index];
    const body: SaveLessonCommand = {
      expectedVersion: lesson.rowVersion,
      lesson: {
        title,
        lessonType: 'content',
        estimatedDurationSeconds: 600,
        isRequired: true,
        blocks: [],
      },
    };
    return call(courseEndpoints.saveLesson, body, {
      ...revision(),
      lessonId: String(lesson.id),
    });
  };
  const structureOf = (from: CourseDetail): SaveStructureCommand => ({
    expectedStructureVersion: from.revision.structureVersion ?? 0,
    title: from.revision.title ?? '',
    defaultRequirement: 'optional',
    objectives: [],
    rewardPoints: 0,
    chapters: [
      {
        chapterId: from.chapters[0].chapter.id,
        title: 'Chương 1',
        lessons: rows(from).map(({ lesson }) => ({ lessonId: lesson.id })),
      },
    ],
    deletedLessons: [],
  });
  const saveStructure = (body: SaveStructureCommand) =>
    call(courseEndpoints.saveStructure, body, revision());

  it('takes two lessons saved from the same page, and refuses the same lesson twice', () => {
    expect(saveLesson(page, 0, 'A1').body.status).toBe('SUCCESS');
    const both = detailOf(saveLesson(page, 1, 'B1'));

    expect(rows(both).map((r) => r.lesson.title)).toEqual(['A1', 'B1']);
    expect(both.revision.structureVersion).toBe(page.revision.structureVersion);
    expect(saveLesson(page, 0, 'A2').body.messageCode).toBe(
      'LEARNING-CONFLICT',
    );
  });

  it('writes nothing for a lesson that did not change', () => {
    const once = detailOf(saveLesson(page, 0, 'A1'));
    const again = detailOf(saveLesson(once, 0, 'A1'));

    expect(again.revision.rowVersion).toBe(once.revision.rowVersion);
  });

  it('arranges lessons whatever their content is now, once per structure version', () => {
    saveLesson(page, 0, 'A1');
    const command = structureOf(page);
    const [chapter] = command.chapters;
    const reversed = {
      ...command,
      chapters: [{ ...chapter, lessons: [...chapter.lessons].reverse() }],
    };

    expect(
      rows(detailOf(saveStructure(reversed))).map((r) => r.lesson.title),
    ).toEqual(['B', 'A1']);
    expect(saveStructure(reversed).body.messageCode).toBe('LEARNING-CONFLICT');
  });

  it('deletes a lesson only when the command names it at its latest version', () => {
    const command = structureOf(page);
    const [chapter] = command.chapters;
    const { lesson } = rows(page)[1];
    const without = {
      ...command,
      chapters: [{ ...chapter, lessons: chapter.lessons.slice(0, 1) }],
    };
    expect(saveStructure(without).body.messageCode).toBe('LEARNING-CONFLICT');

    const latest = detailOf(saveLesson(page, 1, 'B1'));
    const named = (expectedVersion: number) => ({
      ...without,
      deletedLessons: [{ lessonId: lesson.id, expectedVersion }],
    });
    expect(saveStructure(named(lesson.rowVersion)).body.messageCode).toBe(
      'LEARNING-CONFLICT',
    );
    expect(
      rows(
        detailOf(saveStructure(named(rows(latest)[1].lesson.rowVersion))),
      ).map((r) => r.lesson.title),
    ).toEqual(['A']);
    expect(saveLesson(latest, 1, 'B2').body.messageCode).toBe(
      'LEARNING-NOT_FOUND',
    );
  });

  it('adds a new lesson empty, with its own duration', () => {
    const command = structureOf(page);
    const [chapter] = command.chapters;
    const saved = detailOf(
      saveStructure({
        ...command,
        chapters: [
          {
            ...chapter,
            lessons: [
              ...chapter.lessons,
              {
                title: 'C',
                lessonType: 'content',
                estimatedDurationSeconds: 300,
              },
            ],
          },
        ],
      }),
    );

    expect(rows(saved)[2]).toMatchObject({
      lesson: { title: 'C', estimatedDurationSeconds: 300 },
      blocks: [],
    });
  });
});
