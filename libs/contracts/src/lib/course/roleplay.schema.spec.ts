import { EnrollmentDetailSchema } from '../learner/learner.schema';
import { AuthoredLessonBlockSchema, LessonBlockSchema } from './course.schema';
import { RoleplaySchema, type Roleplay } from './roleplay.schema';

const roleplay: Roleplay = {
  version: 1,
  key: 'kich-ban-1',
  role: 'core',
  context: 'Khách chuyển 50 triệu.',
  decisions: [
    {
      id: 'd1',
      step: 's4',
      situation: null,
      prompt: 'Bạn làm gì tiếp?',
      options: [
        {
          id: 'o1',
          label: 'Kiểm tra số dư',
          target: null,
          right: true,
          consequence: 'Đủ điều kiện.',
          why: 'Kiểm tra trước khi ghi nợ.',
        },
      ],
    },
  ],
};

const block = {
  id: 1,
  lessonId: 2,
  blockType: 'flow',
  title: 'Chuyển tiền',
  completionMode: 'manual',
  sortNo: 0,
  rowVersion: 0,
};

describe('RoleplaySchema', () => {
  it('accepts an unfinished Kịch bản', () => {
    expect(
      RoleplaySchema.safeParse({
        ...roleplay,
        role: null,
        context: '',
        decisions: [{ ...roleplay.decisions[0], prompt: '', options: [] }],
      }).success,
    ).toBe(true);
  });

  it('refuses another version, a short key and a sixth option', () => {
    const [decision] = roleplay.decisions;
    for (const broken of [
      { ...roleplay, version: 2 },
      { ...roleplay, key: 'x' },
      {
        ...roleplay,
        decisions: [
          {
            ...decision,
            options: Array.from({ length: 6 }, () => decision.options[0]),
          },
        ],
      },
    ])
      expect(RoleplaySchema.safeParse(broken).success).toBe(false);
  });
});

describe('who reads the Kịch bản', () => {
  it('the author reads it on the block', () => {
    const read = AuthoredLessonBlockSchema.parse({
      ...block,
      hasRoleplay: true,
      roleplay,
    });
    expect(read.roleplay).toEqual(roleplay);
  });

  it('a learner block keeps only the flag, even when a key slips into the response', () => {
    const read = LessonBlockSchema.parse({
      ...block,
      hasRoleplay: true,
      roleplay,
    });
    expect(read.hasRoleplay).toBe(true);
    expect(read).not.toHaveProperty('roleplay');
  });

  it('the enrolment uses the learner block', () => {
    const { content } = EnrollmentDetailSchema.shape;
    const parsed =
      content.shape.chapters.element.shape.lessons.element.shape.blocks.element.shape.block.parse(
        { ...block, roleplay },
      );
    expect(parsed).not.toHaveProperty('roleplay');
  });

  it('a block of an older backend has no Nhập vai', () => {
    expect(LessonBlockSchema.parse(block).hasRoleplay).toBe(false);
  });
});
