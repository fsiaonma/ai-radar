import type { JobDefinition } from '@fsiaonma/elpis';
import type { BuildOptions, RadarTask } from '../../lib/store.mjs';
import { RadarService } from '../modules/radar/radar.service';

export function radarJob(name: RadarTask): JobDefinition<BuildOptions> {
  return {
    name,
    run({ get, input, signal }) {
      return get(RadarService).run(name, input, signal);
    },
  };
}
