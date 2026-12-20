import type { JobDefinition } from '@fsiaonma/elpis';
import { CognitionService, type ResearchInput } from '../modules/cognition/cognition.service';

// Loads each topic's persisted cognition, lets the due Topic Agents research,
// then writes the updated state, the daily brief and the public snapshot.
const job: JobDefinition<ResearchInput> = {
  name: 'topic-research',
  run({ get, input, signal }) {
    return get(CognitionService).run(input, signal);
  },
};

export default job;
