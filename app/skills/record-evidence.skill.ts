import type { SkillDefinition } from '@fsiaonma/elpis';
import { researchSession } from '../cognition/session';

const recordEvidence: SkillDefinition = {
  name: 'record_evidence',
  description:
    '把一条论据登记为证据并返回证据编号。quote 必须逐字摘自该来源的标题、摘录或已读取的正文，系统会核对原文，对不上会报错。最终结论只能引用这里返回的编号。',
  inputSchema: {
    type: 'object',
    properties: {
      source: { type: 'string', description: '来源编号，例如 S3' },
      quote: {
        type: 'string',
        description: '原文片段，逐字摘录，不翻译不改写，不超过三百字',
      },
      claim: {
        type: 'string',
        description: '这段原文说明了什么，用一句中文概括',
      },
      kind: {
        type: 'string',
        description: 'fact、inference、prediction、opinion 之一',
      },
      judgment: {
        type: 'string',
        description: '相关的已有判断编号，例如 J2。与已有判断无关时填空字符串',
      },
      stance: {
        type: 'string',
        description: 'supports、extends、challenges、refutes 之一。没有 judgment 时填空字符串',
      },
    },
    required: ['source', 'quote', 'claim', 'kind', 'judgment', 'stance'],
  },
  result: { compact: false, maxPayloadLength: 900 },
  async execute(input, ctx) {
    return researchSession(ctx).recordEvidence(input);
  },
};

export default recordEvidence;
