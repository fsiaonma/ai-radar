import type { SkillDefinition } from '@fsiaonma/elpis';
import { researchSession } from '../cognition/session';

const searchSignals: SkillDefinition = {
  name: 'search_signals',
  description:
    '在 AI Radar 已采集的资讯库（近九十天）里按关键词检索更早或相关的报道，用于补充背景或寻找第二个独立来源。返回带编号的来源列表，可继续用 read_source 阅读或用 record_evidence 取证。',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: '两到五个关键词，用空格分隔，中英文均可',
      },
    },
    required: ['query'],
  },
  result: { compact: false, maxPayloadLength: 5000 },
  async execute(input, ctx) {
    return researchSession(ctx).searchSignals(input);
  },
};

export default searchSignals;
