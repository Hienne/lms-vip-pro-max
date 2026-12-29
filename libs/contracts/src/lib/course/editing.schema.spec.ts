import { EditingEventSchema } from './editing.schema';

describe('EditingEventSchema', () => {
  it('reads the messages the backend sends', () => {
    const people = {
      t: 'people',
      people: [{ name: 'Lan', me: true, lessons: [4] }],
    };
    expect(EditingEventSchema.parse(people)).toEqual(people);
    expect(EditingEventSchema.parse({ t: 'saved', version: 7 })).toEqual({
      t: 'saved',
      version: 7,
    });
  });

  it('ignores a message of a newer backend but refuses a broken one it knows', () => {
    expect(EditingEventSchema.parse({ t: 'later', x: 1 })).toEqual({
      t: 'unknown',
    });
    expect(EditingEventSchema.safeParse({ t: 'saved' }).success).toBe(false);
  });
});
