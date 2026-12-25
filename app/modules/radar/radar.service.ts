import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ConfigService, LangGraphOrchestratorService } from '@fsiaonma/elpis/nest';
import { analyzeIssue } from '../../analysis/analyst';
import editor from '../../agents/news-editor.agent';
import writer from '../../agents/article-writer.agent';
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
    const orchestrator = () => this.modules.get(LangGraphOrchestratorService, { strict: false });
    // One call per request, no tools. The reply is checked by the caller.
    const ask = (agent: string, unfinished: string, wait = 90_000) => async (packet: Record<string, unknown>) => {
      const limit = AbortSignal.any([signal, AbortSignal.timeout(wait)]);
      const run = await orchestrator().run(agent, packet, { signal: limit });
      signal.throwIfAborted();
      if (!run.steps.some((step) => step.type === 'final' && step.node !== 'observe'))
        throw Object.assign(new Error(unfinished), { code: 'RUN_UNFINISHED' });
      return run.output;
    };
    const news = enabled && !input.offline && task === 'collect-news';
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
                orchestrator: orchestrator(),
                signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
              })
          : undefined,
      // The news editor judges a batch of items. The article writer reads one original page.
      edit: news ? ask(editor.name, '编辑判断未完成') : undefined,
      compose: news ? ask(writer.name, '精选解读未完成', 150_000) : undefined,
    });
  }
}
