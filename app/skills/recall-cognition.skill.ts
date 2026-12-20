import type { SkillDefinition } from '@fsiaonma/elpis';
import { researchSession } from '../cognition/session';

const recall: SkillDefinition = {
  name: 'recall_cognition',
  description:
    '读取本议题的长期记忆。section 可选 judgment（某条判断的证据与演变历史，需同时给出 id）、facts（已知事实）、hypotheses（未验证假设）、conflicts（相互冲突的证据）、evolution（最近的认知变化）、questions（待研究问题与盲区）。',
  inputSchema: {
    type: 'object',
    properties: {
      section: {
        type: 'string',
        description: 'judgment、facts、hypotheses、conflicts、evolution、questions 之一',
      },
      id: {
        type: 'string',
        description: 'section 为 judgment 时的判断编号，例如 J1。其他情况填空字符串',
      },
    },
    required: ['section', 'id'],
  },
  result: { compact: false, maxPayloadLength: 7000 },
  async execute(input, ctx) {
    return researchSession(ctx).recall(input);
  },
};

export default recall;
