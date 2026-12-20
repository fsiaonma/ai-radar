import type { SkillDefinition } from '@fsiaonma/elpis';
import { researchSession } from '../cognition/session';

const readSource: SkillDefinition = {
  name: 'read_source',
  description:
    '读取一个已列出来源的正文。ref 只能是 signals 或检索结果中的来源编号，不接受网址。focus 填写想找的关键词，返回相关段落。每轮阅读次数有限，只在摘录不足时使用。',
  inputSchema: {
    type: 'object',
    properties: {
      ref: { type: 'string', description: '来源编号，例如 S3' },
      focus: {
        type: 'string',
        description: '想在正文中查找的关键词，用空格分隔。没有则填空字符串',
      },
    },
    required: ['ref', 'focus'],
  },
  result: { compact: false, maxPayloadLength: 5200 },
  async execute(input, ctx) {
    return researchSession(ctx).readSource(input);
  },
};

export default readSource;
