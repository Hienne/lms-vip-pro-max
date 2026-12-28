import type {
  AssetUsage,
  BlockDetail,
  BlockInput,
  BlockType,
  BodyFormat,
  CompletionMode,
  CourseDetail,
  CourseLevel,
  CreateCourseCommand,
  LessonDetail,
  LessonType,
  QuizSummary,
  Requirement,
  SaveDraftCommand,
  ScormCompletionRule,
  TranscriptLine,
  VideoChapter,
  FlowModel,
  Roleplay,
} from '@lms/contracts';
import { roleplayProblems } from './roleplay-problems';
import type { IconName } from '@lms/ui';

// The course editor's form model and its adapters. The backend saves the whole tree at once and
// matches its rows by id, so a saved row carries its `id` back and a new one has none. The editor
// keys rows with its own `key`, since a new row has no id until it is saved. Every save is followed
// by a fresh read that becomes the new model.

/** A draft as a command carries it: a save without its version. */
type DraftContent = Omit<SaveDraftCommand, 'expectedVersion'>;

export interface AssetValue {
  readonly assetId: number;
  readonly usage: AssetUsage;
  readonly name: string;
  readonly sizeBytes: number;
}

export interface StepValue {
  readonly title: string;
  readonly description: string;
}

export interface BlockValue {
  readonly key: string;
  /** The saved block this row shows; none for a block not saved yet. */
  readonly id?: number;
  readonly blockType: BlockType;
  readonly title: string;
  /** Formatted content for a text block, or the caption of an image. */
  readonly body: string;
  readonly bodyFormat?: BodyFormat;
  readonly completionMode: CompletionMode;
  readonly completionThreshold: number | null;
  readonly isRequired: boolean;
  readonly assets: readonly AssetValue[];
  readonly steps: readonly StepValue[];
  /**
   * The chapters and transcript of a video block. The editor has no UI for the chapters, but a
   * tree save replaces them, so they travel back unchanged; the transcript is the author's to
   * attach or remove in the lesson form. A new block has neither.
   */
  readonly videoChapters: readonly VideoChapter[];
  readonly transcript: readonly TranscriptLine[];
  /** Learners may seek freely in a video block; off for a new block and for every other type. */
  readonly allowSeeking: boolean;
  /** The Mô phỏng luồng of a `flow` block; `null` for every other type. */
  readonly flow: FlowModel | null;
  /** The Kịch bản of a `flow` block with Nhập vai; `null` when it is watch-only. */
  readonly roleplay: Roleplay | null;
}

export interface LessonValue {
  readonly key: string;
  /** The saved lesson this row shows; none for a lesson not saved yet. */
  readonly id?: number;
  readonly title: string;
  readonly lessonType: LessonType;
  /** The quiz a quiz lesson holds; `null` until one is chosen, and always `null` for a content lesson. */
  readonly quizId: number | null;
  readonly scormPackageId?: number | null;
  readonly scormCompletionRule?: ScormCompletionRule | null;
  readonly minutes: number;
  /** The saved duration; sent back while `minutes` still shows it, so rounding is not an edit. */
  readonly seconds?: number;
  readonly isRequired: boolean;
  readonly blocks: readonly BlockValue[];
  /** Who last changed the saved lesson, and when; none when the server names nobody. */
  readonly lastEdit?: { readonly by: string; readonly at: string };
}

export interface ChapterValue {
  readonly key: string;
  /** The saved chapter this row shows; none for a chapter not saved yet. */
  readonly id?: number;
  readonly title: string;
  readonly lessons: readonly LessonValue[];
}

export interface CourseDraftValue {
  /** The course code: typed when the course is created, shown read-only afterwards. */
  readonly code: string;
  readonly title: string;
  readonly summary: string;
  /** Select values: an id, or '' for none. */
  readonly programId: string;
  readonly moduleId: string;
  readonly level: CourseLevel | '';
  readonly defaultRequirement: Requirement;
  /** The cover image, a ready image of the library; `null` for none. */
  readonly coverAssetId: number | null;
  readonly coverIcon: string;
  readonly objectives: readonly string[];
  readonly rewardPoints: number;
  /** The `FINAL_EXAM` quiz that completion requires, as a select value: an id, or '' for none. */
  readonly finalQuizId: string;
  readonly chapters: readonly ChapterValue[];
}

/** The mockup's `BTYPES`: icon and label of each block type, in the order the chips offer them. */
export const BLOCK_TYPES: Readonly<
  Record<BlockType, { readonly icon: IconName; readonly label: string }>
> = {
  video: { icon: 'video', label: 'Video' },
  pdf: { icon: 'file-text', label: 'Tài liệu PDF' },
  text: { icon: 'file', label: 'Văn bản' },
  process: { icon: 'workflow', label: 'Quy trình từng bước' },
  image: { icon: 'image', label: 'Hình ảnh' },
  attachment: { icon: 'paperclip', label: 'Tệp đính kèm' },
  flow: { icon: 'route', label: 'Mô phỏng luồng' },
};

/** How a new block of each type counts as done; the server measures it. */
const COMPLETION: Record<BlockType, CompletionMode> = {
  video: 'video_coverage',
  pdf: 'pdf_end',
  text: 'manual',
  process: 'manual',
  image: 'open',
  attachment: 'open',
  flow: 'manual',
};

/** The block types that hold a file, and the usage the file takes. */
export const FILE_USAGE: Partial<Record<BlockType, AssetUsage>> = {
  video: 'primary',
  pdf: 'primary',
  image: 'image',
  attachment: 'attachment',
};

/** The mockup's cover icons. */
export const COVER_ICONS: readonly IconName[] = [
  'layers',
  'workflow',
  'clock',
  'building-2',
  'database',
  'shield',
];

let lastKey = 0;
/** The block with a finished upload's asset: an attachment block collects files, the others hold the latest. */
export function withAsset<B extends Pick<BlockValue, 'blockType' | 'assets'>>(
  block: B,
  asset: AssetValue,
): B {
  return {
    ...block,
    assets:
      block.blockType === 'attachment'
        ? [...block.assets.filter((a) => a.assetId !== asset.assetId), asset]
        : [asset],
  };
}

/** A row key the editor owns: a new row has no server id until it is saved. */
export const newKey = (): string => `k${++lastKey}`;

export function newBlock(blockType: BlockType): BlockValue {
  return {
    key: newKey(),
    blockType,
    title: BLOCK_TYPES[blockType].label,
    body: '',
    completionMode: COMPLETION[blockType],
    completionThreshold: blockType === 'video' ? 80 : null,
    isRequired: true,
    assets: [],
    steps: [],
    videoChapters: [],
    transcript: [],
    allowSeeking: false,
    flow: blockType === 'flow' ? { version: 1, objects: [], steps: [] } : null,
    roleplay: null,
  };
}

export function newLesson(position: number): LessonValue {
  return {
    key: newKey(),
    title: `Bài ${position}`,
    lessonType: 'content',
    quizId: null,
    minutes: 10,
    isRequired: true,
    blocks: [],
  };
}

export function newChapter(position: number): ChapterValue {
  return { key: newKey(), title: `Chương ${position}`, lessons: [] };
}

// ---- server → model --------------------------------------------------------------------------

function toBlockValue({ block, assets, steps }: BlockDetail): BlockValue {
  const caption = assets.find((a) => a.usage.usage === 'image')?.usage.caption;
  return {
    key: newKey(),
    id: block.id,
    blockType: block.blockType,
    title: block.title,
    body: block.blockType === 'image' ? (caption ?? '') : (block.body ?? ''),
    ...(block.blockType === 'text' && block.bodyFormat
      ? { bodyFormat: block.bodyFormat }
      : {}),
    completionMode: block.completionMode,
    completionThreshold: block.completionThreshold ?? null,
    isRequired: block.isRequired ?? true,
    assets: assets.map(({ usage, asset }) => ({
      assetId: asset.id,
      usage: usage.usage,
      name: asset.originalName,
      sizeBytes: asset.sizeBytes,
    })),
    steps: steps.map((s) => ({
      title: s.title,
      description: s.description ?? '',
    })),
    // Copies, because the signal forms mark the objects they hold.
    videoChapters: block.videoChapters.map((c) => ({ ...c })),
    transcript: block.transcript.map((t) => ({ ...t })),
    allowSeeking: block.blockType === 'video' && block.allowSeeking,
    flow:
      block.blockType === 'flow'
        ? structuredClone(block.flow ?? { version: 1, objects: [], steps: [] })
        : null,
    roleplay: block.roleplay ? structuredClone(block.roleplay) : null,
  };
}

function toLessonValue({ lesson, blocks }: LessonDetail): LessonValue {
  const seconds = lesson.estimatedDurationSeconds ?? 0;
  return {
    key: newKey(),
    id: lesson.id,
    title: lesson.title,
    lessonType: lesson.lessonType,
    scormPackageId: lesson.scormPackageId ?? null,
    scormCompletionRule: lesson.scormCompletionRule ?? 'completed_or_passed',
    quizId: lesson.lessonType === 'quiz' ? (lesson.quizId ?? null) : null,
    minutes: Math.round(seconds / 60),
    seconds,
    isRequired: lesson.isRequired ?? true,
    blocks: blocks.map(toBlockValue),
    ...(lesson.lastEditedBy && lesson.updateTime
      ? { lastEdit: { by: lesson.lastEditedBy, at: lesson.updateTime } }
      : {}),
  };
}

/** The form's value for a course that is not stored yet. */
export function emptyDraftValue(): CourseDraftValue {
  return {
    code: '',
    title: '',
    summary: '',
    programId: '',
    moduleId: '',
    level: '',
    defaultRequirement: 'mandatory',
    coverAssetId: null,
    coverIcon: '',
    objectives: [],
    rewardPoints: 0,
    finalQuizId: '',
    chapters: [],
  };
}

export function toDraftValue(detail: CourseDetail): CourseDraftValue {
  const { revision } = detail;
  return {
    code: detail.course.code,
    title: revision.title ?? '',
    summary: revision.summary ?? '',
    programId: revision.programId ? String(revision.programId) : '',
    moduleId: revision.moduleId ? String(revision.moduleId) : '',
    level: revision.level ?? '',
    defaultRequirement: revision.defaultRequirement ?? 'mandatory',
    coverAssetId: revision.coverAssetId ?? null,
    coverIcon: revision.coverIcon ?? '',
    objectives: detail.objectives.map((o) => o.description),
    rewardPoints: detail.completionRule?.rewardPoints ?? 0,
    finalQuizId: detail.finalQuizId ? String(detail.finalQuizId) : '',
    chapters: detail.chapters.map(({ chapter, lessons }) => ({
      key: newKey(),
      id: chapter.id,
      title: chapter.title,
      lessons: lessons.map(toLessonValue),
    })),
  };
}

/**
 * The draft just read, under the row keys the editor already uses: a saved row by its id, and a
 * row that was new by its place, where its first save put it. An upload still running on a block
 * then finds the block after a save. `shown` is the form the draft replaces.
 */
export function keepRowKeys(
  shown: CourseDraftValue,
  fresh: CourseDraftValue,
): CourseDraftValue {
  const keyById = (rows: readonly { id?: number; key: string }[]) =>
    new Map(rows.map((row) => [row.id, row.key] as const));
  const lessons = shown.chapters.flatMap((c) => c.lessons);
  const chapterKeys = keyById(shown.chapters);
  const lessonKeys = keyById(lessons);
  const blockKeys = keyById(lessons.flatMap((l) => l.blocks));
  const keyOf = <Row extends { id?: number; key: string; title: string }>(
    row: Row,
    keys: ReadonlyMap<number | undefined, string>,
    atPlace: Row | undefined,
  ): string =>
    keys.get(row.id) ??
    (atPlace && !atPlace.id && atPlace.title.trim() === row.title
      ? atPlace.key
      : row.key);
  return {
    ...fresh,
    chapters: fresh.chapters.map((chapter, ci) => {
      const wasChapter = shown.chapters[ci];
      return {
        ...chapter,
        key: keyOf(chapter, chapterKeys, wasChapter),
        lessons: chapter.lessons.map((lesson, li) => {
          const wasLesson = wasChapter?.lessons[li];
          return {
            ...lesson,
            key: keyOf(lesson, lessonKeys, wasLesson),
            blocks: lesson.blocks.map((block, bi) => {
              const wasBlock = wasLesson?.blocks[bi];
              return {
                ...block,
                key: keyOf(
                  block,
                  blockKeys,
                  wasBlock?.blockType === block.blockType
                    ? wasBlock
                    : undefined,
                ),
              };
            }),
          };
        }),
      };
    }),
  };
}

/**
 * `value` without the ids `saved` does not hold. The server refuses a save that names a row of
 * another draft or one that is gone, so a draft kept from before, or a lesson the AI has written
 * again since, sends such rows as new ones.
 */
export function dropUnknownIds(
  value: CourseDraftValue,
  saved: CourseDraftValue,
): CourseDraftValue {
  const idsOf = (rows: readonly { id?: number }[]) =>
    new Set(rows.map((row) => row.id));
  const lessons = saved.chapters.flatMap((c) => c.lessons);
  const chapterIds = idsOf(saved.chapters);
  const lessonIds = idsOf(lessons);
  const blockIds = idsOf(lessons.flatMap((l) => l.blocks));
  const known = <Row extends { id?: number }>(
    { id, ...row }: Row,
    ids: ReadonlySet<number | undefined>,
  ) => (id !== undefined && ids.has(id) ? { ...row, id } : row) as Row;
  return {
    ...value,
    chapters: value.chapters.map((chapter) => ({
      ...known(chapter, chapterIds),
      lessons: chapter.lessons.map((lesson) => ({
        ...known(lesson, lessonIds),
        blocks: lesson.blocks.map((block) => known(block, blockIds)),
      })),
    })),
  };
}

// ---- model → server --------------------------------------------------------------------------

const secondsOf = ({ minutes, seconds }: LessonValue): number =>
  seconds !== undefined && Math.round(seconds / 60) === minutes
    ? seconds
    : Math.max(0, Math.round(minutes * 60));

function toBlockInput(block: BlockValue): BlockInput {
  const text = block.body.trim();
  return {
    blockType: block.blockType,
    title: block.title.trim(),
    ...(block.blockType === 'text' && text
      ? { body: text, bodyFormat: block.bodyFormat ?? 'markdown' }
      : {}),
    completionMode: block.completionMode,
    ...(block.completionThreshold
      ? { completionThreshold: block.completionThreshold }
      : {}),
    isRequired: block.isRequired,
    assets: block.assets.map((a) => ({
      assetId: a.assetId,
      usage: a.usage,
      ...(block.blockType === 'image' && text ? { caption: text } : {}),
    })),
    steps: block.steps
      .filter((s) => s.title.trim())
      .map((s) => ({
        title: s.title.trim(),
        ...(s.description.trim() ? { description: s.description.trim() } : {}),
      })),
    ...(block.blockType === 'video' && block.videoChapters.length
      ? {
          videoChapters: block.videoChapters.map(({ startSeconds, title }) => ({
            startSeconds,
            title,
          })),
        }
      : {}),
    ...(block.blockType === 'video' && block.transcript.length
      ? {
          transcript: block.transcript.map(({ startSeconds, text }) => ({
            startSeconds,
            text,
          })),
        }
      : {}),
    ...(block.blockType === 'video'
      ? { allowSeeking: block.allowSeeking }
      : {}),
    ...(block.blockType === 'flow' && block.flow
      ? { flow: structuredClone(block.flow) }
      : {}),
    ...(block.blockType === 'flow' && block.roleplay
      ? { roleplay: structuredClone(block.roleplay) }
      : {}),
  };
}

const idOf = (value: string): number | undefined => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : undefined;
};

/**
 * The draft as both the save and the create command spell it, without the rows' ids; empty
 * optional fields are left out.
 */
function toDraftContent(value: CourseDraftValue): DraftContent {
  const programId = idOf(value.programId);
  const moduleId = idOf(value.moduleId);
  const finalQuizId = idOf(value.finalQuizId);
  return {
    ...(programId ? { programId } : {}),
    ...(moduleId ? { moduleId } : {}),
    ...(value.title.trim() ? { title: value.title.trim() } : {}),
    ...(value.summary.trim() ? { summary: value.summary.trim() } : {}),
    ...(value.level ? { level: value.level } : {}),
    defaultRequirement: value.defaultRequirement,
    ...(value.coverAssetId ? { coverAssetId: value.coverAssetId } : {}),
    ...(value.coverIcon ? { coverIcon: value.coverIcon } : {}),
    objectives: value.objectives.map((o) => o.trim()).filter(Boolean),
    rewardPoints: Math.max(0, Math.round(value.rewardPoints || 0)),
    ...(finalQuizId ? { finalQuizId } : {}),
    chapters: value.chapters.map((chapter) => ({
      title: chapter.title.trim(),
      lessons: chapter.lessons.map((lesson) => ({
        title: lesson.title.trim(),
        lessonType: lesson.lessonType,
        ...(lesson.lessonType === 'scorm'
          ? {
              scormPackageId: lesson.scormPackageId ?? null,
              scormCompletionRule:
                lesson.scormCompletionRule ?? 'completed_or_passed',
            }
          : {}),
        ...(lesson.lessonType === 'quiz' && lesson.quizId
          ? { quizId: lesson.quizId }
          : {}),
        estimatedDurationSeconds: secondsOf(lesson),
        isRequired: lesson.isRequired,
        blocks:
          lesson.lessonType !== 'content'
            ? []
            : lesson.blocks.map(toBlockInput),
      })),
    })),
  };
}

/** Whether two drafts would be saved as the same thing (row keys and ids do not count). */
export function sameDraft(a: CourseDraftValue, b: CourseDraftValue): boolean {
  return (
    a.code === b.code &&
    JSON.stringify(toDraftContent(a)) === JSON.stringify(toDraftContent(b))
  );
}

const shapeOf = (value: CourseDraftValue): string =>
  JSON.stringify(value.chapters.map((c) => c.lessons.length));

const lessonContent = (lesson: LessonValue): string =>
  JSON.stringify(
    toDraftContent({
      ...emptyDraftValue(),
      chapters: [{ key: '', title: '', lessons: [lesson] }],
    }),
  );

/** A lesson edited since it was sent to be saved, with the ids its new rows got from that save. */
function withStoredIds(lesson: LessonValue, server: LessonValue): LessonValue {
  const known = new Set(lesson.blocks.map((block) => block.id));
  return {
    ...lesson,
    id: server.id,
    blocks: lesson.blocks.map((block, bi) => {
      const stored = server.blocks[bi];
      return !block.id &&
        stored?.blockType === block.blockType &&
        !known.has(stored.id)
        ? { ...block, id: stored.id }
        : block;
    }),
  };
}

/**
 * The form after the server's draft was read again while the AI writes into it. A form the author
 * has not touched takes the server's draft. A touched one keeps everything the author typed and
 * takes the server's version of each lesson the author did not touch or has just saved, so a lesson
 * the AI has just written appears while an edit in progress is never replaced. `saved` is the previous
 * server draft, `form` the form as it is, `fresh` the draft just read.
 */
export function mergeLive(
  saved: CourseDraftValue,
  form: CourseDraftValue,
  fresh: CourseDraftValue,
): CourseDraftValue {
  if (sameDraft(saved, form)) return fresh;
  // A row without an id is matched by its place, which only an equal structure makes safe.
  if (shapeOf(form) !== shapeOf(fresh)) return dropUnknownIds(form, fresh);
  const lessonsById = (draft: CourseDraftValue) =>
    new Map(draft.chapters.flatMap((c) => c.lessons).map((l) => [l.id, l]));
  const savedById = lessonsById(saved);
  const freshById = lessonsById(fresh);
  const formById = lessonsById(form);
  const formChapters = new Set(form.chapters.map((c) => c.id));
  const merged = {
    ...form,
    chapters: form.chapters.map((chapter, ci) => {
      const atPlace = fresh.chapters[ci];
      const lessons = chapter.lessons.map((lesson, li) => {
        const server = lesson.id
          ? freshById.get(lesson.id)
          : atPlace.lessons[li];
        if (!server) return lesson;
        // Another lesson sits at the place of a new one: the new one is not saved yet.
        if (
          !lesson.id &&
          (formById.has(server.id) || server.title !== lesson.title.trim())
        )
          return lesson;
        const content = lessonContent(lesson);
        const before = savedById.get(server.id);
        return content === lessonContent(server) ||
          (before && content === lessonContent(before))
          ? server
          : withStoredIds(lesson, server);
      });
      // A chapter that was new has just been saved at its place.
      return chapter.id || formChapters.has(atPlace.id)
        ? { ...chapter, lessons }
        : { ...chapter, id: atPlace.id, lessons };
    }),
  };
  return dropUnknownIds(merged, fresh);
}

/** The whole tree as the save command spells it: each saved row with its id, a new one without. */
export function toSaveDraftCommand(
  value: CourseDraftValue,
  expectedVersion: number,
): SaveDraftCommand {
  const content = toDraftContent(value);
  return {
    expectedVersion,
    ...content,
    chapters: content.chapters.map((chapter, ci) => {
      const { id: chapterId, lessons } = value.chapters[ci];
      return {
        ...(chapterId ? { chapterId } : {}),
        ...chapter,
        lessons: chapter.lessons.map((lesson, li) => {
          const { id: lessonId, blocks } = lessons[li];
          return {
            ...(lessonId ? { lessonId } : {}),
            ...lesson,
            blocks: lesson.blocks.map((block, bi) => {
              const blockId = blocks[bi].id;
              return { ...(blockId ? { blockId } : {}), ...block };
            }),
          };
        }),
      };
    }),
  };
}

/** The create command: the course's code and owner, and the whole draft in the same call. */
export function toCreateCourseCommand(
  value: CourseDraftValue,
  code: string,
  ownerOrgId: number,
): CreateCourseCommand {
  return { ownerOrgId, code: code.trim(), draft: toDraftContent(value) };
}

// ---- derived facts ---------------------------------------------------------------------------

/** A content lesson needs a block and its files; a quiz lesson needs its quiz. */
export function lessonProblem(lesson: LessonValue): string | null {
  return contentProblem(lesson) ?? scenarioProblem(lesson);
}

function contentProblem(lesson: LessonValue): string | null {
  if (lesson.lessonType === 'scorm')
    return lesson.scormPackageId ? null : 'Chưa chọn gói SCORM';
  if (lesson.lessonType === 'quiz') {
    return lesson.quizId ? null : 'Chưa chọn bài kiểm tra';
  }
  if (!lesson.blocks.length) return 'Thiếu nội dung';
  if (
    lesson.blocks.some(
      (block) => block.blockType === 'text' && !block.body.trim(),
    )
  ) {
    return 'Khối văn bản chưa có nội dung';
  }
  if (
    lesson.blocks.some(
      (block) => block.blockType === 'process' && !block.steps.length,
    )
  ) {
    return 'Khối quy trình chưa có bước';
  }
  const emptyFlow = lesson.blocks.find(
    (block) => block.blockType === 'flow' && !block.flow?.steps.length,
  );
  if (emptyFlow) {
    return `Khối Mô phỏng luồng “${emptyFlow.title}” chưa có bước chuyển nào.`;
  }
  const missing = lesson.blocks.find(
    (b) =>
      b.blockType !== 'attachment' &&
      FILE_USAGE[b.blockType] &&
      !b.assets.length,
  );
  return missing ? 'Thiếu tệp' : null;
}

/** The first thing a Kịch bản of the lesson misses, naming its block. */
function scenarioProblem(lesson: LessonValue): string | null {
  if (lesson.lessonType !== 'content') return null;
  for (const { title, flow, roleplay, completionMode } of lesson.blocks) {
    if (completionMode === 'roleplay' && !roleplay)
      return `Khối “${title}”: cần hoàn thành nhập vai nhưng chưa có Kịch bản.`;
    const [problem] = flow && roleplay ? roleplayProblems(flow, roleplay) : [];
    if (problem) return `Khối “${title}”: ${problem.message}`;
  }
  return null;
}

export interface DraftCheck {
  readonly label: string;
  readonly ok: boolean;
  /** The step that fixes it. */
  readonly step: number;
  /** Recommended, not required to publish. */
  readonly optional?: boolean;
}

/**
 * The chosen final exam must be published, or be a draft the course publish publishes with it: the
 * wizard's own (random pool). A closed one, or a draft the author selected questions for by hand,
 * is published on the quiz screen first.
 */
function finalExamCheck(
  exam: Pick<QuizSummary, 'status' | 'selectionMode'> | undefined,
): DraftCheck {
  const withCourse = exam?.status === 'DRAFT';
  return withCourse
    ? {
        label: 'Bài kiểm tra cuối khóa sẽ được xuất bản cùng khóa học',
        ok: true,
        step: 2,
      }
    : {
        label: 'Bài kiểm tra cuối khóa đã xuất bản',
        ok: exam?.status === 'PUBLISHED',
        step: 2,
      };
}

/** The mockup's "Kiểm tra trước khi xuất bản"; the server still checks on publish. */
export function draftChecks(
  value: CourseDraftValue,
  quizzes: readonly Pick<QuizSummary, 'id' | 'status' | 'selectionMode'>[] = [],
): readonly DraftCheck[] {
  const lessons = value.chapters.flatMap((c) => c.lessons);
  const finalQuizId = idOf(value.finalQuizId);
  const finalQuiz = quizzes.find((q) => q.id === finalQuizId);
  return [
    {
      label: 'Có tên khóa học và chương trình',
      ok: !!value.title.trim() && !!value.programId,
      step: 0,
    },
    { label: 'Có ít nhất 1 bài học', ok: lessons.length > 0, step: 1 },
    {
      label: 'Mọi bài học có nội dung, đủ tệp hoặc đã chọn bài kiểm tra',
      ok: lessons.every((l) => !contentProblem(l)),
      step: 1,
    },
    // Only for a course that has one: most courses never use Nhập vai.
    ...(lessons.some((l) =>
      l.blocks.some((b) => b.roleplay || b.completionMode === 'roleplay'),
    )
      ? [
          {
            label: 'Mọi Kịch bản Nhập vai có đủ nội dung và đáp án đúng',
            ok: lessons.every((l) => !scenarioProblem(l)),
            step: 1,
          },
        ]
      : []),
    {
      label: 'Có mục tiêu đầu ra (khuyến nghị)',
      ok: value.objectives.some((o) => o.trim()),
      step: 0,
      optional: true,
    },
    {
      label: 'Đã cấu hình bài kiểm tra cuối khóa (khuyến nghị)',
      ok: !!finalQuizId,
      step: 2,
      optional: true,
    },
    ...(finalQuizId ? [finalExamCheck(finalQuiz)] : []),
    { label: 'Đã chọn mức độ khóa học', ok: !!value.level, step: 0 },
  ];
}

export function draftTotals(value: CourseDraftValue) {
  const lessons = value.chapters.flatMap((c) => c.lessons);
  return {
    chapters: value.chapters.length,
    lessons: lessons.length,
    minutes: lessons.reduce((sum, l) => sum + (l.minutes || 0), 0),
  };
}
