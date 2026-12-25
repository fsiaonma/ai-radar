import type { LangGraphOrchestratorService } from '@fsiaonma/elpis/nest';
import analyst, { careerRoles } from '../agents/industry-analyst.agent';

type Story = { id: string; title: string; summary?: string; sourceName?: string };
type Issue = {
  date: string;
  stories: readonly Story[];
  analysis?: { actions: readonly { action: string }[] };
  careerRequested?: boolean;
  retryGuide?: boolean;
  hiring?: { examples: readonly { role: string; title: string }[] } | null;
  market?: { dates: readonly string[]; values: readonly number[] } | null;
};

function check(ok: unknown, code = 'GUIDE_FORMAT'): asserts ok {
  if (!ok) throw Object.assign(new Error('日报解读未通过校验'), { code });
}

function fields(value: unknown, allowed: string[]): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).every((key) => allowed.includes(key)));
}

function text(value: unknown, limit: number, refs: string[] = []): string {
  check(typeof value === 'string' && /\p{Script=Han}/u.test(value), 'GUIDE_LANGUAGE');
  // Remove redundant inline citations only when the structured refs confirm the same ID.
  const clean = value
    .replace(/\[(S\d+)\]|【(S\d+)】/g, (label, square, wide) => (refs.includes(square ?? wide) ? '' : label))
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();
  check(
    !/[<>\p{Cc}\p{Cf}]|https?:|javascript:|data:|mailto:|file:|www\.|\/\/|\]\s*\(|```/iu.test(clean),
    'GUIDE_UNSAFE',
  );
  check([...clean].length <= limit, 'GUIDE_LENGTH');
  check(!/\bS[0-9]+\b/u.test(clean), 'GUIDE_REFS');
  return clean;
}

// Send only public excerpts. Never pass links, caches or arbitrary source fields to the model.
function excerpt(value: string | undefined, limit: number) {
  const clean = (value || '')
    .replace(/https?:\/\/\S+|www\.\S+|<[^>]*>/gi, ' ')
    .replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ')
    .trim();
  return [...clean].slice(0, limit).join('');
}

function evidence(issue: Issue) {
  check(/^\d{4}-\d{2}-\d{2}$/.test(issue.date) && issue.stories.length > 0 && issue.stories.length <= 20);
  const stories = issue.stories.map(({ id, title, summary, sourceName }) => ({
    id,
    title: excerpt(title, 240),
    summary: excerpt(summary, 400),
    sourceName: excerpt(sourceName, 64),
  }));
  check(stories.every((s) => typeof s.id === 'string' && /^[\w-]{1,64}$/.test(s.id) && s.title));
  check(new Set(stories.map((s) => s.id)).size === stories.length);
  return stories;
}

function parseReply(raw: string): unknown {
  check(raw.length <= 6000);
  // Only unwrap a single complete Markdown block. Never extract JSON from surrounding prose.
  const input = raw.trim();
  const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(input);
  try {
    return JSON.parse(fenced?.[1] ?? input);
  } catch {
    // SyntaxError may include untrusted output. Avoid copying it to logs.
    throw Object.assign(new Error('日报解读不是有效的 JSON'), { code: 'GUIDE_JSON' });
  }
}

const guideFields = ['summary', 'refs', 'actions', 'watch', 'career'];

// Jobs are a small convenience sample. The deterministic report owns counts,
// employer links and comparisons. The model gets only the types of work listed.
function hiringExamples(hiring: Issue['hiring']) {
  return (hiring?.examples ?? [])
    .slice(0, 6)
    .filter((item) => careerRoles.some((role) => role === item.role))
    .map(({ role, title }) => ({ role, title: excerpt(title, 90) }))
    .filter(({ title }) => title);
}

// Preserve the observation date: the US posting index can lag the news date.
function marketContext({ market, date }: Issue) {
  if (!market || market.dates.length !== 31 || market.values.length !== 31) return;
  const { dates, values } = market;
  const end = Date.parse(dates[30]);
  if (!Number.isFinite(end) || end > Date.parse(date) || !values.every(Number.isFinite)) return;
  if (dates.some((d, i) => d !== new Date(end - (30 - i) * 86400000).toISOString().slice(0, 10))) return;
  const direction = (days: number) => {
    const diff = values[30] - values[30 - days];
    return Math.abs(diff) < 0.5 ? '小幅波动' : diff > 0 ? '走高' : '走低';
  };
  return { asOf: dates[30], week: direction(7), month: direction(30) };
}

export function validateAnalysis(raw: unknown, issue: Issue) {
  return readAnalysis(raw, issue, false);
}

function readAnalysis(raw: unknown, issue: Issue, filterCareer: boolean) {
  const stories = evidence(issue);
  if (typeof raw === 'string') raw = parseReply(raw);
  function references(ids: unknown, min = 1): string[] {
    check(Array.isArray(ids) && ids.length >= min && ids.length <= stories.length, 'GUIDE_REFS');
    check(
      new Set(ids).size === ids.length && ids.every((id) => stories.some((s) => s.id === id)),
      'GUIDE_REFS',
    );
    return [...ids];
  }
  // Do not allow unsupported versions, response codes or other numeric claims. A number
  // is supported when this edition prints it: product names such as a model version are
  // often repeated from a neighbouring story, which is not an invention.
  const numbers = (s: string) => s.normalize('NFKC').match(/\d+(?:\.\d+)*/g) ?? [];
  const known = new Set(stories.flatMap((s) => numbers(s.title + ' ' + s.summary)));
  // Advice needs small planning quantities ("2 周内做 1 个项目") that no story prints.
  // A whole number up to 100 directly followed by a time or count unit is a plan, not a
  // claim about the world. Versions, decimals, percentages and larger figures stay strict.
  const plans = (s: string) =>
    s
      .normalize('NFKC')
      .replace(
        /(?<![\d.])(?:100|[1-9]?\d)\s*(?=(?:个月|个|天|周|日内|小时|分钟|次|步|项|条|种|类|份|轮|篇|套|(?:到|至|[-~–])\s*\d))(?![\d.%])/gu,
        ' ',
      );
  function checkNumbers(value: string, _ids: string[]) {
    check(
      numbers(plans(value)).every((n) => known.has(n)),
      'GUIDE_NUMBERS',
    );
  }
  // One unsupported sentence in a long career report need not discard the other
  // independent advice. Drop whole sentences only, never rewrite a number or a
  // citation. Missing fields still fail. Published reports always use strict mode.
  function paragraph(value: unknown, limit: number, ids: string[]) {
    const clean = text(value, limit, ids);
    if (!filterCareer) return clean;
    const sentences = clean.split(/(?<=[。！？])/u);
    const accepted = sentences.filter((sentence) => {
      try {
        checkNumbers(sentence, ids);
        return true;
      } catch {
        return false;
      }
    });
    if (sentences.length === accepted.length) return clean;
    const remainder = accepted.join('').trim();
    check(remainder.length >= 18 && /[。！？]$/u.test(remainder), 'GUIDE_NUMBERS');
    return text(remainder, limit, ids);
  }
  function careerReport(value: unknown) {
    fields(value, ['outlook', 'skills', 'plan', 'refs', 'roles']);
    const ids = references(value.refs, Math.min(2, stories.length));
    const outlook = paragraph(value.outlook, 420, ids);
    const skills = paragraph(value.skills, 280, ids);
    const plan = paragraph(value.plan, 280, ids);
    checkNumbers([outlook, skills, plan].join(' '), ids);
    const listed = value.roles;
    const expected =
      Array.isArray(listed) && listed.length === careerRoles.length
        ? careerRoles
        : Array.isArray(listed) &&
            !issue.careerRequested &&
            listed.length === careerRoles.length - 1
          ? careerRoles.slice(0, -1)
          : null;
    check(expected);
    check(Array.isArray(listed));
    const roles = listed.map((row) => {
      fields(row, ['name', 'impact', 'project', 'refs']);
      const name = expected.find((role) => role === row.name || (role === 'AI 应用' && row.name === 'AI应用'));
      check(name);
      const refs = references(row.refs);
      const impact = paragraph(row.impact, 180, refs);
      const project = paragraph(row.project, 180, refs);
      checkNumbers([impact, project].join(' '), refs);
      return { name, impact, project, refs };
    });
    check(new Set(roles.map((role) => role.name)).size === expected.length);
    roles.sort((a, b) => careerRoles.indexOf(a.name) - careerRoles.indexOf(b.name));
    return { outlook, skills, plan, refs: ids, roles };
  }
  fields(raw, guideFields);
  const refs = references(raw.refs, Math.min(2, stories.length));
  const summary = text(raw.summary, 180, refs);
  checkNumbers(summary, refs);
  check(Array.isArray(raw.actions) && raw.actions.length >= 1 && raw.actions.length <= 3);
  const actions = raw.actions.map((item) => {
    fields(item, ['audience', 'action', 'verify', 'refs']);
    const sources = references(item.refs);
    const action = {
      audience: text(item.audience, 48),
      action: text(item.action, 160, sources),
      verify: text(item.verify, 120, sources),
      refs: sources,
    };
    checkNumbers([action.audience, action.action, action.verify].join(' '), action.refs);
    return action;
  });
  check(new Set(actions.map((item) => item.action)).size === actions.length);
  const watch =
    raw.watch == null || (typeof raw.watch === 'string' && !raw.watch.trim())
      ? undefined
      : text(raw.watch, 100);
  if (watch)
    checkNumbers(
      watch,
      stories.map((s) => s.id),
    );
  // Historical guides predate the career section. A fresh run
  // explicitly requesting it must not accidentally cache a partial report.
  const career = raw.career !== undefined || issue.careerRequested ? careerReport(raw.career) : undefined;
  return { summary, refs, actions, ...(watch ? { watch } : {}), ...(career ? { career } : {}) };
}

// The model may supply an invalid optional note or one bad suggestion. Only publish
// independently validated actions with the original, fully validated summary and refs.
function validatedReply(output: string, issue: Issue) {
  const candidate = parseReply(output);
  try {
    return validateAnalysis(candidate, issue);
  } catch (error) {
    fields(candidate, guideFields);
    if (!Array.isArray(candidate.actions) || candidate.actions.length > 3) throw error;
    const { summary, refs, career } = candidate;
    const actions = [];
    for (const item of candidate.actions) {
      try {
        const one = readAnalysis({ summary, refs, career, actions: [item] }, issue, true);
        actions.push(one.actions[0]);
      } catch {
        // Do not attempt to repair claims, infer citations, or log the rejected text.
      }
    }
    if (!actions.length) throw error;
    const filtered = readAnalysis({ summary, refs, career, actions }, issue, true);
    return validateAnalysis(filtered, issue);
  }
}

type Request = {
  issue: Issue;
  history?: readonly Issue[];
  orchestrator: Pick<LangGraphOrchestratorService, 'run'>;
  signal?: AbortSignal;
};

export async function analyzeIssue({ issue, history = [], orchestrator, signal }: Request) {
  signal?.throwIfAborted();
  const stories = evidence(issue);
  // Each run has a fresh thread. Older editions are available only through a read-only Skill.
  const radarHistory = history
    .filter((old) => /^\d{4}-\d{2}-\d{2}$/.test(old.date) && old.date < issue.date)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 7)
    .map((old) => ({
      date: old.date,
      titles: old.stories.slice(0, 8).map((s) => excerpt(s.title, 80)),
      firstAction: excerpt(old.analysis?.actions?.[0]?.action, 160),
    }));
  // Short local IDs are easier to copy than truncated article hashes. Only the
  // validated mapping below is allowed to turn them back into published IDs.
  const numbered = stories.map((story, i) => ({ ...story, id: 'S' + (i + 1) }));
  const careerRequested = issue.careerRequested === true;
  const examples = careerRequested ? hiringExamples(issue.hiring) : [];
  const market = careerRequested ? marketContext(issue) : undefined;
  const result = await orchestrator.run(
    analyst.name,
    {
      date: issue.date,
      stories: numbered,
      historyAvailable: radarHistory.length > 0,
      careerRequested,
      ...(issue.retryGuide ? {
        revision: '上次解读未通过检查。先核对每一个引用，再写完整的七个岗位。使用纯文字描述，除 refs 编号外不要出现任何阿拉伯数字、具体日期、指标、版本、时长或数值。不要输出开场白。',
      } : {}),
      ...(examples.length ? { hiringExamples: examples } : {}),
      ...(market ? { marketContext: market } : {}),
    },
    { context: { radarHistory }, signal },
  );
  signal?.throwIfAborted();
  // The orchestrator also returns text when it stops early (e.g. a guardrail).
  check(
    result.steps.some((step) => step.type === 'final' && step.node !== 'observe'),
    'GUIDE_UNFINISHED',
  );
  const guide = validatedReply(result.output, { date: issue.date, stories: numbered, careerRequested });
  const byId = new Map(numbered.map((story, i) => [story.id, stories[i].id]));
  const restore = (refs: string[]) => refs.map((id) => byId.get(id)!);
  const { career, ...base } = guide;
  return {
    ...base,
    refs: restore(guide.refs),
    actions: guide.actions.map((item) => ({ ...item, refs: restore(item.refs) })),
    ...(career ? {
      career: {
        ...career,
        refs: restore(career.refs),
        roles: career.roles.map((role) => ({ ...role, refs: restore(role.refs) })),
      },
    } : {}),
    generatedAt: new Date().toISOString(),
  };
}
