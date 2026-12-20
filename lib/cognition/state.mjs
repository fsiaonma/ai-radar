// One cognitive profile per topic, stored as plain JSON so git is the version history.
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { envSecrets, findSecrets } from './sanitize.mjs';

export const SCHEMA = 1;

export function createState(topic, now) {
  const at = new Date(now).toISOString();
  const state = {
    schema: SCHEMA,
    topic: {
      id: topic.id,
      title: topic.title,
      definition: topic.definition,
      goal: topic.goal,
    },
    version: 0,
    createdAt: at,
    updatedAt: at,
    // Distinct lists keep facts, inferences (judgments), predictions and opinions apart.
    judgments: [],
    facts: [],
    hypotheses: [],
    conflicts: [],
    blindSpots: [],
    questions: [],
    evolution: [],
    lastResearch: null,
    runs: { count: 0, lastRunAt: null, lastSuccessAt: null, failures: null },
    seen: [],
    humanInputs: [],
    counters: { J: 0, F: 0, H: 0, C: 0, B: 0, Q: 0, V: 0 },
  };
  for (const text of topic.coreQuestions) addQuestion(state, { text, origin: 'config' }, at);
  for (const statement of topic.priors)
    state.hypotheses.push({
      id: nextId(state, 'H'),
      statement,
      kind: 'inference',
      origin: 'config',
      status: 'open',
      evidence: [],
      addedAt: at,
      updatedAt: at,
    });
  return state;
}

export function nextId(state, prefix) {
  state.counters[prefix] = (state.counters[prefix] || 0) + 1;
  return prefix + state.counters[prefix];
}

export const sameText = (a, b) =>
  a.replace(/[\s，。、,.!！?？：:；;]/g, '').toLowerCase() ===
  b.replace(/[\s，。、,.!！?？：:；;]/g, '').toLowerCase();

export function addQuestion(state, { text, origin, about, author, inputId }, at) {
  if (state.questions.some((q) => sameText(q.text, text))) return null;
  const question = {
    id: nextId(state, 'Q'),
    text,
    origin,
    status: 'open',
    addedAt: at,
    ...(about ? { about } : {}),
    ...(author ? { author } : {}),
    ...(inputId ? { inputId } : {}),
  };
  state.questions.push(question);
  return question;
}

// Keep the configured charter current, and fold in human input exactly once per id.
export function syncState(state, topic, human, now) {
  const at = new Date(now).toISOString();
  let changed = false;
  const charter = {
    id: topic.id,
    title: topic.title,
    definition: topic.definition,
    goal: topic.goal,
  };
  if (JSON.stringify(state.topic) !== JSON.stringify(charter)) {
    state.topic = charter;
    changed = true;
  }
  for (const text of topic.coreQuestions)
    if (addQuestion(state, { text, origin: 'config' }, at)) changed = true;
  for (const entry of human) {
    if (entry.topic !== topic.id && entry.topic !== '*') continue;
    if (state.humanInputs.includes(entry.id)) continue;
    state.humanInputs.push(entry.id);
    changed = true;
    if (entry.type === 'judgment') {
      if (state.hypotheses.some((h) => sameText(h.statement, entry.text))) continue;
      // A professional view is an opinion until evidence supports it.
      state.hypotheses.push({
        id: nextId(state, 'H'),
        statement: entry.text,
        kind: 'opinion',
        origin: 'human',
        author: entry.author,
        inputId: entry.id,
        status: 'open',
        evidence: [],
        addedAt: at,
        updatedAt: at,
      });
    } else {
      const about =
        entry.about && state.judgments.some((j) => j.id === entry.about) ? entry.about : undefined;
      addQuestion(
        state,
        {
          text: entry.type === 'feedback' ? '人工反馈待核查：' + entry.text : entry.text,
          origin: 'human',
          about,
          author: entry.author,
          inputId: entry.id,
        },
        at,
      );
    }
  }
  if (changed) state.updatedAt = at;
  return changed;
}

export function validateState(state, id) {
  const lists = [
    'judgments',
    'facts',
    'hypotheses',
    'conflicts',
    'blindSpots',
    'questions',
    'evolution',
    'seen',
    'humanInputs',
  ];
  if (
    !state ||
    state.schema !== SCHEMA ||
    state.topic?.id !== id ||
    !Number.isSafeInteger(state.version) ||
    !lists.every((key) => Array.isArray(state[key])) ||
    !state.counters ||
    !state.runs
  )
    throw new Error('认知状态损坏：' + id);
  return state;
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function writeJson(path, data) {
  const temp = path + '.' + process.pid + '.tmp';
  await mkdir(dirname(path), { recursive: true });
  const text = JSON.stringify(data, null, 1) + '\n';
  // Everything written here is later pushed to a public branch.
  if (findSecrets(text, envSecrets()).length) throw new Error('认知状态疑似包含凭据，拒绝写入');
  try {
    await writeFile(temp, text, 'utf8');
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

const topicDir = (dir, id) => join(dir, 'topics', id);

export async function loadTopicState(dir, topic, now) {
  const base = topicDir(dir, topic.id);
  const saved = await readJson(join(base, 'state.json'), null);
  return {
    state: saved ? validateState(saved, topic.id) : createState(topic, now),
    evidence: await readJson(join(base, 'evidence.json'), []),
    runs: await readJson(join(base, 'runs.json'), []),
    fresh: !saved,
  };
}

// Evidence and the run log land first. The state that references them is renamed last,
// so a crash can leave unreferenced evidence but never a dangling reference.
export async function saveTopicState(dir, id, { state, evidence, runs }) {
  const base = topicDir(dir, id);
  if (evidence) await writeJson(join(base, 'evidence.json'), evidence);
  if (runs) await writeJson(join(base, 'runs.json'), runs.slice(0, 60));
  if (state) await writeJson(join(base, 'state.json'), state);
}

export async function loadManifest(dir) {
  const manifest = await readJson(join(dir, 'manifest.json'), null);
  return manifest?.schema === SCHEMA
    ? manifest
    : { schema: SCHEMA, usage: null, updatedAt: null, briefs: [] };
}

export const saveManifest = (dir, manifest) => writeJson(join(dir, 'manifest.json'), manifest);
export const loadBrief = (dir, date) => readJson(join(dir, 'briefs', date + '.json'), null);
export const saveBrief = (dir, brief) => writeJson(join(dir, 'briefs', brief.date + '.json'), brief);
