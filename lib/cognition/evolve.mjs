// The gate between what an agent proposes and what the cognitive state records.
// The model argues; this code decides. Every rule here can only make an update more
// conservative, and every accepted change leaves a before/after record with its evidence.
import { LEVELS, confidenceCap, independentSources, minLevel } from './evidence.mjs';
import { numbersIn, safeStatement } from './sanitize.mjs';
import { nextId, sameText, addQuestion } from './state.mjs';

const ACTIONS = ['keep', 'reinforce', 'refine', 'weaken', 'revise', 'retire', 'new'];
const REASONS = {
  FORMAT: '字段缺失或格式不合规',
  NO_EVIDENCE: '没有引用有效的证据编号',
  NO_NEW_EVIDENCE: '本轮没有为它提供新的证据',
  NUMBERS: '陈述中的数字在证据原文里找不到',
  DUPLICATE: '与已有内容重复',
  TARGET: '目标编号不存在或已停用',
  LIMIT: '已达到数量上限',
  NOT_FACT: '引用的证据没有被标注为事实',
  REVIEW: '复核未通过',
};

function fail(code) {
  throw Object.assign(new Error('研究结论未通过校验'), { code });
}

const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);
const ids = (value) => [
  ...new Set(list(value, 12).filter((id) => typeof id === 'string' && /^E[0-9a-f]{10}$/.test(id))),
];
const strings = (value, max, limit) =>
  list(value, max)
    .map((s) => safeStatement(s, limit))
    .filter(Boolean);

// Accept one JSON object, optionally inside a single fenced block. Nothing is repaired.
export function parseProposal(raw) {
  if (typeof raw !== 'string' || raw.length > 24_000) fail('PROPOSAL_FORMAT');
  const input = raw.trim();
  const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(input);
  let data;
  try {
    data = JSON.parse(fenced?.[1] ?? input);
  } catch {
    fail('PROPOSAL_JSON');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('PROPOSAL_FORMAT');
  const summary = safeStatement(data.summary, 400);
  if (!summary) fail('PROPOSAL_FORMAT');
  let change = 0;
  const judgments = list(data.judgments, 10).flatMap((op) => {
    if (!op || typeof op !== 'object' || !ACTIONS.includes(op.action) || op.action === 'keep') return [];
    return [
      {
        ref: 'c' + ++change,
        action: op.action,
        id: typeof op.id === 'string' && /^J\d+$/.test(op.id) ? op.id : null,
        statement: safeStatement(op.statement, 220),
        confidence: LEVELS.includes(op.confidence) ? op.confidence : null,
        reason: safeStatement(op.reason, 320),
        evidence: ids(op.evidence),
        uncertainties: strings(op.uncertainties, 4, 140),
      },
    ];
  });
  const facts = list(data.facts, 8).flatMap((op, i) => {
    const statement = safeStatement(op?.statement, 220);
    return statement ? [{ ref: 'f' + (i + 1), statement, evidence: ids(op.evidence) }] : [];
  });
  const hypotheses = list(data.hypotheses, 8).flatMap((op) => {
    if (!op || typeof op !== 'object') return [];
    return [
      {
        id: typeof op.id === 'string' && /^H\d+$/.test(op.id) ? op.id : null,
        statement: safeStatement(op.statement, 220),
        kind: ['inference', 'prediction', 'opinion'].includes(op.kind) ? op.kind : null,
        status: ['open', 'supported', 'weakened', 'dropped'].includes(op.status) ? op.status : null,
        reason: safeStatement(op.reason, 240),
        evidence: ids(op.evidence),
      },
    ];
  });
  const conflicts = list(data.conflicts, 6).flatMap((op) => {
    if (!op || typeof op !== 'object') return [];
    return [
      {
        id: typeof op.id === 'string' && /^C\d+$/.test(op.id) ? op.id : null,
        description: safeStatement(op.description, 260),
        resolution: safeStatement(op.resolution, 260),
        judgment: typeof op.judgment === 'string' && /^J\d+$/.test(op.judgment) ? op.judgment : null,
        evidence: ids(op.evidence),
      },
    ];
  });
  const questions = data.questions && typeof data.questions === 'object' ? data.questions : {};
  return {
    assessment: data.assessment === 'update' ? 'update' : 'no_update',
    summary,
    reason: safeStatement(data.reason, 320),
    judgments,
    facts,
    hypotheses,
    conflicts,
    blindSpots: strings(data.blindSpots, 6, 160),
    questions: {
      add: strings(questions.add, 6, 160),
      resolve: list(questions.resolve, 6).flatMap((op) => {
        const answer = safeStatement(op?.answer, 320);
        return typeof op?.id === 'string' && /^Q\d+$/.test(op.id) && answer
          ? [{ id: op.id, answer, evidence: ids(op.evidence) }]
          : [];
      }),
    },
  };
}

// What the reviewer agent sees: each proposed change next to the quotations it rests on.
export function reviewPacket(proposal, state, registry) {
  const quotes = (refs) =>
    refs
      .map((id) => registry.get(id))
      .filter(Boolean)
      .map((e) => ({
        id: e.id,
        quote: e.quote,
        claim: e.claim,
        kind: e.kind,
        source: e.sourceName || e.independence,
        independence: e.independence,
        publishedAt: e.publishedAt?.slice(0, 10) ?? null,
        stale: e.verified.stale,
      }));
  return [
    ...proposal.judgments.map((op) => {
      const target = state.judgments.find((j) => j.id === op.id);
      return {
        ref: op.ref,
        type: 'judgment',
        action: op.action,
        before: target ? { statement: target.statement, confidence: target.confidence } : null,
        after: {
          statement: op.statement || target?.statement || '',
          confidence: op.confidence,
        },
        reason: op.reason,
        evidence: quotes(op.evidence),
      };
    }),
    ...proposal.facts.map((op) => ({
      ref: op.ref,
      type: 'fact',
      statement: op.statement,
      evidence: quotes(op.evidence),
    })),
  ];
}

export function parseReviews(raw, refs) {
  let data;
  try {
    const input = String(raw).trim();
    data = JSON.parse(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(input)?.[1] ?? input);
  } catch {
    fail('REVIEW_JSON');
  }
  const reviews = new Map();
  for (const row of list(data?.reviews, 24)) {
    if (!refs.includes(row?.ref) || !['accept', 'downgrade', 'reject'].includes(row.verdict)) continue;
    reviews.set(row.ref, {
      verdict: row.verdict,
      note: safeStatement(row.note, 200),
    });
  }
  // A change the reviewer skipped is not approved.
  if (refs.some((ref) => !reviews.has(ref))) fail('REVIEW_FORMAT');
  return reviews;
}

const snapshot = (j) => ({
  statement: j.statement,
  confidence: j.confidence,
  status: j.status,
});
const union = (a, b) => [...new Set([...a, ...b])];

export function applyProposal({ state: current, registry, proposal, reviews, run, settings }) {
  const state = structuredClone(current);
  const at = new Date(run.at).toISOString();
  const applied = [];
  const rejected = [];
  const records = (refs) => refs.map((id) => registry.get(id)).filter(Boolean);
  const fresh = (rows) => rows.some((r) => run.fresh.has(r.id));
  const years = (rows) => rows.flatMap((r) => (r.publishedAt ? [r.publishedAt.slice(0, 4)] : []));
  const numbersOk = (text, rows) => {
    const known = new Set([
      ...rows.flatMap((r) => numbersIn(r.quote + ' ' + r.title)),
      ...years(rows),
      at.slice(0, 4),
    ]);
    return numbersIn(text).every((n) => known.has(n));
  };
  const reject = (entry, code, note) =>
    rejected.push({
      ...entry,
      code,
      reason: REASONS[code] + (note ? '：' + note : ''),
    });
  const relate = (rows, judgment, stance) => {
    for (const row of rows)
      if (!row.relations.some((r) => r.judgment === judgment && r.stance === stance))
        row.relations.push({ judgment, stance });
  };
  function evolve(entry) {
    const record = { id: nextId(state, 'V'), at, runId: run.id, ...entry };
    state.evolution.push(record);
    applied.push({
      kind: entry.kind,
      target: entry.target,
      type: entry.type,
      evolution: record.id,
    });
    return record;
  }

  for (const op of proposal.judgments) {
    const label = {
      ref: op.ref,
      kind: 'judgment',
      action: op.action,
      target: op.id,
      statement: op.statement,
    };
    const review = reviews ? reviews.get(op.ref) : null;
    if (review?.verdict === 'reject') {
      reject(label, 'REVIEW', review.note);
      continue;
    }
    const rows = records(op.evidence);
    if (!op.reason) {
      reject(label, 'FORMAT', '缺少变化原因');
      continue;
    }
    if (!rows.length) {
      reject(label, 'NO_EVIDENCE');
      continue;
    }
    if (!fresh(rows)) {
      reject(label, 'NO_NEW_EVIDENCE');
      continue;
    }
    const refs = rows.map((r) => r.id);
    const downgraded = review?.verdict === 'downgrade';
    const reviewNote = reviews
      ? { verdict: review.verdict, note: review.note }
      : { verdict: 'unavailable', note: '' };
    const uncertainties = op.uncertainties;

    if (op.action === 'new') {
      if (!op.statement) {
        reject(label, 'FORMAT');
        continue;
      }
      if (!numbersOk(op.statement, rows)) {
        reject(label, 'NUMBERS');
        continue;
      }
      if (state.judgments.some((j) => j.status !== 'retired' && sameText(j.statement, op.statement))) {
        reject(label, 'DUPLICATE');
        continue;
      }
      if (state.judgments.filter((j) => j.status !== 'retired').length >= 10) {
        reject(label, 'LIMIT');
        continue;
      }
      // A single voice can found a judgment, but only a tentative one.
      const confidence = downgraded
        ? 'low'
        : minLevel(op.confidence || 'low', confidenceCap(independentSources(rows)));
      const judgment = {
        id: nextId(state, 'J'),
        statement: op.statement,
        type: 'inference',
        confidence,
        status: 'active',
        formedAt: at,
        updatedAt: at,
        supporting: refs,
        challenging: [],
        uncertainties,
        revisions: 0,
      };
      state.judgments.push(judgment);
      relate(rows, judgment.id, 'supports');
      evolve({
        kind: 'judgment',
        target: judgment.id,
        type: 'formed',
        before: null,
        after: snapshot(judgment),
        reason: op.reason,
        evidence: refs,
        uncertainties,
        review: reviewNote,
      });
      continue;
    }

    const target = state.judgments.find((j) => j.id === op.id);
    if (!target || target.status === 'retired') {
      reject(label, 'TARGET');
      continue;
    }
    const before = snapshot(target);
    let action = op.action;
    let note = '';
    if (action === 'revise' || action === 'retire') {
      const against = records(union(target.challenging, refs));
      const independent = independentSources(against);
      if (!reviews) note = '复核不可用，暂不推翻原判断';
      else if (downgraded) note = '复核认为证据不足以推翻原判断';
      else if (independent < settings.minIndependentForRevision)
        note = '反面证据只来自 ' + independent + ' 个独立来源，暂不推翻原判断';
      if (note) action = 'weaken';
    } else if (action === 'refine' && downgraded) {
      action = 'reinforce';
      note = '复核未认可新的表述，只记为佐证';
    }
    if (
      (action === 'refine' || action === 'revise') &&
      (!op.statement || sameText(op.statement, target.statement))
    ) {
      reject(label, 'FORMAT', '需要给出不同的新表述');
      continue;
    }
    if ((action === 'refine' || action === 'revise') && !numbersOk(op.statement, rows)) {
      reject(label, 'NUMBERS');
      continue;
    }
    const level = LEVELS.indexOf(target.confidence);
    let type;
    if (action === 'reinforce' || action === 'refine') {
      if (!refs.some((id) => !target.supporting.includes(id))) {
        reject(label, 'NO_NEW_EVIDENCE');
        continue;
      }
      target.supporting = union(target.supporting, refs);
      relate(rows, target.id, action === 'refine' ? 'extends' : 'supports');
      const cap = LEVELS.indexOf(confidenceCap(independentSources(records(target.supporting))));
      const wanted = op.confidence ? LEVELS.indexOf(op.confidence) : level;
      // Confidence rises one step at a time, and never beyond what the sources can carry.
      const raised = downgraded && action === 'reinforce' ? level : Math.min(wanted, level + 1, cap);
      target.confidence = LEVELS[Math.max(level, raised)];
      if (action === 'refine') {
        target.statement = op.statement;
        target.revisions++;
      }
      type = action === 'refine' ? 'refined' : 'reinforced';
    } else if (action === 'weaken') {
      target.challenging = union(target.challenging, refs);
      relate(rows, target.id, 'challenges');
      if (downgraded && op.action === 'weaken') {
        type = 'contested';
        note = '复核认为反面证据较弱，只记录争议';
      } else {
        if (level > 0) target.confidence = LEVELS[level - 1];
        else target.status = 'contested';
        type = 'weakened';
      }
      if (op.action !== 'weaken') {
        // The agent wanted to overturn this. Keep the disagreement visible.
        state.conflicts.push({
          id: nextId(state, 'C'),
          description: op.reason,
          judgment: target.id,
          evidence: refs,
          status: 'open',
          addedAt: at,
          ...(op.statement ? { proposed: op.statement } : {}),
        });
      }
    } else if (action === 'revise') {
      target.statement = op.statement;
      target.confidence = minLevel(op.confidence || 'low', confidenceCap(independentSources(rows)));
      target.supporting = refs;
      target.challenging = [];
      target.status = 'active';
      target.revisions++;
      relate(rows, target.id, 'refutes');
      type = 'revised';
    } else {
      target.challenging = union(target.challenging, refs);
      target.status = 'retired';
      relate(rows, target.id, 'refutes');
      type = 'retired';
    }
    if (uncertainties.length) target.uncertainties = uncertainties;
    target.updatedAt = at;
    evolve({
      kind: 'judgment',
      target: target.id,
      type,
      before,
      after: snapshot(target),
      reason: op.reason,
      evidence: refs,
      uncertainties: target.uncertainties,
      review: reviewNote,
      ...(note ? { note } : {}),
    });
  }

  for (const op of proposal.facts) {
    const label = { ref: op.ref, kind: 'fact', statement: op.statement };
    const review = reviews ? reviews.get(op.ref) : null;
    const rows = records(op.evidence);
    if (review && review.verdict !== 'accept') reject(label, 'REVIEW', review.note);
    else if (!rows.length) reject(label, 'NO_EVIDENCE');
    else if (!rows.some((r) => r.kind === 'fact')) reject(label, 'NOT_FACT');
    else if (!fresh(rows)) reject(label, 'NO_NEW_EVIDENCE');
    else if (!numbersOk(op.statement, rows)) reject(label, 'NUMBERS');
    else if (state.facts.some((f) => sameText(f.statement, op.statement))) reject(label, 'DUPLICATE');
    else {
      const fact = {
        id: nextId(state, 'F'),
        statement: op.statement,
        evidence: rows.map((r) => r.id),
        addedAt: at,
      };
      state.facts.push(fact);
      applied.push({ kind: 'fact', target: fact.id, type: 'added' });
    }
  }
  if (state.facts.length > 80) state.facts = state.facts.slice(-80);

  for (const op of proposal.hypotheses) {
    const rows = records(op.evidence);
    const label = {
      kind: 'hypothesis',
      target: op.id,
      statement: op.statement,
    };
    if (!op.id) {
      if (!op.statement || !op.kind) reject(label, 'FORMAT');
      else if (state.hypotheses.some((h) => sameText(h.statement, op.statement))) reject(label, 'DUPLICATE');
      else if (state.hypotheses.filter((h) => h.status === 'open').length >= 16) reject(label, 'LIMIT');
      else {
        const hypothesis = {
          id: nextId(state, 'H'),
          statement: op.statement,
          kind: op.kind,
          origin: 'agent',
          status: 'open',
          evidence: rows.map((r) => r.id),
          addedAt: at,
          updatedAt: at,
        };
        state.hypotheses.push(hypothesis);
        applied.push({
          kind: 'hypothesis',
          target: hypothesis.id,
          type: 'added',
        });
      }
      continue;
    }
    const target = state.hypotheses.find((h) => h.id === op.id);
    if (!target || !op.status || op.status === target.status || op.status === 'open') {
      if (!target) reject(label, 'TARGET');
      continue;
    }
    // A hypothesis, human or not, only moves when a new quotation speaks to it.
    if (!rows.length) reject(label, 'NO_EVIDENCE');
    else if (!fresh(rows)) reject(label, 'NO_NEW_EVIDENCE');
    else if (!op.reason) reject(label, 'FORMAT', '缺少变化原因');
    else {
      const before = { statement: target.statement, status: target.status };
      target.status = op.status;
      target.evidence = union(
        target.evidence,
        rows.map((r) => r.id),
      );
      target.updatedAt = at;
      evolve({
        kind: 'hypothesis',
        target: target.id,
        type: op.status,
        before,
        after: { statement: target.statement, status: target.status },
        reason: op.reason,
        evidence: rows.map((r) => r.id),
        uncertainties: [],
        review: null,
      });
    }
  }

  for (const op of proposal.conflicts) {
    const rows = records(op.evidence);
    const label = {
      kind: 'conflict',
      target: op.id,
      statement: op.description || op.resolution,
    };
    if (op.id) {
      const target = state.conflicts.find((c) => c.id === op.id && c.status === 'open');
      if (!target) reject(label, 'TARGET');
      else if (!op.resolution || !rows.length) reject(label, 'NO_EVIDENCE');
      else if (!fresh(rows)) reject(label, 'NO_NEW_EVIDENCE');
      else {
        Object.assign(target, {
          status: 'resolved',
          resolution: op.resolution,
          resolvedAt: at,
        });
        target.evidence = union(
          target.evidence,
          rows.map((r) => r.id),
        );
        applied.push({ kind: 'conflict', target: target.id, type: 'resolved' });
      }
      continue;
    }
    const judgment = op.judgment && state.judgments.some((j) => j.id === op.judgment) ? op.judgment : null;
    if (!op.description) reject(label, 'FORMAT');
    else if (rows.length < (judgment ? 1 : 2))
      reject(label, 'NO_EVIDENCE', '争议需要两条证据，或一条证据加一个已有判断');
    else if (!fresh(rows)) reject(label, 'NO_NEW_EVIDENCE');
    else if (state.conflicts.some((c) => sameText(c.description, op.description))) reject(label, 'DUPLICATE');
    else {
      const conflict = {
        id: nextId(state, 'C'),
        description: op.description,
        ...(judgment ? { judgment } : {}),
        evidence: rows.map((r) => r.id),
        status: 'open',
        addedAt: at,
      };
      state.conflicts.push(conflict);
      applied.push({ kind: 'conflict', target: conflict.id, type: 'added' });
    }
  }

  // Reflection: gaps and next questions. These steer the next run and need no evidence.
  for (const text of proposal.blindSpots) {
    if (state.blindSpots.some((b) => sameText(b.text, text))) continue;
    state.blindSpots.push({ id: nextId(state, 'B'), text, addedAt: at });
    applied.push({ kind: 'blindSpot', type: 'added' });
  }
  if (state.blindSpots.length > 10) state.blindSpots = state.blindSpots.slice(-10);
  for (const text of proposal.questions.add) {
    if (state.questions.filter((q) => q.status === 'open').length >= 16) break;
    const question = addQuestion(state, { text, origin: 'agent' }, at);
    if (question) applied.push({ kind: 'question', target: question.id, type: 'added' });
  }
  for (const op of proposal.questions.resolve) {
    const target = state.questions.find((q) => q.id === op.id && q.status === 'open');
    const rows = records(op.evidence);
    const label = { kind: 'question', target: op.id, statement: op.answer };
    if (!target) reject(label, 'TARGET');
    else if (!rows.length) reject(label, 'NO_EVIDENCE');
    else {
      Object.assign(target, {
        status: 'resolved',
        answer: op.answer,
        evidence: rows.map((r) => r.id),
        resolvedAt: at,
      });
      applied.push({ kind: 'question', target: target.id, type: 'resolved' });
    }
  }
  if (state.evolution.length > 400) state.evolution = state.evolution.slice(-400);

  const substantive = applied.some(
    (a) =>
      a.kind === 'judgment' ||
      a.kind === 'fact' ||
      a.kind === 'conflict' ||
      (a.kind === 'hypothesis' && a.evolution) ||
      (a.kind === 'question' && a.type === 'resolved'),
  );
  return {
    state,
    applied,
    rejected,
    outcome: substantive ? 'updated' : 'no_update',
  };
}

// Evidence stays while the state or a recent run record still points at it.
export function referencedEvidence(state, runs) {
  const keep = new Set();
  const add = (refs) => (refs || []).forEach((id) => keep.add(id));
  for (const j of state.judgments) add([...j.supporting, ...j.challenging]);
  for (const key of ['facts', 'hypotheses', 'conflicts', 'questions', 'evolution'])
    for (const row of state[key]) add(row.evidence);
  for (const run of runs) add(run.evidence);
  return keep;
}
