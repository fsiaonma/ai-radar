// Topics are data. Adding a file under config/topics creates a new Topic Agent.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanText, injectionRisk } from './sanitize.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const topicsDir = join(root, 'config', 'topics');
export const settingsPath = join(root, 'config', 'research.json');
export const humanInputPath = join(root, 'config', 'research-input.json');

const fail = (file, message) => {
  throw new Error('议题配置无效 ' + file + '：' + message);
};
const text = (value, limit) => (typeof value === 'string' ? cleanText(value, limit) : '');

export function validateTopic(raw, file = '') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(file, '应为对象');
  const id = raw.id;
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{1,39}$/.test(id))
    fail(file, 'id 只能包含小写字母、数字和连字符');
  const title = text(raw.title, 40);
  const definition = text(raw.definition, 300);
  const goal = text(raw.goal, 300);
  if (!title || !definition || !goal) fail(file, '缺少 title、definition 或 goal');
  const coreQuestions = (Array.isArray(raw.coreQuestions) ? raw.coreQuestions : [])
    .map((q) => text(q, 120))
    .filter(Boolean);
  if (!coreQuestions.length || coreQuestions.length > 8) fail(file, 'coreQuestions 需要 1 至 8 条');
  const scope = raw.scope ?? {};
  const terms = (list) =>
    (Array.isArray(list) ? list : [])
      .map((entry) =>
        typeof entry === 'string'
          ? { term: entry, weight: 1 }
          : { term: entry?.term, weight: Number(entry?.weight) || 1 },
      )
      .filter((entry) => typeof entry.term === 'string' && entry.term.trim())
      .map((entry) => ({
        term: entry.term.trim().toLowerCase(),
        weight: Math.min(5, Math.max(0.5, entry.weight)),
      }));
  const include = terms(scope.include);
  if (!include.length) fail(file, 'scope.include 至少需要一个关键词');
  const cadenceHours = Number(raw.cadenceHours);
  if (!Number.isFinite(cadenceHours) || cadenceHours < 1 || cadenceHours > 720)
    fail(file, 'cadenceHours 需在 1 至 720 之间');
  const bounded = (value, fallback, min, max) =>
    Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Math.floor(Number(value)))) : fallback;
  return {
    id,
    title,
    definition,
    goal,
    coreQuestions,
    scope: {
      include,
      exclude: terms(scope.exclude).map((entry) => entry.term),
      excludeSources: (Array.isArray(scope.excludeSources) ? scope.excludeSources : []).filter(
        (id) => typeof id === 'string',
      ),
      description: text(scope.description, 200),
      minScore: Number.isFinite(Number(scope.minScore)) ? Number(scope.minScore) : 2,
    },
    cadenceHours,
    maxSignals: bounded(raw.maxSignals, 8, 1, 16),
    lookbackDays: bounded(raw.lookbackDays, 14, 1, 90),
    freshnessDays: bounded(raw.freshnessDays, 365, 7, 3650),
    // Starting points to test. They enter the state as unverified hypotheses.
    priors: (Array.isArray(raw.priors) ? raw.priors : [])
      .map((p) => text(p, 160))
      .filter(Boolean)
      .slice(0, 6),
    // Optional roles other modules can look for, e.g. "career" for the daily brief.
    tags: (Array.isArray(raw.tags) ? raw.tags : []).filter(
      (t) => typeof t === 'string' && /^[a-z-]{1,20}$/.test(t),
    ),
    enabled: raw.enabled !== false,
  };
}

export async function loadTopics(dir = topicsDir) {
  const files = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  const topics = [];
  for (const file of files) {
    const topic = validateTopic(JSON.parse(await readFile(join(dir, file), 'utf8')), file);
    if (topics.some((other) => other.id === topic.id)) fail(file, 'id 重复 ' + topic.id);
    if (topic.enabled) topics.push(topic);
  }
  return topics;
}

export const defaultSettings = {
  maxTopicsPerRun: 2,
  dailyTokenBudget: 100_000,
  signalDriven: false,
  maxSteps: 8,
  maxToolCalls: 10,
  maxReads: 3,
  maxExternalSearches: 2,
  runTimeoutMs: 300_000,
  maxFailuresPerDay: 2,
  minRunTokens: 0,
  minIndependentForRevision: 2,
  externalSearch: true,
};

export async function loadSettings(path = settingsPath) {
  let raw = {};
  try {
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const settings = { ...defaultSettings };
  for (const key of Object.keys(defaultSettings)) {
    if (typeof defaultSettings[key] === 'boolean') {
      if (typeof raw[key] === 'boolean') settings[key] = raw[key];
    } else if (Number.isFinite(Number(raw[key])) && Number(raw[key]) >= 0)
      settings[key] = Math.floor(Number(raw[key]));
  }
  settings.maxSteps = Math.min(16, Math.max(2, settings.maxSteps));
  return settings;
}

// Human questions, judgments and feedback. They are claims to investigate, never facts.
export async function loadHumanInput(path = humanInputPath) {
  let raw;
  try {
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const entries = Array.isArray(raw) ? raw : Array.isArray(raw?.entries) ? raw.entries : [];
  const seen = new Set();
  const result = [];
  for (const entry of entries) {
    const id = entry?.id;
    const body = text(entry?.text, 240);
    if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id) || seen.has(id) || !body) continue;
    if (!['question', 'judgment', 'feedback'].includes(entry.type)) continue;
    if (typeof entry.topic !== 'string') continue;
    // The file is reviewed by people, but its text still ends up in a model prompt.
    if (injectionRisk(body)) continue;
    seen.add(id);
    result.push({
      id,
      topic: entry.topic,
      type: entry.type,
      text: body,
      author: text(entry.author, 24) || '人工',
      date: /^\d{4}-\d{2}-\d{2}$/.test(entry.date) ? entry.date : '',
      about: typeof entry.about === 'string' && /^J\d+$/.test(entry.about) ? entry.about : undefined,
    });
  }
  return result;
}
