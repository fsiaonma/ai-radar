import type { analyzeIssue } from '../app/analysis/analyst';

type Request = Parameters<typeof analyzeIssue>[0];
export type RadarTask = 'collect-news' | 'daily-report' | 'github-trending';
export interface BuildOptions {
  dir?: string;
  seedDir?: string;
  out?: string;
  offline?: boolean;
  now?: number;
  env?: NodeJS.ProcessEnv;
  collector?: (options: { signal?: AbortSignal }) => Promise<unknown>;
  trendingCollector?:
    | ((options: { previous?: unknown; now: number; signal?: AbortSignal }) => Promise<unknown>)
    | null;
  pageReader?:
    | ((url: string, options: { signal?: AbortSignal }) => Promise<{ text: string }>)
    | null;
}

export function build(
  options: BuildOptions & {
    task: RadarTask;
    signal: AbortSignal;
    analyze?: (issue: Request['issue'], history: Request['history']) => ReturnType<typeof analyzeIssue>;
    edit?: (packet: Record<string, unknown>) => Promise<string>;
    compose?: (packet: Record<string, unknown>) => Promise<string>;
  },
): Promise<unknown>;
