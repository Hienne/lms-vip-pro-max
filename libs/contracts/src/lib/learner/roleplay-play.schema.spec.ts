import { toUrl } from '../http/endpoint';
import { roleplayEndpoints } from './roleplay-play.endpoints';
import { RoleplayPlaySchema } from './roleplay-play.schema';

const play = (extra: object = {}) => ({
  role: 'core',
  context: 'Khách chuyển 50 triệu.',
  decisions: [
    {
      id: 'd1',
      step: 's4',
      situation: null,
      prompt: '',
      options: [{ id: 'o1', label: 'Ghi nợ', target: 'so-cai', ...extra }],
    },
  ],
});

describe('Nhập vai as a learner receives it', () => {
  it('accepts the questions', () => {
    expect(RoleplayPlaySchema.safeParse(play()).success).toBe(true);
  });

  it.each([{ right: true }, { consequence: 'x' }, { why: 'x' }])(
    'refuses a response that carries the key: %o',
    (key) => {
      expect(RoleplayPlaySchema.safeParse(play(key)).success).toBe(false);
    },
  );

  it('builds the URLs', () => {
    const at = { lessonId: 4, blockId: 9 };
    expect(toUrl(roleplayEndpoints.play, at)).toBe(
      '/api/v1/me/lessons/4/blocks/9/roleplay',
    );
    expect(toUrl(roleplayEndpoints.answer, at)).toBe(
      '/api/v1/me/lessons/4/blocks/9/roleplay/answers',
    );
  });
});
