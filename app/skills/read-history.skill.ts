import type { SkillDefinition } from '@fsiaonma/elpis';

const readHistory: SkillDefinition = {
  name: 'read_history',
  description: '只读查看本期之前最近七期以内的标题和首条行动建议，用于避免重复推荐。不接受参数。',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  // The caller already bounds and redacts this projection. Preserve titles and actions.
  result: { compact: false },
  async execute(input, { context, signal }) {
    signal?.throwIfAborted();
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length) {
      throw new Error('read_history 不接受参数');
    }
    return context?.radarHistory ?? [];
  },
};

export default readHistory;
