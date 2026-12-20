import type { SkillContext } from '@fsiaonma/elpis';
import type { ResearchSession } from '../../lib/cognition/index.mjs';

// The research skills are stateless. The state of the run they act on travels through
// Elpis RunOptions.context, so the same skills serve every topic.
export function researchSession(ctx: SkillContext): ResearchSession {
  ctx.signal?.throwIfAborted();
  const session = ctx.context?.research as ResearchSession | undefined;
  if (!session || typeof session.recordEvidence !== 'function') {
    throw new Error('该技能只能在议题研究运行中使用');
  }
  return session;
}
