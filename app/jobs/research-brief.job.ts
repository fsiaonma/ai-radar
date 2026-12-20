import type { JobDefinition } from '@fsiaonma/elpis';
import { CognitionService, type ResearchInput } from '../modules/cognition/cognition.service';

// Regenerates today's brief from the research already recorded. No topic is researched.
const job: JobDefinition<ResearchInput> = {
  name: 'research-brief',
  run({ get, input, signal }) {
    return get(CognitionService).run({ ...input, briefOnly: true }, signal);
  },
};

export default job;
