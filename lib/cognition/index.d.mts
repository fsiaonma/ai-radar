export interface Usage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}
export interface Topic {
  id: string;
  title: string;
  definition: string;
  goal: string;
  coreQuestions: string[];
  scope: { description: string };
  cadenceHours: number;
  tags: string[];
}
export interface Settings {
  maxSteps: number;
  maxToolCalls: number;
  [key: string]: number | boolean;
}
/** One research run of one topic. Skills reach it through RunOptions.context. */
export interface ResearchSession {
  created: string[];
  evidenceBriefs(): unknown[];
  recall(input: unknown): unknown;
  searchSignals(input: unknown): unknown;
  searchExternal(input: unknown): Promise<unknown>;
  readSource(input: unknown): Promise<unknown>;
  recordEvidence(input: unknown): unknown;
}
export interface AgentOutcome {
  output: string;
  runId?: string;
  usage?: Usage;
  steps?: unknown[];
  assertions?: unknown;
}
export interface CycleOptions {
  dir: string;
  topics: Topic[];
  settings: Settings;
  human?: unknown[];
  items?: unknown[];
  now?: number;
  force?: boolean;
  only?: string;
  signal?: AbortSignal;
  research?: (request: {
    topic: Topic;
    session: ResearchSession;
    input: unknown;
    signal: AbortSignal;
  }) => Promise<AgentOutcome>;
  review?: (request: { topic: Topic; packet: unknown[]; signal: AbortSignal }) => Promise<AgentOutcome>;
}
export interface CycleResult {
  results: { topic: string; outcome: string; [key: string]: unknown }[];
  usage: { date: string; tokens: number; runs: number };
}
export function runResearchCycle(options: CycleOptions): Promise<CycleResult>;
export function runBrief(options: {
  dir: string;
  topics: Topic[];
  now?: number;
  force?: boolean;
  signal?: AbortSignal;
  edit?: (request: { date: string; material: unknown[] }) => Promise<AgentOutcome>;
}): Promise<unknown>;
export function cognitionSnapshot(options: { dir: string; topics: Topic[]; now?: number }): Promise<unknown>;
export function writeCognitionFiles(out: string, snapshot: unknown): Promise<unknown>;
export function loadTopics(dir?: string): Promise<Topic[]>;
export function loadSettings(path?: string): Promise<Settings>;
export function loadHumanInput(path?: string): Promise<unknown[]>;
export const defaultCognitionDir: string;
export const seedCognitionDir: string;
export const topicsDir: string;
export function bootstrapCognition(dir: string, seed?: string): Promise<boolean>;
export function researchSummary(result: unknown, topics?: Topic[]): string;
export function failureReason(error: unknown): string;
