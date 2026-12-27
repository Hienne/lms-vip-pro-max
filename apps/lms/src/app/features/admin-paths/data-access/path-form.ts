import { validate, type SchemaPath } from '@angular/forms/signals';
import type {
  ManagedCourse,
  ManagedPath,
  SavePathCommand,
} from '@lms/contracts';

export interface StageValue {
  /** Identifies the row on screen while it moves; a new stage has no id yet. */
  readonly key: string;
  readonly stageId: number | null;
  readonly name: string;
  readonly description: string;
  /** Null for a stage without a due date. */
  readonly dueDays: number | null;
  readonly courses: readonly ManagedCourse[];
}

export interface PathValue {
  readonly name: string;
  readonly description: string;
  readonly stages: readonly StageValue[];
}

export const emptyPath: PathValue = { name: '', description: '', stages: [] };

export const newStage = (key: string): StageValue => ({
  key,
  stageId: null,
  name: '',
  description: '',
  dueDays: null,
  courses: [],
});

export const pathFormFrom = (path: ManagedPath): PathValue => ({
  name: path.name,
  description: path.description ?? '',
  stages: path.stages.map((stage) => ({
    key: `stage-${stage.stageId}`,
    stageId: stage.stageId,
    name: stage.name,
    description: stage.description ?? '',
    dueDays: stage.dueDays,
    courses: stage.courses,
  })),
});

/** What a save sends beside the version; also what tells whether the form has changes. */
export const pathFields = (
  value: PathValue,
): Omit<SavePathCommand, 'expectedVersion'> => ({
  name: value.name.trim(),
  description: value.description.trim() || null,
  stages: value.stages.map((stage) => ({
    stageId: stage.stageId,
    name: stage.name.trim(),
    description: stage.description.trim() || null,
    dueDays: stage.dueDays,
    courses: stage.courses.map(({ courseId, required }) => ({
      courseId,
      required,
    })),
  })),
});

/** `required` accepts spaces, which the server trims to nothing and refuses. */
export function requiredText(path: SchemaPath<string>, message: string): void {
  validate(path, ({ value }) =>
    value().trim() ? undefined : { kind: 'required', message },
  );
}
