// Project the private working state into what the static site may show.
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { briefMarkdown } from './brief.mjs';
import { validUrl } from './evidence.mjs';
import { envSecrets, findSecrets } from './sanitize.mjs';
import { loadBrief, loadManifest, loadTopicState } from './state.mjs';

const HOUR = 3_600_000;

export async function cognitionSnapshot({ dir, topics, now = Date.now() }) {
  const manifest = await loadManifest(dir);
  const list = [];
  for (const topic of topics) {
    const { state, evidence, runs } = await loadTopicState(dir, topic, now);
    const { seen, humanInputs, counters, schema, ...profile } = state;
    const last = Date.parse(state.runs.lastRunAt);
    list.push({
      id: topic.id,
      title: topic.title,
      definition: topic.definition,
      goal: topic.goal,
      coreQuestions: topic.coreQuestions,
      scope: topic.scope.description,
      cadenceHours: topic.cadenceHours,
      nextDueAt: Number.isFinite(last) ? new Date(last + topic.cadenceHours * HOUR).toISOString() : null,
      ...profile,
      evidence: Object.fromEntries(evidence.map((e) => [e.id, e])),
      runLog: runs.slice(0, 20).map((run) => ({
        id: run.id,
        at: run.at,
        outcome: run.outcome,
        summary: run.summary || '',
        error: run.error || '',
        signals: run.signals?.length || 0,
        evidence: run.evidence?.length || 0,
        applied: run.applied?.length || 0,
        rejected: (run.rejected || []).map(({ kind, action, target, statement, reason }) => ({
          kind,
          action,
          target,
          statement,
          reason,
        })),
        review: run.review || '',
        tools: (run.tools || []).map((t) => t.tool),
        tokens: run.usage?.totalTokens || 0,
        durationMs: run.durationMs || 0,
        elpisRun: run.elpis?.research || '',
      })),
    });
  }
  const briefs = [];
  for (const date of (manifest.briefs || []).slice(0, 14)) {
    const brief = await loadBrief(dir, date);
    if (brief) briefs.push(brief);
  }
  return {
    schema: 1,
    generatedAt: new Date(now).toISOString(),
    usage: manifest.usage,
    topics: list,
    briefs,
  };
}

export function validateCognition(snapshot) {
  const stamp = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));
  if (snapshot?.schema !== 1 || !stamp(snapshot.generatedAt) || !Array.isArray(snapshot.topics))
    throw new Error('认知快照结构无效');
  const ids = new Set();
  for (const topic of snapshot.topics) {
    if (!/^[a-z][a-z0-9-]{1,39}$/.test(topic.id) || ids.has(topic.id)) throw new Error('议题编号无效');
    ids.add(topic.id);
    for (const e of Object.values(topic.evidence)) {
      if (!validUrl(e.url) || !e.quote || !e.verified?.quote)
        throw new Error('证据缺少可追溯的来源 ' + topic.id);
    }
    const cited = (refs, where) => {
      for (const id of refs || [])
        if (!topic.evidence[id]) throw new Error('引用了不存在的证据 ' + topic.id + ' ' + where);
    };
    for (const j of topic.judgments) cited([...j.supporting, ...j.challenging], j.id);
    for (const f of topic.facts) {
      cited(f.evidence, f.id);
      if (!f.evidence.length) throw new Error('事实缺少证据 ' + topic.id + ' ' + f.id);
    }
    for (const row of [...topic.conflicts, ...topic.hypotheses, ...topic.questions])
      cited(row.evidence, row.id);
    // Every recorded change of mind must say what changed, why, and on what evidence.
    for (const v of topic.evolution) {
      cited(v.evidence, v.id);
      if (!v.evidence.length || !v.reason || !v.after || !stamp(v.at))
        throw new Error('认知变化缺少依据 ' + topic.id + ' ' + v.id);
      if (v.kind === 'judgment' && v.type !== 'formed' && !v.before)
        throw new Error('认知变化缺少原判断 ' + topic.id + ' ' + v.id);
    }
  }
  const text = JSON.stringify(snapshot);
  if (findSecrets(text, envSecrets()).length) throw new Error('认知快照疑似包含凭据，已停止发布');
  return snapshot;
}

const LEVEL = { low: '低', medium: '中', high: '高' };
const TYPES = {
  formed: '形成判断',
  reinforced: '得到佐证',
  refined: '修订表述',
  weakened: '受到挑战',
  contested: '出现争议',
  revised: '推翻重写',
  retired: '撤销',
  supported: '假设获得支持',
  dropped: '放弃假设',
};

export function topicMarkdown(topic) {
  const cite = (refs) =>
    refs
      .map((id) => topic.evidence[id])
      .filter(Boolean)
      .map(
        (e) =>
          '  - ' + id(e) + ' 「' + e.quote + '」 — [' + (e.sourceName || e.independence) + '](' + e.url + ')',
      );
  const id = (e) => '`' + e.id + '`';
  const lines = ['# ' + topic.title, '', topic.definition, '', '**研究目标** ' + topic.goal, ''];
  lines.push(
    '认知版本 v' + topic.version + ' · 累计研究 ' + topic.runs.count + ' 轮 · 最近更新 ' + topic.updatedAt,
    '',
  );
  lines.push('## 当前核心判断（推断）', '');
  const active = topic.judgments.filter((j) => j.status !== 'retired');
  if (!active.length) lines.push('尚未形成达到证据门槛的判断。', '');
  for (const j of active) {
    lines.push('### ' + j.id + ' ' + j.statement, '');
    lines.push('置信度 ' + LEVEL[j.confidence] + (j.status === 'contested' ? ' · 存在争议' : ''), '');
    if (j.supporting.length) lines.push('支持证据', ...cite(j.supporting), '');
    if (j.challenging.length) lines.push('反面证据', ...cite(j.challenging), '');
    if (j.uncertainties.length) lines.push('不确定性', ...j.uncertainties.map((u) => '  - ' + u), '');
  }
  lines.push('## 已知事实', '');
  for (const f of topic.facts)
    lines.push('- ' + f.statement + ' ' + f.evidence.map((e) => '`' + e + '`').join(' '));
  if (!topic.facts.length) lines.push('暂无。');
  lines.push('', '## 尚未验证的假设', '');
  for (const h of topic.hypotheses.filter((x) => x.status !== 'dropped'))
    lines.push(
      '- [' +
        { inference: '推断', prediction: '预测', opinion: '观点' }[h.kind] +
        (h.origin === 'human' ? ' · 人工提出' : '') +
        '] ' +
        h.statement,
    );
  lines.push('', '## 相互冲突的证据', '');
  for (const c of topic.conflicts.filter((x) => x.status === 'open'))
    lines.push('- ' + c.description, ...cite(c.evidence));
  lines.push('', '## 认知盲区与待研究问题', '');
  for (const b of topic.blindSpots) lines.push('- 盲区：' + b.text);
  for (const q of topic.questions.filter((x) => x.status === 'open')) lines.push('- 待研究：' + q.text);
  lines.push('', '## 认知演变历史', '');
  for (const v of topic.evolution.toReversed()) {
    lines.push(
      '### ' + v.at.slice(0, 16).replace('T', ' ') + ' UTC · ' + v.target + ' ' + (TYPES[v.type] || v.type),
      '',
    );
    if (v.before)
      lines.push(
        '- 原判断：' +
          v.before.statement +
          (v.before.confidence ? '（置信度 ' + LEVEL[v.before.confidence] + '）' : ''),
      );
    lines.push(
      '- 新判断：' +
        v.after.statement +
        (v.after.confidence ? '（置信度 ' + LEVEL[v.after.confidence] + '）' : ''),
    );
    lines.push('- 变化原因：' + v.reason);
    if (v.note) lines.push('- 门控说明：' + v.note);
    if (v.uncertainties?.length) lines.push('- 不确定性：' + v.uncertainties.join('；'));
    lines.push('- 证据：', ...cite(v.evidence), '');
  }
  if (!topic.evolution.length) lines.push('尚无记录。', '');
  return lines.join('\n');
}

async function save(path, data) {
  const temp = path + '.' + process.pid + '.tmp';
  await mkdir(dirname(path), { recursive: true });
  await writeFile(temp, data, 'utf8');
  await rename(temp, path);
}

export async function writeCognitionFiles(out, snapshot) {
  validateCognition(snapshot);
  const json = JSON.stringify(snapshot);
  await save(join(out, 'cognition.json'), json);
  // A plain script also works when the reader is opened straight from disk.
  await save(join(out, 'cognition.js'), 'window.RADAR_COGNITION=' + json.replaceAll('<', '\\u003c') + ';\n');
  for (const topic of snapshot.topics)
    await save(join(out, 'research', topic.id + '.md'), topicMarkdown(topic));
  for (const brief of snapshot.briefs)
    await save(join(out, 'briefs', brief.date + '.md'), briefMarkdown(brief));
  return snapshot;
}
