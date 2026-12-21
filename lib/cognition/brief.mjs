// The daily research brief. Its raw material is what the Topic Agents actually changed,
// confirmed or could not settle. An editor agent may phrase it, but every line it
// writes must point back at that material or it is dropped.
import meter from '../meter.cjs';
import { beijingDay, failureReason } from './cycle.mjs';
import { numbersIn, safeStatement } from './sanitize.mjs';
import { loadBrief, loadManifest, loadTopicState, saveBrief, saveManifest } from './state.mjs';

export const SECTIONS = [
  ['changes', '今日最值得关注的行业变化'],
  ['validated', '得到进一步验证的历史判断'],
  ['revisit', '需要重新审视的判断'],
  ['disputes', '值得深入讨论的争议'],
  ['career', '与程序员职业发展相关的启示'],
  ['live', '值得进一步思考的问题'],
];
// Which kinds of material a line in each section has to cite.
const REQUIRED = {
  changes: ['change', 'fact'],
  validated: ['validated'],
  revisit: ['revisit'],
  disputes: ['conflict', 'revisit'],
  career: null,
  live: null,
};

export function briefMaterial({ topics, states, since, now }) {
  const rows = [];
  const push = (topic, kind, text, source, evidence = [], extra = {}) =>
    rows.push({
      ref: 'M' + (rows.length + 1),
      topic: topic.id,
      topicTitle: topic.title,
      kind,
      text,
      source,
      evidence,
      ...extra,
    });
  let runs = 0;
  let updated = 0;
  for (const topic of topics) {
    const entry = states.get(topic.id);
    if (!entry) continue;
    const { state } = entry;
    const recent = (iso) => Date.parse(iso) > since && Date.parse(iso) <= now;
    for (const run of entry.runs || []) {
      if (!recent(run.at) || run.outcome === 'failed') continue;
      runs++;
      if (run.outcome === 'updated') updated++;
    }
    // A few records per topic, so a busy topic leaves room for the others: its newest
    // change of mind first, then whatever else happened last.
    const moves = state.evolution.filter((v) => recent(v.at));
    const turn = moves.findLast((v) => v.kind !== 'hypothesis' && ['formed', 'refined'].includes(v.type));
    const rest = moves.filter((v) => v !== turn).slice(turn ? -2 : -3);
    for (const v of moves.filter((v) => v === turn || rest.includes(v))) {
      const source = { type: 'evolution', id: v.id };
      if (v.kind === 'hypothesis') {
        const kind = v.type === 'supported' ? 'validated' : 'revisit';
        push(
          topic,
          kind,
          '假设「' +
            v.after.statement +
            '」被标记为' +
            (v.type === 'supported' ? '得到支持' : v.type === 'weakened' ? '被削弱' : '放弃') +
            '。原因：' +
            v.reason,
          source,
          v.evidence,
        );
      } else if (v.type === 'formed')
        push(topic, 'change', '形成新判断：' + v.after.statement + ' 依据：' + v.reason, source, v.evidence, {
          plain: v.after.statement,
        });
      else if (v.type === 'refined')
        push(
          topic,
          'change',
          '判断修订为：' + v.after.statement + ' 原判断：' + v.before.statement + ' 原因：' + v.reason,
          source,
          v.evidence,
          { plain: v.after.statement },
        );
      else if (v.type === 'reinforced')
        push(
          topic,
          'validated',
          '判断「' + v.after.statement + '」得到新的佐证。' + v.reason,
          source,
          v.evidence,
        );
      else if (v.type === 'revised')
        push(
          topic,
          'revisit',
          '判断被推翻。原判断：' +
            v.before.statement +
            ' 新判断：' +
            v.after.statement +
            ' 原因：' +
            v.reason,
          source,
          v.evidence,
        );
      else
        push(
          topic,
          'revisit',
          '判断「' +
            v.before.statement +
            '」' +
            (v.type === 'retired' ? '被撤销' : '受到挑战') +
            '。' +
            v.reason,
          source,
          v.evidence,
        );
    }
    for (const f of state.facts.filter((f) => recent(f.addedAt)).slice(-2))
        push(topic, 'fact', '新确认的事实：' + f.statement, { type: 'fact', id: f.id }, f.evidence, {
          plain: f.statement,
        });
    const open = state.conflicts.filter((c) => c.status === 'open');
    for (const c of [
      ...open.filter((c) => recent(c.addedAt)),
      ...open.filter((c) => !recent(c.addedAt)).slice(-2),
    ].slice(0, 2))
      push(topic, 'conflict', '证据冲突：' + c.description, { type: 'conflict', id: c.id }, c.evidence);
    const questions = state.questions.filter((q) => q.status === 'open');
    for (const q of [
      ...questions.filter((q) => q.origin === 'human'),
      ...questions.filter((q) => q.origin !== 'human').slice(-2),
    ].slice(0, 2))
      push(topic, 'question', '待研究问题：' + q.text, { type: 'question', id: q.id }, [], {
        origin: q.origin,
      });
    // Standing judgments give the career section something to stand on even on a quiet day.
    if (topic.tags?.includes('career'))
      for (const j of state.judgments.filter((j) => j.status !== 'retired').slice(0, 3))
        push(
          topic,
          'judgment',
          '当前判断（置信度 ' + j.confidence + '）：' + j.statement,
          { type: 'judgment', id: j.id },
          j.supporting.slice(0, 4),
        );
  }
  return {
    rows: rows.slice(0, 60),
    stats: { runs, updated, noUpdate: runs - updated },
    careerTopics: topics.filter((t) => t.tags?.includes('career')).map((t) => t.id),
  };
}

const movement = (material) =>
  material.rows.some((r) => ['change', 'validated', 'revisit', 'fact'].includes(r.kind));
export const needsEditor = movement;

function restore(material, refs) {
  return refs.map((ref) => {
    const row = material.rows.find((r) => r.ref === ref);
    return {
      topic: row.topic,
      topicTitle: row.topicTitle,
      ...row.source,
      evidence: row.evidence,
    };
  });
}

// Keep the lines that cite real material of the right kind. Never repair a line.
export function editedBrief(raw, material) {
  let data;
  try {
    const input = String(raw).trim();
    data = JSON.parse(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(input)?.[1] ?? input);
  } catch {
    throw Object.assign(new Error('简报不是有效的 JSON'), {
      code: 'PROPOSAL_JSON',
    });
  }
  const known = new Map(material.rows.map((r) => [r.ref, r]));
  // The list of changes has one line for every topic that moved, and no more than that
  // unless a single topic is all there is.
  const moved = new Set(material.rows.filter((r) => REQUIRED.changes.includes(r.kind)).map((r) => r.topic));
  const perTopic = new Map();
  const quota = moved.size > 1 ? 1 : 3;
  const sections = {};
  let total = 0;
  for (const [key] of SECTIONS) {
    sections[key] = [];
    for (const item of Array.isArray(data?.[key]) ? data[key].slice(0, 12) : []) {
      if (sections[key].length >= (key === 'changes' ? 8 : 5)) break;
      const text = safeStatement(item?.text, 260);
      const refs = [...new Set(Array.isArray(item?.refs) ? item.refs : [])]
        .filter((ref) => known.has(ref))
        .slice(0, 6);
      if (!text || !refs.length) continue;
      const cited = refs.map((ref) => known.get(ref));
      if (REQUIRED[key] && !cited.some((row) => REQUIRED[key].includes(row.kind))) continue;
      const numbers = new Set(cited.flatMap((row) => numbersIn(row.text)));
      if (!numbersIn(text).every((n) => numbers.has(n))) continue;
      if (sections[key].some((other) => other.text === text)) continue;
      if (key === 'changes') {
        const count = perTopic.get(cited[0].topic) || 0;
        if (count >= quota) continue;
        perTopic.set(cited[0].topic, count + 1);
      }
      sections[key].push({ text, refs: restore(material, refs) });
      total++;
    }
  }
  if (!total)
    throw Object.assign(new Error('简报没有可核对的内容'), {
      code: 'PROPOSAL_FORMAT',
    });
  // A topic the editor passed over is represented by its own record, word for word.
  for (const topic of moved) {
    if (perTopic.has(topic) || sections.changes.length >= 8) continue;
    const own = material.rows.filter((r) => r.topic === topic);
    const row = own.findLast((r) => r.kind === 'change') || own.findLast((r) => r.kind === 'fact');
    sections.changes.push({ text: row.plain || row.text, refs: restore(material, [row.ref]) });
  }
  const order = [...new Set(material.rows.map((r) => r.topic))];
  sections.changes.sort((a, b) => order.indexOf(a.refs[0].topic) - order.indexOf(b.refs[0].topic));
  // The title and its explanation cite nothing, so their figures are checked against everything.
  const numbers = new Set(material.rows.flatMap((row) => numbersIn(row.text)));
  const grounded = (value, limit) => {
    const text = safeStatement(value, limit);
    return text && numbersIn(text).every((n) => numbers.has(n)) ? text : '';
  };
  return { headline: grounded(data.headline, 80), summary: grounded(data.summary, 220), sections };
}

// Take rows topic by topic in turn, so the first topic in the list does not crowd out the rest.
function spread(rows, limit) {
  const groups = new Map();
  for (const row of rows) groups.set(row.topic, [...(groups.get(row.topic) || []), row]);
  const picked = [];
  for (let round = 0; picked.length < limit && [...groups.values()].some((g) => g[round]); round++)
    for (const group of groups.values()) if (group[round] && picked.length < limit) picked.push(group[round]);
  return picked;
}

// No model, or nothing moved: list the material as it is.
export function digestBrief(material) {
  const of = (...kinds) =>
    spread(
      kinds.flatMap((kind) => material.rows.filter((r) => r.kind === kind)),
      5,
    ).map((r) => ({
        text: '《' + r.topicTitle + '》' + r.text,
        refs: restore(material, [r.ref]),
      }));
  const career = material.rows
    .filter((r) => ['change', 'validated', 'revisit'].includes(r.kind))
    .filter((r) => material.careerTopics?.includes(r.topic));
  return {
    headline: movement(material) ? '' : '今日没有足够证据更新任何判断',
    summary: '',
    sections: {
      changes: of('change', 'fact'),
      validated: of('validated'),
      revisit: of('revisit'),
      disputes: of('conflict'),
      career: career.slice(0, 3).map((r) => ({
        text: '《' + r.topicTitle + '》' + r.text,
        refs: restore(material, [r.ref]),
      })),
      live: material.rows
        .filter((r) => r.kind === 'question')
        .sort((a, b) => (b.origin === 'human') - (a.origin === 'human'))
        .slice(0, 4)
        .map((r) => ({
          text: r.text.replace(/^待研究问题：/, ''),
          refs: restore(material, [r.ref]),
        })),
    },
  };
}

export function briefMarkdown(brief) {
  const lines = ['# AI Radar 研究简报 · ' + brief.date, ''];
  if (brief.headline) lines.push('> ' + brief.headline, '');
  if (brief.summary) lines.push(brief.summary, '');
  lines.push(
    '过去一个研究周期内完成 ' +
      brief.stats.runs +
      ' 轮议题研究，其中 ' +
      brief.stats.updated +
      ' 轮更新了认知，' +
      brief.stats.noUpdate +
      ' 轮结论为「暂无足够证据更新认知」。',
    '',
  );
  for (const [key, title] of SECTIONS) {
    lines.push('## ' + title, '');
    const items = brief.sections[key] || [];
    if (!items.length) lines.push('本期没有达到证据门槛的内容。', '');
    for (const item of items) {
      const refs = item.refs.map((r) => r.topicTitle + ' ' + r.id).join('、');
      lines.push('- ' + item.text + '（依据：' + refs + '）');
    }
    if (items.length) lines.push('');
  }
  lines.push(
    '---',
    '',
    '每一条都可以在对应议题页面按编号追溯到证据原文。人工观点在获得证据前只作为待验证假设。',
    '',
  );
  return lines.join('\n');
}

// Raised when the brief changes shape. Today's brief in an older format is rewritten once.
const FORMAT = 3;

// At most one brief per Beijing day. Research that lands later waits for the next one,
// unless the brief is rewritten on request with force. Today's brief is also rewritten
// once, by the editor, if it was saved in an older format.
export async function runBrief({ dir, topics, now = Date.now(), edit, force = false, signal }) {
  const date = beijingDay(now);
  const manifest = await loadManifest(dir);
  const existing = await loadBrief(dir, date);
  const states = new Map();
  const upgrade = Boolean(existing && edit && existing.format !== FORMAT);
  if (!force && !upgrade && (existing || new Date(now).toISOString().slice(0, 10) !== date)) return existing;
  for (const topic of topics) {
    const entry = await loadTopicState(dir, topic, now);
    if (entry.fresh) continue;
    states.set(topic.id, entry);

  }

  const previous = (manifest.briefs || []).find((d) => d < date);
  const earlier = previous ? await loadBrief(dir, previous) : null;
  const since = existing?.since
    ? Date.parse(existing.since)
    : Math.max(now - 48 * 3_600_000, Math.min(now - 24 * 3_600_000, Date.parse(earlier?.generatedAt) || 0));
  const material = briefMaterial({ topics, states, since, now });
  // No research ran in the window: there is nothing true to report yet.
  if (!material.stats.runs && !existing) return null;
  let body = digestBrief(material);
  let mode = 'digest';
  let usage;
  if (edit && needsEditor(material)) {
    try {
      signal?.throwIfAborted();
      const result = await meter.scope('brief', () => edit({
        date,
        material: material.rows.map(({ ref, topicTitle, kind, text }) => ({
          ref,
          topic: topicTitle,
          kind,
          text,
        })),
      }));
      usage = result.usage;
      body = editedBrief(result.output, material);
      mode = 'agent';
    } catch (error) {
      signal?.throwIfAborted();
      // An upgrade that fails keeps the brief readers already have, and is tried again later.
      if (upgrade && !force) return existing;
      console.warn('研究简报改由素材直出。', failureReason(error));
    }
  } else if (upgrade && !force) return existing;
  const brief = {
    date,
    format: FORMAT,
    generatedAt: new Date(now).toISOString(),
    since: new Date(since).toISOString(),
    mode,
    revision: (existing?.revision || 0) + 1,
    ...body,
    stats: material.stats,
    ...(usage ? { usage } : {}),
  };
  await saveBrief(dir, brief);
  manifest.briefs = [...new Set([date, ...(manifest.briefs || [])])].sort().reverse().slice(0, 90);
  await saveManifest(dir, manifest);
  return brief;
}
