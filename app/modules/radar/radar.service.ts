import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ConfigService, LangGraphOrchestratorService } from '@fsiaonma/elpis/nest';
import { analyzeIssue } from '../../analysis/analyst';
import type { BuildOptions, RadarTask } from '../../../lib/store.mjs';

@Injectable()
export class RadarService {
  constructor(
    private readonly config: ConfigService,
    private readonly modules: ModuleRef,
  ) {}

  async run(task: RadarTask, input: BuildOptions = {}, signal: AbortSignal) {
    const { build } = await import('../../../lib/store.mjs');
    const enabled = Boolean(this.config.get('ai.llm.models.daily.apiKey'));
    return build({
      ...input,
      task,
      signal,
      analyze:
        enabled && !input.offline && task !== 'github-trending'
          ? (issue, history) =>
              analyzeIssue({
                issue,
                history,
                orchestrator: this.modules.get(LangGraphOrchestratorService, { strict: false }),
                signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
              })
          : undefined,
    });
  }
}
