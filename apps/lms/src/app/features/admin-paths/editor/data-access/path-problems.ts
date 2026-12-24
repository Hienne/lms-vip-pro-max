import type { FieldError } from '@lms/contracts';

/** Messages by the row key of the stage or the id of the course they are about. */
export interface PathProblems {
  readonly stages: ReadonlyMap<string, string>;
  readonly courses: ReadonlyMap<number, string>;
}

/** The part of a stage that the positions in an error point into; a new stage has a row key but no id. */
interface PlacedStage {
  readonly key: string;
  readonly courses: readonly { readonly courseId: number }[];
}

const POSITION = /^stages\[(\d+)\]\.courses(?:\[(\d+)\])?$/;

/**
 * The server names a place by position, but rows move and go while the problems are being fixed, so
 * each message is tied to a key or an id. Errors about the path as a whole stay in the refusal's own message.
 */
export function locateProblems(
  errors: readonly FieldError[],
  stages: readonly PlacedStage[],
): PathProblems {
  const problems = {
    stages: new Map<string, string>(),
    courses: new Map<number, string>(),
  };
  for (const { field, message } of errors) {
    const [, stageAt, courseAt] = POSITION.exec(field) ?? [];
    const stage = stageAt === undefined ? undefined : stages[Number(stageAt)];
    if (!stage) continue;
    if (courseAt === undefined) {
      problems.stages.set(stage.key, message);
    } else {
      const course = stage.courses[Number(courseAt)];
      if (course) problems.courses.set(course.courseId, message);
    }
  }
  return problems;
}
