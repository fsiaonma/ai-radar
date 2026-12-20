import type { SkillDefinition } from '@fsiaonma/elpis';
import { researchSession } from '../cognition/session';

const searchExternal: SkillDefinition = {
  name: 'search_external',
  description:
    '在资讯库之外寻找独立来源。source 为 hackernews 时检索近期被 Hacker News 收录的文章（第三方观察与从业者讨论），为 arxiv 时检索论文摘要（研究证据）。英文关键词效果更好。每轮次数有限。',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: '英文关键词' },
      source: { type: 'string', description: 'hackernews 或 arxiv' },
    },
    required: ['query', 'source'],
  },
  result: { compact: false, maxPayloadLength: 5000 },
  async execute(input, ctx) {
    return researchSession(ctx).searchExternal(input);
  },
};

export default searchExternal;
