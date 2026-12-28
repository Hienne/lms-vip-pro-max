import { CreateCourseCommandSchema } from '@lms/contracts';
import { courseDetailFixtures, NAPAS_FLOW, NAPAS_ROLEPLAY } from '@lms/mocks';
import {
  draftChecks,
  dropUnknownIds,
  emptyDraftValue,
  keepRowKeys,
  lessonProblem,
  mergeLive,
  newBlock,
  newChapter,
  newLesson,
  toCreateCourseCommand,
  toDraftValue,
  toSaveDraftCommand,
  type CourseDraftValue,
  type LessonValue,
} from './course-draft';

describe('course draft', () => {
  it('keeps SCORM and manual lessons in the same course and serializes their own content only', () => {
    const value = {
      ...emptyDraftValue(),
      chapters: [
        {
          key: 'chapter',
          title: 'Mixed',
          lessons: [
            {
              ...newLesson(1),
              lessonType: 'scorm' as const,
              scormPackageId: 42,
              scormCompletionRule: 'passed' as const,
              blocks: [newBlock('text')],
            },
            { ...newLesson(2), blocks: [newBlock('text')] },
          ],
        },
      ],
    };
    const [scorm, manual] = toSaveDraftCommand(value, 0).chapters[0].lessons;
    expect(scorm).toMatchObject({
      lessonType: 'scorm',
      scormPackageId: 42,
      scormCompletionRule: 'passed',
      blocks: [],
    });
    expect(manual.lessonType).toBe('content');
    expect(manual.blocks).toHaveLength(1);
    expect(lessonProblem(value.chapters[0].lessons[0])).toBeNull();
    expect(
      lessonProblem({ ...value.chapters[0].lessons[0], scormPackageId: null }),
    ).toBe('Chưa chọn gói SCORM');
  });
  const eod = courseDetailFixtures.find((d) => d.course.code === 'VH-301')!;

  it('round-trips a revision into the save command, minutes as seconds', () => {
    const command = toSaveDraftCommand(toDraftValue(eod), 3);

    expect(command.expectedVersion).toBe(3);
    expect(command.title).toBe(eod.revision.title);
    expect(command.programId).toBe(eod.revision.programId);
    expect(command.objectives).toEqual(
      eod.objectives.map((o) => o.description),
    );
    expect(command.chapters.map((c) => c.title)).toEqual(
      eod.chapters.map((c) => c.chapter.title),
    );
    expect(command.chapters[0].lessons[0].estimatedDurationSeconds).toBe(
      eod.chapters[0].lessons[0].lesson.estimatedDurationSeconds,
    );
  });

  it('leaves out empty optional fields and blank objectives', () => {
    const value = {
      ...toDraftValue(eod),
      summary: '  ',
      moduleId: '',
      level: '' as const,
      objectives: ['  ', 'Biết chạy EOD'],
    };
    const command = toSaveDraftCommand(value, 0);

    expect(command).not.toHaveProperty('summary');
    expect(command).not.toHaveProperty('moduleId');
    expect(command).not.toHaveProperty('level');
    expect(command.objectives).toEqual(['Biết chạy EOD']);
  });

  it('sends no blocks for a quiz lesson and parses process steps', () => {
    const process = {
      ...newBlock('process'),
      steps: [
        { title: 'Tiếp nhận', description: '' },
        { title: ' ', description: 'bỏ' },
      ],
    };
    const lesson: LessonValue = { ...newLesson(1), blocks: [process] };
    const value = {
      ...toDraftValue(eod),
      chapters: [
        { key: 'a', title: 'C', lessons: [lesson] },
        {
          key: 'b',
          title: 'D',
          lessons: [{ ...lesson, lessonType: 'quiz' as const }],
        },
      ],
    };
    const [first, second] = toSaveDraftCommand(value, 0).chapters;

    expect(first.lessons[0].blocks[0].steps).toEqual([{ title: 'Tiếp nhận' }]);
    expect(second.lessons[0].blocks).toEqual([]);
  });

  it('sends back the chapters and transcript of a loaded video block, unchanged', () => {
    const architecture = courseDetailFixtures.find(
      (d) => d.course.code === 'NV-101',
    )!;
    const loaded = architecture.chapters
      .flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks)
      .find((b) => b.block.blockType === 'video')!.block;
    expect(loaded.videoChapters.length).toBeGreaterThan(0);

    const command = toSaveDraftCommand(toDraftValue(architecture), 0);
    const video = command.chapters
      .flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks)
      .find((b) => b.blockType === 'video')!;

    expect(video.videoChapters).toEqual(loaded.videoChapters);
    expect(video.transcript).toEqual(loaded.transcript);
  });

  it('sends no lists for a new video block or a block that is not a video', () => {
    const lesson: LessonValue = {
      ...newLesson(1),
      blocks: [newBlock('video'), newBlock('text')],
    };
    const value = {
      ...toDraftValue(eod),
      chapters: [{ key: 'a', title: 'C', lessons: [lesson] }],
    };
    const [video, text] = toSaveDraftCommand(value, 0).chapters[0].lessons[0]
      .blocks;

    expect(video).not.toHaveProperty('videoChapters');
    expect(video).not.toHaveProperty('transcript');
    expect(text).not.toHaveProperty('videoChapters');
  });

  it('sends allowSeeking only for a video block, off for a new one, and loads it back', () => {
    expect(newBlock('video').allowSeeking).toBe(false);
    expect(newBlock('text').allowSeeking).toBe(false);

    const lesson: LessonValue = {
      ...newLesson(1),
      blocks: [
        newBlock('video'),
        { ...newBlock('video'), allowSeeking: true },
        newBlock('text'),
      ],
    };
    const value = {
      ...toDraftValue(eod),
      chapters: [{ key: 'a', title: 'C', lessons: [lesson] }],
    };
    const [off, on, text] = toSaveDraftCommand(value, 0).chapters[0].lessons[0]
      .blocks;
    expect(off.allowSeeking).toBe(false);
    expect(on.allowSeeking).toBe(true);
    expect(text).not.toHaveProperty('allowSeeking');

    const detail = structuredClone(
      courseDetailFixtures.find((d) => d.course.code === 'NV-101')!,
    );
    const block = detail.chapters
      .flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks)
      .find((b) => b.block.blockType === 'video')!;
    block.block.allowSeeking = true;
    const loaded = toDraftValue(detail)
      .chapters.flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks)
      .find((b) => b.blockType === 'video');
    expect(loaded?.allowSeeking).toBe(true);
  });

  it('keeps the quiz of a quiz lesson both ways and drops it from a content lesson', () => {
    const detail = structuredClone(eod);
    const lessons = detail.chapters[0].lessons;
    lessons[0].lesson.lessonType = 'quiz';
    lessons[0].lesson.quizId = 7;
    lessons[0].blocks = [];
    expect(toDraftValue(detail).chapters[0].lessons[0].quizId).toBe(7);
    expect(
      toDraftValue(detail).chapters[0].lessons[1]?.quizId ?? null,
    ).toBeNull();

    const value = toDraftValue(detail);
    const sent = toSaveDraftCommand(value, 0).chapters[0].lessons;
    expect(sent[0]).toMatchObject({
      lessonType: 'quiz',
      quizId: 7,
      blocks: [],
    });

    const asContent = {
      ...value,
      chapters: [
        {
          ...value.chapters[0],
          lessons: [
            { ...value.chapters[0].lessons[0], lessonType: 'content' as const },
          ],
        },
      ],
    };
    expect(
      toSaveDraftCommand(asContent, 0).chapters[0].lessons[0],
    ).not.toHaveProperty('quizId');
    expect(
      toSaveDraftCommand(
        {
          ...value,
          chapters: [
            {
              ...value.chapters[0],
              lessons: [{ ...value.chapters[0].lessons[0], quizId: null }],
            },
          ],
        },
        0,
      ).chapters[0].lessons[0],
    ).not.toHaveProperty('quizId');
  });

  it('flags a quiz lesson that has no quiz yet', () => {
    const quiz = { ...newLesson(1), lessonType: 'quiz' as const };
    expect(lessonProblem(quiz)).toBe('Chưa chọn bài kiểm tra');
    expect(lessonProblem({ ...quiz, quizId: 3 })).toBeNull();
  });

  it('sends back the Mô phỏng luồng of a loaded flow block, and no flow for other blocks', () => {
    const detail = courseDetailFixtures.find((d) =>
      d.chapters
        .flatMap((c) => c.lessons)
        .some((l) => l.blocks.some((b) => b.block.blockType === 'flow')),
    )!;
    const blocks = toSaveDraftCommand(toDraftValue(detail), 0)
      .chapters.flatMap((c) => c.lessons)
      .flatMap((l) => l.blocks);
    const flow = blocks.find((b) => b.blockType === 'flow')!;

    expect(flow.flow).toEqual(NAPAS_FLOW);
    expect(flow.roleplay).toEqual(NAPAS_ROLEPLAY);
    expect(flow.steps).toEqual([]);
    expect(blocks.find((b) => b.blockType === 'process')).not.toHaveProperty(
      'flow',
    );
  });

  it('names the block and decision of an unfinished Kịch bản, apart from the content check', () => {
    const roleplay = structuredClone(NAPAS_ROLEPLAY);
    roleplay.decisions[0].options.forEach((o) => (o.right = false));
    const lesson = {
      ...newLesson(1),
      blocks: [
        { ...newBlock('flow'), title: 'NAPAS', flow: NAPAS_FLOW, roleplay },
      ],
    };
    expect(lessonProblem(lesson)).toMatch(
      /^Khối “NAPAS”: quyết định ở bước \d+ chưa có đáp án đúng\.$/,
    );
    const failing = draftChecks({
      ...toDraftValue(eod),
      chapters: [{ ...newChapter(1), lessons: [lesson] }],
    }).filter((c) => !c.ok && !c.optional);
    expect(failing.map((c) => c.label)).toEqual([
      'Mọi Kịch bản Nhập vai có đủ nội dung và đáp án đúng',
    ]);
  });

  it('flags a block that requires Nhập vai without a Kịch bản', () => {
    const lesson = {
      ...newLesson(1),
      blocks: [
        {
          ...newBlock('flow'),
          title: 'NAPAS',
          flow: NAPAS_FLOW,
          completionMode: 'roleplay' as const,
        },
      ],
    };
    expect(lessonProblem(lesson)).toBe(
      'Khối “NAPAS”: cần hoàn thành nhập vai nhưng chưa có Kịch bản.',
    );
    expect(
      draftChecks({
        ...toDraftValue(eod),
        chapters: [{ ...newChapter(1), lessons: [lesson] }],
      }).find(
        (c) =>
          c.label === 'Mọi Kịch bản Nhập vai có đủ nội dung và đáp án đúng',
      )?.ok,
    ).toBe(false);
  });

  it('sends no Kịch bản for a watch-only flow block', () => {
    const block = { ...newBlock('flow'), flow: NAPAS_FLOW };
    expect(block.roleplay).toBeNull();
    const [saved] = toSaveDraftCommand(
      {
        ...toDraftValue(eod),
        chapters: [
          { ...newChapter(1), lessons: [{ ...newLesson(1), blocks: [block] }] },
        ],
      },
      0,
    ).chapters[0].lessons[0].blocks;
    expect(saved).not.toHaveProperty('roleplay');
  });

  it('starts a new flow block empty and flags it until it has a step', () => {
    const block = newBlock('flow');
    expect(block.flow).toEqual({ version: 1, objects: [], steps: [] });
    expect(block.completionMode).toBe('manual');
    expect(lessonProblem({ ...newLesson(1), blocks: [block] })).toBe(
      'Khối Mô phỏng luồng “Mô phỏng luồng” chưa có bước chuyển nào.',
    );
    expect(
      lessonProblem({
        ...newLesson(1),
        blocks: [{ ...block, flow: NAPAS_FLOW }],
      }),
    ).toBeNull();
    expect(newBlock('text').flow).toBeNull();
  });

  it('flags a content lesson without blocks or without its file', () => {
    expect(lessonProblem(newLesson(1))).toBe('Thiếu nội dung');
    expect(
      lessonProblem({ ...newLesson(1), blocks: [newBlock('video')] }),
    ).toBe('Thiếu tệp');
    expect(
      lessonProblem({ ...newLesson(1), blocks: [newBlock('attachment')] }),
    ).toBeNull();
  });

  it('lists what blocks publishing, the objectives being only advised', () => {
    const empty = { ...toDraftValue(eod), objectives: [], chapters: [] };
    const checks = draftChecks(empty);

    expect(checks.filter((c) => !c.ok).map((c) => c.label)).toEqual([
      'Có ít nhất 1 bài học',
      'Có mục tiêu đầu ra (khuyến nghị)',
      'Đã cấu hình bài kiểm tra cuối khóa (khuyến nghị)',
    ]);
    expect(checks.find((c) => c.label.includes('mục tiêu'))?.optional).toBe(
      true,
    );
  });

  // The drafting assistant's step 4 lists the failing required checks in the chat; the server
  // (corebanking-academy DraftingPublishCheck, pinned by DraftingPublishCheckTest) copies these
  // labels. Change both sides together.
  it('keeps the required check labels the drafting assistant copies on the server', () => {
    const quiz = { id: 2, status: 'CLOSED' as const, selectionMode: 'FIXED' };
    const value = toDraftValue(eod);
    // The scenario check only shows for a course that has a Kịch bản.
    const roleplay = {
      ...newLesson(9),
      blocks: [
        { ...newBlock('flow'), flow: NAPAS_FLOW, roleplay: NAPAS_ROLEPLAY },
      ],
    };
    const checks = draftChecks(
      {
        ...value,
        finalQuizId: '2',
        chapters: [
          ...value.chapters,
          { ...newChapter(9), lessons: [roleplay] },
        ],
      },
      [quiz],
    );

    expect(checks.filter((c) => !c.optional).map((c) => c.label)).toEqual([
      'Có tên khóa học và chương trình',
      'Có ít nhất 1 bài học',
      'Mọi bài học có nội dung, đủ tệp hoặc đã chọn bài kiểm tra',
      'Mọi Kịch bản Nhập vai có đủ nội dung và đáp án đúng',
      'Bài kiểm tra cuối khóa đã xuất bản',
      'Đã chọn mức độ khóa học',
    ]);
  });

  it('round-trips the cover image, left out when there is none', () => {
    const value = toDraftValue({
      ...eod,
      revision: { ...eod.revision, coverAssetId: 42 },
    });
    expect(value.coverAssetId).toBe(42);
    expect(toSaveDraftCommand(value, 1).coverAssetId).toBe(42);
    expect(toCreateCourseCommand(value, 'X', 1).draft?.coverAssetId).toBe(42);

    const none = { ...value, coverAssetId: null };
    expect(toSaveDraftCommand(none, 1)).not.toHaveProperty('coverAssetId');
    expect(emptyDraftValue().coverAssetId).toBeNull();
  });

  describe('the final exam', () => {
    it('round-trips the final quiz as a select value, left out when empty', () => {
      const value = toDraftValue({ ...eod, finalQuizId: 2 });
      expect(value.finalQuizId).toBe('2');
      expect(toSaveDraftCommand(value, 1).finalQuizId).toBe(2);
      expect(toCreateCourseCommand(value, 'X', 1).draft?.finalQuizId).toBe(2);

      const none = toDraftValue({ ...eod, finalQuizId: null });
      expect(none.finalQuizId).toBe('');
      expect(toSaveDraftCommand(none, 1)).not.toHaveProperty('finalQuizId');
      expect(toCreateCourseCommand(none, 'X', 1).draft).not.toHaveProperty(
        'finalQuizId',
      );
      expect(emptyDraftValue().finalQuizId).toBe('');
    });

    it('advises configuring one, and requires it to be published once chosen', () => {
      const base = { ...toDraftValue(eod), objectives: ['Mục tiêu'] };
      const find = (checks: ReturnType<typeof draftChecks>, text: string) =>
        checks.find((c) => c.label.includes(text));

      const none = draftChecks(base);
      expect(find(none, 'Đã cấu hình bài kiểm tra cuối khóa')).toMatchObject({
        ok: false,
        optional: true,
        step: 2,
      });
      expect(find(none, 'đã xuất bản')).toBeUndefined();

      const chosen = { ...base, finalQuizId: '2' };
      const draft = draftChecks(chosen, [
        { id: 2, status: 'DRAFT', selectionMode: 'FIXED' },
      ]);
      expect(find(draft, 'Đã cấu hình bài kiểm tra cuối khóa')?.ok).toBe(true);
      expect(
        find(draft, 'Bài kiểm tra cuối khóa sẽ được xuất bản cùng khóa học'),
      ).toMatchObject({
        ok: true,
        step: 2,
      });
      expect(find(draft, 'Bài kiểm tra cuối khóa đã xuất bản')?.optional).toBe(
        undefined,
      );

      const published = draftChecks(chosen, [
        { id: 2, status: 'PUBLISHED', selectionMode: 'FIXED' },
      ]);
      expect(find(published, 'Bài kiểm tra cuối khóa đã xuất bản')?.ok).toBe(
        true,
      );
    });

    it('lets a draft exam of the wizard through, since the publish brings it along', () => {
      const chosen = {
        ...toDraftValue(eod),
        objectives: ['Mục tiêu'],
        finalQuizId: '2',
      };
      const checks = draftChecks(chosen, [
        { id: 2, status: 'DRAFT', selectionMode: 'RANDOM_POOL' },
      ]);

      expect(
        checks.find((c) => c.label.includes('xuất bản cùng khóa học')),
      ).toMatchObject({ ok: true, step: 2 });
      expect(checks.map((c) => c.label)).not.toContain(
        'Bài kiểm tra cuối khóa đã xuất bản',
      );
    });

    it.each([['a closed exam', 'CLOSED', 'RANDOM_POOL']] as const)(
      'still blocks %s',
      (_, status, selectionMode) => {
        const chosen = { ...toDraftValue(eod), finalQuizId: '2' };
        const checks = draftChecks(chosen, [{ id: 2, status, selectionMode }]);

        expect(
          checks.find((c) => c.label === 'Bài kiểm tra cuối khóa đã xuất bản'),
        ).toMatchObject({ ok: false, step: 2 });
      },
    );
  });

  describe('a course that is not stored yet', () => {
    it('starts empty, as a mandatory course', () => {
      const value = emptyDraftValue();

      expect(value).toMatchObject({
        title: '',
        programId: '',
        level: '',
        defaultRequirement: 'mandatory',
        rewardPoints: 0,
        chapters: [],
        objectives: [],
      });
      expect(emptyDraftValue()).not.toBe(value);
    });

    it('builds the create command with the code, the owner and the whole draft', () => {
      const value = toDraftValue(eod);
      const command = toCreateCourseCommand(value, '  WIZ-1 ', 4);

      expect(CreateCourseCommandSchema.safeParse(command).success).toBe(true);
      expect(command.ownerOrgId).toBe(4);
      expect(command.code).toBe('WIZ-1');
      expect(command.draft).toEqual(
        expect.objectContaining({
          title: value.title,
          objectives: eod.objectives.map((o) => o.description),
        }),
      );
    });

    it('spells the tree the way a save of new rows does', () => {
      const value = dropUnknownIds(toDraftValue(eod), emptyDraftValue());
      const { expectedVersion: _version, ...saved } = toSaveDraftCommand(
        value,
        0,
      );

      expect(toCreateCourseCommand(value, 'X', 1).draft).toEqual(saved);
    });

    it('sends an empty draft as just the required fields', () => {
      const { draft } = toCreateCourseCommand(emptyDraftValue(), 'X', 1);

      expect(draft).toEqual({
        defaultRequirement: 'mandatory',
        objectives: [],
        rewardPoints: 0,
        chapters: [],
      });
    });
  });
});

describe('the ids of saved rows', () => {
  const detail = courseDetailFixtures.find(
    (d) => d.chapters.length > 1 && d.chapters[0].lessons[0].blocks.length > 0,
  )!;
  const ids = (value: CourseDraftValue) =>
    toSaveDraftCommand(value, 0).chapters.map((chapter) => [
      chapter.chapterId,
      chapter.lessons.map((lesson) => [
        lesson.lessonId,
        lesson.blocks.map((block) => block.blockId),
      ]),
    ]);

  it('go back with a save, and a new row has none', () => {
    const value = toDraftValue(detail);
    const [first, ...rest] = value.chapters;
    const added = { ...newLesson(9), blocks: [newBlock('text')] };

    expect(ids(value)).toEqual(
      detail.chapters.map((c) => [
        c.chapter.id,
        c.lessons.map((l) => [l.lesson.id, l.blocks.map((b) => b.block.id)]),
      ]),
    );
    const [sent] = toSaveDraftCommand(
      {
        ...value,
        chapters: [{ ...first, lessons: [...first.lessons, added] }, ...rest],
      },
      0,
    ).chapters;
    expect(sent.lessons.at(-1)).not.toHaveProperty('lessonId');
    expect(sent.lessons.at(-1)!.blocks[0]).not.toHaveProperty('blockId');
  });

  it('never travel in the create command', () => {
    const command = toCreateCourseCommand(toDraftValue(detail), 'X-1', 1);

    expect(JSON.stringify(command)).not.toMatch(/chapterId|lessonId|blockId/);
  });

  it('are dropped when the saved draft no longer holds them', () => {
    const value = toDraftValue(detail);
    const saved = { ...value, chapters: value.chapters.slice(1) };

    const sent = toSaveDraftCommand(dropUnknownIds(value, saved), 0).chapters;

    expect(JSON.stringify(sent[0])).not.toMatch(/chapterId|lessonId|blockId/);
    expect(sent[1].chapterId).toBe(value.chapters[1].id);
  });

  it('keep the row keys over a fresh read, wherever the row is now', () => {
    const shown = toDraftValue(detail);
    const read = toDraftValue(detail);
    const lessons = read.chapters[0].lessons;
    const moved = {
      ...read,
      chapters: [
        { ...read.chapters[0], lessons: lessons.slice(1) },
        {
          ...read.chapters[1],
          lessons: [...read.chapters[1].lessons, lessons[0]],
        },
        ...read.chapters.slice(2),
      ],
    };

    const kept = keepRowKeys(shown, moved);

    const was = shown.chapters[0].lessons[0];
    const now = kept.chapters[1].lessons.at(-1)!;
    expect(now.key).toBe(was.key);
    expect(now.blocks.map((b) => b.key)).toEqual(was.blocks.map((b) => b.key));
  });

  it('take the key of the new row they were just given to', () => {
    const read = toDraftValue(detail);
    const shown = {
      ...read,
      chapters: read.chapters.map(({ id: _c, ...chapter }) => ({
        ...chapter,
        key: `new-${chapter.key}`,
        lessons: chapter.lessons.map(({ id: _l, ...lesson }) => ({
          ...lesson,
          key: `new-${lesson.key}`,
          blocks: lesson.blocks.map(({ id: _b, ...block }) => ({
            ...block,
            key: `new-${block.key}`,
          })),
        })),
      })),
    };

    const kept = keepRowKeys(shown, toDraftValue(detail));

    expect(kept.chapters[0].lessons[0].blocks[0].key).toBe(
      shown.chapters[0].lessons[0].blocks[0].key,
    );
  });
});

describe('the duration of a lesson', () => {
  const detail = courseDetailFixtures.find((d) => d.course.code === 'VH-301')!;
  const [chapter] = detail.chapters;
  const [lesson] = chapter.lessons;
  const of90s = toDraftValue({
    ...detail,
    chapters: [
      {
        ...chapter,
        lessons: [
          {
            ...lesson,
            lesson: { ...lesson.lesson, estimatedDurationSeconds: 90 },
          },
        ],
      },
    ],
  });
  const secondsSent = (minutes: number) =>
    toSaveDraftCommand(
      {
        ...of90s,
        chapters: of90s.chapters.map((c) => ({
          ...c,
          lessons: c.lessons.map((l) => ({ ...l, minutes })),
        })),
      },
      0,
    ).chapters[0].lessons[0].estimatedDurationSeconds;

  it('goes back in the seconds it was saved with until the author changes the minutes', () => {
    expect(of90s.chapters[0].lessons[0].minutes).toBe(2);
    expect(secondsSent(2)).toBe(90);
    expect(secondsSent(3)).toBe(180);
  });
});

describe('mergeLive', () => {
  const eod = courseDetailFixtures.find((d) => d.course.code === 'VH-301')!;
  const saved = toDraftValue(eod);
  const lessonAt = (value: CourseDraftValue, chapter: number, lesson: number) =>
    value.chapters[chapter].lessons[lesson];
  const retitled = (
    value: CourseDraftValue,
    chapter: number,
    lesson: number,
    title: string,
  ): CourseDraftValue => ({
    ...value,
    chapters: value.chapters.map((c, ci) =>
      ci === chapter
        ? {
            ...c,
            lessons: c.lessons.map((l, li) =>
              li === lesson ? { ...l, title } : l,
            ),
          }
        : c,
    ),
  });

  it('takes the server draft when the author changed nothing', () => {
    const fresh = retitled(toDraftValue(eod), 0, 0, 'AI vừa viết');

    expect(mergeLive(saved, toDraftValue(eod), fresh)).toBe(fresh);
  });

  it('keeps a lesson the author edited and takes the others from the server', () => {
    const form = retitled(toDraftValue(eod), 0, 0, 'Bài tôi sửa');
    let fresh = retitled(toDraftValue(eod), 0, 0, 'AI ghi đè');
    fresh = retitled(fresh, 0, 1, 'AI vừa viết bài 2');

    const merged = mergeLive(saved, form, fresh);

    expect(lessonAt(merged, 0, 0).title).toBe('Bài tôi sửa');
    expect(lessonAt(merged, 0, 1).title).toBe('AI vừa viết bài 2');
  });

  it('keeps the whole form when the structure differs', () => {
    const form = {
      ...toDraftValue(eod),
      chapters: toDraftValue(eod).chapters.slice(1),
    };

    expect(mergeLive(saved, form, toDraftValue(eod))).toEqual(form);
  });

  it('keeps each lesson its own id when the author has moved lessons', () => {
    const form = toDraftValue(eod);
    const [first, second, ...others] = form.chapters[0].lessons;
    const moved = {
      ...form,
      chapters: [
        { ...form.chapters[0], lessons: [second, first, ...others] },
        ...form.chapters.slice(1),
      ],
    };

    const merged = mergeLive(saved, moved, toDraftValue(eod));

    expect(lessonAt(merged, 0, 0).id).toBe(second.id);
    expect(lessonAt(merged, 0, 0).title).toBe(second.title);
    expect(lessonAt(merged, 0, 1).id).toBe(first.id);
  });

  it('takes the ids of the blocks a save has just stored', () => {
    const form = toDraftValue(eod);
    const [first] = form.chapters[0].lessons;
    const edited = {
      ...retitled(form, 0, 0, 'Bài tôi sửa'),
    };
    const unsaved = {
      ...edited,
      chapters: edited.chapters.map((c, ci) => ({
        ...c,
        lessons: c.lessons.map((l, li) =>
          ci + li ? l : { ...l, blocks: l.blocks.map(({ id: _, ...b }) => b) },
        ),
      })),
    };

    const merged = mergeLive(saved, unsaved, edited);

    expect(lessonAt(merged, 0, 0).blocks[0].id).toBe(first.blocks[0].id);
  });

  describe('after a save that added a lesson', () => {
    /** The form as it was sent, and the draft the server answered with. */
    const withNewLesson = (body: string, storedBody: string) => {
      const value = toDraftValue(eod);
      const add = (draft: CourseDraftValue, lesson: LessonValue) => ({
        ...draft,
        chapters: draft.chapters.map((c, ci) =>
          ci ? c : { ...c, lessons: [...c.lessons, lesson] },
        ),
      });
      const block = { ...newBlock('text'), body };
      const lesson = { ...newLesson(9), blocks: [block] };
      const stored = {
        ...lesson,
        id: 880001,
        blocks: [{ ...block, id: 880002, body: storedBody }],
      };
      return {
        form: add(value, lesson),
        fresh: add(toDraftValue(eod), stored),
      };
    };

    it('takes the ids the server gave, so nothing is left unsaved', () => {
      const { form, fresh } = withNewLesson('Nội dung', 'Nội dung');

      const merged = mergeLive(saved, form, fresh);

      expect(toSaveDraftCommand(merged, 0)).toEqual(
        toSaveDraftCommand(fresh, 0),
      );
    });

    it('takes them also for a lesson edited since it was sent', () => {
      const { form, fresh } = withNewLesson('Sửa tiếp', 'Nội dung');

      const lesson = mergeLive(saved, form, fresh).chapters[0].lessons.at(-1)!;

      expect(lesson.id).toBe(880001);
      expect(lesson.blocks[0]).toMatchObject({ id: 880002, body: 'Sửa tiếp' });
    });
  });

  it('sends a block the AI has replaced meanwhile as a new one', () => {
    const form = retitled(toDraftValue(eod), 0, 0, 'Bài tôi sửa');
    const read = toDraftValue(eod);
    const fresh = {
      ...read,
      chapters: read.chapters.map((c, ci) => ({
        ...c,
        lessons: c.lessons.map((l, li) =>
          ci + li
            ? l
            : { ...l, blocks: l.blocks.map((b) => ({ ...b, id: 990001 })) },
        ),
      })),
    };

    const merged = lessonAt(mergeLive(saved, form, fresh), 0, 0);

    expect(merged.title).toBe('Bài tôi sửa');
    expect(merged.blocks[0].id).toBeUndefined();
  });
});
