import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  ConfigService,
  LangGraphOrchestratorService,
  runAssertions,
  type RunResult,
  type Step,
} from '@fsiaonma/elpis/nest';
import brief from '../../agents/brief-editor.agent';
import editor from '../../agents/news-editor.agent';
import reviewer from '../../agents/cognition-reviewer.agent';
import { topicAgentName } from '../../cognition/topic-agent';
import type { AgentOutcome, CycleOptions, Usage } from '../../../lib/cognition/index.mjs';

export interface ResearchInput {
  publishReadings?: (ask: (packet: Record<string, unknown>) => Promise<string>, snapshot: unknown) => Promise<void>;
  /** Working copy of the cognitive state. Restored from and saved to the data branch. */
  dir?: string;
  /** Where to write cognition.json, cognition.js and the Markdown exports. */
  out?: string;
  items?: unknown[];
  now?: number;
  force?: boolean;
  only?: string;
  offline?: boolean;
  briefOnly?: boolean;
  /** Research shipped with the project, used once when dir is empty. */
  seedDir?: string;
  topicsDir?: string;
  settingsPath?: string;
  humanInputPath?: string;
  settings?: Record<string, number | boolean>;
}

type ResearchRequest = Parameters<NonNullable<CycleOptions['research']>>[0];

function fail(code: string): never {
  throw Object.assign(new Error('议题研究未完成'), { code });
}

const sum = (a?: Usage, b?: Usage): Usage | undefined =>
  a && b
    ? {
        inputTokens: a.inputTokens + b.inputTokens,
        outputTokens: a.outputTokens + b.outputTokens,
        totalTokens: a.totalTokens + b.totalTokens,
      }
    : (a ?? b);

// Elpis stops at maxIterations with a placeholder answer recorded on the observe node.
const finished = (run: RunResult) =>
  run.steps.some((step) => step.type === 'final' && step.node !== 'observe') && run.output.trim() !== '';

// What stays in the public run log: the shape of the run, not model text.
function outline(steps: Step[]) {
  return steps
    .filter((step) => step.type !== 'observe')
    .slice(0, 80)
    .map((step) => ({
      type: step.type,
      iteration: step.iteration,
      ...(typeof step.name === 'string' ? { name: step.name } : {}),
      ...(step.type === 'skill' || step.type === 'tool' ? { ok: !step.error } : {}),
    }));
}

@Injectable()
export class CognitionService {
  constructor(
    private readonly config: ConfigService,
    private readonly modules: ModuleRef,
  ) {}

  private get orchestrator() {
    return this.modules.get(LangGraphOrchestratorService, { strict: false });
  }

  async run(input: ResearchInput = {}, signal: AbortSignal) {
    const lib = await import('../../../lib/cognition/index.mjs');
    const dir = input.dir ?? lib.defaultCognitionDir;
    const now = input.now ?? Date.now();
    await lib.bootstrapCognition(dir, input.seedDir);
    const topics = await lib.loadTopics(input.topicsDir);
    const settings = {
      ...(await lib.loadSettings(input.settingsPath)),
      ...input.settings,
    };
    const human = await lib.loadHumanInput(input.humanInputPath);
    // Without a key the site still builds from the last persisted state.
    const enabled = !input.offline && Boolean(this.config.get('ai.llm.models.research.apiKey'));
    const cycle = input.briefOnly
      ? null
      : await lib.runResearchCycle({
          dir,
          topics,
          settings,
          human,
          items: input.items ?? [],
          now,
          force: input.force,
          only: input.only,
          signal,
          research: enabled ? (request) => this.research(request) : undefined,
          review: enabled
            ? ({ topic, packet, signal: limit }) =>
                this.ask(reviewer.name, { topic: topic.title, changes: packet }, limit)
            : undefined,
        });
    const report = await lib.runBrief({
      dir,
      topics,
      now,
      force: input.briefOnly,
      signal,
      edit: enabled
        ? (request) => this.ask(brief.name, request, AbortSignal.any([signal, AbortSignal.timeout(120_000)]))
        : undefined,
    });
    const snapshot = await lib.cognitionSnapshot({ dir, topics, now });
    if (input.out) await lib.writeCognitionFiles(input.out, snapshot);
    if (input.publishReadings && !input.offline && this.config.get('ai.llm.models.daily.apiKey')) {
      await input.publishReadings(async (packet) => {
        const result = await this.ask(editor.name, packet, AbortSignal.any([signal, AbortSignal.timeout(90000)]));
        return result.output;
      }, snapshot);
    }
    return { cycle, brief: report, snapshot };
  }

  // One Topic Agent run: plan, call research skills, observe, and end with a proposal.
  private async research({ topic, session, input, signal }: ResearchRequest): Promise<AgentOutcome> {
    const agent = topicAgentName(topic.id);
    let run = await this.orchestrator.run(agent, input, {
      context: { research: session },
      signal,
    });
    signal.throwIfAborted();
    let usage = run.usage;
    const steps = outline(run.steps);
    if (run.steps.some((step) => step.type === 'guardrail')) fail('RUN_BLOCKED');
    if (!finished(run)) {
      // Out of steps. If quotations were recorded, ask once for a conclusion from them alone.
      if (!session.created.length) fail('RUN_UNFINISHED');
      const { cognition, today } = input as {
        cognition: unknown;
        today: string;
      };
      run = await this.orchestrator.run(
        agent,
        {
          mode: 'finalize',
          today,
          cognition,
          evidence: session.evidenceBriefs(),
        },
        { context: { research: session }, signal },
      );
      signal.throwIfAborted();
      usage = sum(usage, run.usage);
      steps.push(...outline(run.steps));
      if (!finished(run)) fail('RUN_UNFINISHED');
    }
    // The same assertions an Elpis eval would apply to a recorded run.
    const assertions = runAssertions(
      {
        output: run.output,
        steps: run.steps as unknown as Record<string, unknown>[],
      },
      { outputNotEmpty: true, guardrailBlocked: false },
    );
    if (!assertions.pass) fail('RUN_ASSERTION');
    return { output: run.output, runId: run.runId, usage, steps, assertions };
  }

  // Reviewer and editor: a single call, no tools.
  private async ask(agent: string, input: unknown, signal: AbortSignal): Promise<AgentOutcome> {
    const run = await this.orchestrator.run(agent, input, { signal });
    signal.throwIfAborted();
    if (run.steps.some((step) => step.type === 'guardrail')) fail('RUN_BLOCKED');
    if (!finished(run)) fail('RUN_UNFINISHED');
    return { output: run.output, runId: run.runId, usage: run.usage };
  }
}
