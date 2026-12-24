// One scheduled pass over the topics: load what each agent already believes, let the
// due ones research, gate their proposals, and write the new state back.
import { applyProposal, parseProposal, parseReviews, referencedEvidence, reviewPacket } from './evolve.mjs';
import { perceive } from './perceive.mjs';
import { cleanText } from './sanitize.mjs';
import { createSession } from './session.mjs';
import { loadManifest, loadTopicState, saveManifest, saveTopicState, syncState } from './state.mjs';
import meter from '../meter.cjs';

const HOUR = 3_600_000;
export const beijingDay = (now) => new Date(now + 8 * HOUR).toISOString().slice(0, 10);

// Annotations and run logs are public. Only fixed categories leave this function.
export function failureReason(error) {
  if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599)
    return 'HTTP ' + error.status;
  switch (error?.code) {
    case 'PROPOSAL_JSON':
      return '结论不是完整的 JSON';
    case 'PROPOSAL_FORMAT':
      return '结论结构未通过校验';
    case 'RUN_UNFINISHED':
      return 'Agent 未在步数上限内完成';
    case 'RUN_BLOCKED':
      return '输入被安全规则拦截';
    case 'RUN_ASSERTION':
      return '运行未通过评测断言';
  }
  if (['TimeoutError', 'AgentRunAbortedError', 'AbortError'].includes(error?.name)) return '研究超时或中止';
  return '模型调用未完成';
}

const addUsage = (a, b) =>
  b
    ? {
        inputTokens: (a?.inputTokens || 0) + (b.inputTokens || 0),
        outputTokens: (a?.outputTokens || 0) + (b.outputTokens || 0),
        totalTokens: (a?.totalTokens || 0) + (b.totalTokens || 0),
      }
    : a;

function cognitionBrief(state) {
  return {
    version: state.version,
    judgments: state.judgments
      .filter((j) => j.status !== 'retired')
      .map((j) => ({
        id: j.id,
        statement: j.statement,
        confidence: j.confidence,
        status: j.status,
        supporting: j.supporting.length,
        challenging: j.challenging.length,
        uncertainties: j.uncertainties,
      })),
    hypotheses: state.hypotheses
      .filter((h) => h.status === 'open')
      .map(({ id, statement, kind, origin }) => ({
        id,
        statement,
        kind,
        origin,
      })),
    openQuestions: state.questions
      .filter((q) => q.status === 'open')
      .map(({ id, text, origin }) => ({ id, text, origin })),
    openConflicts: state.conflicts
      .filter((c) => c.status === 'open')
      .map(({ id, description }) => ({ id, description })),
    blindSpots: state.blindSpots.map((b) => b.text),
    factCount: state.facts.length,
    lastResearch: state.lastResearch
      ? {
          at: state.lastResearch.at.slice(0, 10),
          outcome: state.lastResearch.outcome,
          summary: state.lastResearch.summary,
        }
      : null,
  };
}

const pendingHuman = (state) =>
  [...state.questions, ...state.hypotheses].filter(
    (x) => x.origin === 'human' && x.status === 'open' && !x.researchedAt,
  );

export async function runResearchCycle({
  dir,
  topics,
  settings,
  human = [],
  items = [],
  now = Date.now(),
  force = false,
  only,
  research,
  review,
  fetchImpl,
  resolve,
  signal,
}) {
  const at = new Date(now).toISOString();
  const today = beijingDay(now);
  const manifest = await loadManifest(dir);
  if (manifest.usage?.date !== today) manifest.usage = { date: today, tokens: 0, runs: 0 };
  const loaded = new Map();
  for (const topic of topics) {
    const entry = await loadTopicState(dir, topic, now);
    // The charter and human input are folded in even when the agent is not due.
    if (syncState(entry.state, topic, human, now) || entry.fresh) {
      entry.state.version++;
      await saveTopicState(dir, topic.id, { state: entry.state });
    }
    loaded.set(topic.id, entry);
  }

  const results = [];
  const due = topics
    .filter((topic) => !only || only === topic.id)
    .filter((topic) => {
      const last = Date.parse(loaded.get(topic.id).state.runs.lastRunAt);
      return force || (settings.signalDriven && pendingHuman(loaded.get(topic.id).state).length > 0) || !Number.isFinite(last) || now - last >= topic.cadenceHours * HOUR;
    })
    .sort((a, b) =>
      (loaded.get(a.id).state.runs.lastRunAt || '').localeCompare(
        loaded.get(b.id).state.runs.lastRunAt || '',
      ),
    );

  let attempted = 0;
  for (const topic of due) {
    signal?.throwIfAborted();
    const { state, evidence, runs } = loaded.get(topic.id);
    const skip = (outcome) => results.push({ topic: topic.id, outcome });
    if (!research) {
      skip('disabled');
      continue;
    }
    if (attempted >= settings.maxTopicsPerRun) {
      skip('deferred');
      continue;
    }
    // A run that cannot finish only burns what is left. Wait for tomorrow's budget instead.
    const left = Math.min(settings.dailyTokenBudget - manifest.usage.tokens, meter.remaining('research'));
    if (left <= 0 || left < settings.minRunTokens) {
      skip('budget');
      continue;
    }
    const failures = state.runs.failures?.date === today ? state.runs.failures.count : 0;
    if (!force && failures >= settings.maxFailuresPerDay) {
      skip('backoff');
      continue;
    }
    const seen = perceive({ topic, items, seen: state.seen, now });
    const humanWork = pendingHuman(state);
    // With no news the agent can still work through its open questions with the search
    // tools. With neither, waking the model would only invite it to restate itself.
    const inquiry = !seen.signals.length;
    if (settings.signalDriven && !force && !humanWork.length && state.runs.lastRunAt) {
      const last = Date.parse(state.runs.lastRunAt);
      const important = seen.signals.some(s => {
        const item = items.find(i => i.id === s.itemId);
        return s.relevance >= topic.scope.minScore + 2 &&
          Math.max(Date.parse(s.publishedAt), Date.parse(item?.firstSeenAt) || 0) > last &&
          (!item?.version || item.curated || /^v?\d+\.\d+\.0$/.test(item.version));
      });
      const weekly = new Date(today).getUTCDay() === 1 && now - last >= 6 * 24 * HOUR;
      if (!important && !weekly) {
        skip('idle');
        continue;
      }
    }
    if (inquiry && !humanWork.length && !state.questions.some((q) => q.status === 'open') && !force) {
      skip('idle');
      continue;
    }

    attempted++;
    const runId = topic.id + '-' + at.replace(/[-:.]/g, '').slice(0, 15) + 'Z';
    const started = Date.now();
    const limit = AbortSignal.timeout(settings.runTimeoutMs);
    const runSignal = signal ? AbortSignal.any([signal, limit]) : limit;
    const session = createSession({
      topic,
      state,
      evidence: structuredClone(evidence),
      signals: seen.signals,
      items,
      settings,
      now,
      runId,
      fetchImpl,
      resolve,
      signal: runSignal,
    });
    const record = {
      id: runId,
      at,
      signals: seen.signals.map((s) => ({
        itemId: s.itemId,
        title: s.title,
        url: s.url,
      })),
      quarantined: seen.quarantined.length,
    };
    let usage;
    let elpis = {};
    try {
      const outcome = await research({
        topic,
        session,
        signal: runSignal,
        input: {
          mode: inquiry ? 'inquiry' : 'research',
          today,
          cognition: cognitionBrief(state),
          signals: session.signalBriefs(),
          budget: {
            maxToolCalls: settings.maxToolCalls,
            maxReads: settings.maxReads,
          },
        },
      });
      usage = addUsage(usage, outcome.usage);
      elpis = {
        research: outcome.runId,
        steps: outcome.steps,
        assertions: outcome.assertions,
      };
      const proposal = parseProposal(outcome.output);
      const packet = reviewPacket(proposal, state, session.registry);
      let reviews = new Map();
      let reviewed = 'skipped';
      if (packet.length) {
        reviews = null;
        reviewed = 'unavailable';
        if (review) {
          try {
            const verdict = await review({ topic, packet, signal: runSignal });
            usage = addUsage(usage, verdict.usage);
            elpis.review = verdict.runId;
            reviews = parseReviews(
              verdict.output,
              packet.map((p) => p.ref),
            );
            reviewed = 'done';
          } catch (error) {
            runSignal.throwIfAborted();
            // Without a second opinion the gate falls back to its most conservative path.
            console.warn('复核未完成，本轮不允许推翻已有判断。', failureReason(error));
          }
        }
      }
      const result = applyProposal({
        state,
        registry: session.registry,
        proposal,
        reviews,
        run: { id: runId, at: now, fresh: new Set(session.created) },
        settings,
      });
      const next = result.state;
      next.seen = [
        ...new Set([...next.seen, ...seen.signals.map((s) => s.itemId), ...seen.quarantined]),
      ].slice(-3000);
      for (const entry of [...next.questions, ...next.hypotheses])
        if (humanWork.some((h) => h.id === entry.id) && !entry.researchedAt) entry.researchedAt = at;
      next.lastResearch = {
        runId,
        at,
        outcome: result.outcome,
        summary: proposal.summary,
        reason:
          result.outcome === 'no_update'
            ? proposal.reason ||
              (result.rejected.length
                ? '提出的变化没有通过证据门槛，保留原有判断。'
                : '暂无足够证据更新认知。')
            : '',
        signals: seen.signals.length,
        evidenceAdded: session.created.length,
        changes: result.applied.filter((a) => a.evolution).map((a) => a.evolution),
        rejected: result.rejected.length,
        review: reviewed,
        ...(usage ? { usage } : {}),
      };
      next.runs = {
        count: state.runs.count + 1,
        lastRunAt: at,
        lastSuccessAt: at,
        failures: null,
      };
      next.version = state.version + 1;
      next.updatedAt = at;
      Object.assign(record, {
        outcome: result.outcome,
        summary: proposal.summary,
        evidence: session.created,
        applied: result.applied,
        rejected: result.rejected,
        review: reviewed,
      });
      const log = [finish(record, session, usage, elpis, started), ...runs];
      const keep = referencedEvidence(next, log);
      const kept = session.registry.list().filter((e) => keep.has(e.id));
      await saveTopicState(dir, topic.id, {
        state: next,
        evidence: kept,
        runs: log,
      });
      loaded.set(topic.id, { state: next, evidence: kept, runs: log });
      results.push({
        topic: topic.id,
        outcome: result.outcome,
        applied: result.applied.length,
        rejected: result.rejected.length,
        evidence: session.created.length,
        tokens: usage?.totalTokens || 0,
      });
    } catch (error) {
      signal?.throwIfAborted();
      // Raw provider errors can carry request details, so they are shown only on request.
      if (process.env.RADAR_DEBUG === '1') console.error(error);
      // Running out of budget is not a fault of the topic. Nothing is recorded against it
      // and the unread signals wait for the next day.
      if (meter.budgetError(error, 'research')) {
        results.push({ topic: topic.id, outcome: 'budget' });
        console.warn(topic.title + ' 本轮研究因当日预算用完而中止，认知状态保持不变。');
        manifest.usage.tokens += usage?.totalTokens || 0;
        manifest.updatedAt = at;
        await saveManifest(dir, manifest);
        continue;
      }
      // A failed run changes nothing the agent believes. Signals stay unread for the retry.
      const reason = failureReason(error);
      state.runs.failures = { date: today, count: failures + 1 };
      // Only what was known before the model spoke is kept from a failed run.
      const { id, at: ranAt, signals: read, quarantined } = record;
      const failure = { id, at: ranAt, signals: read, quarantined, outcome: 'failed', error: reason };
      const log = [finish(failure, { log: [] }, usage, {}, started), ...runs];
      await saveTopicState(dir, topic.id, { state, runs: log });
      loaded.set(topic.id, { state, evidence, runs: log });
      results.push({ topic: topic.id, outcome: 'failed', error: reason });
      const prefix = process.env.GITHUB_ACTIONS === 'true' ? '::warning title=议题研究::' : '';
      console.warn(prefix + topic.title + ' 本轮研究失败，认知状态保持不变。', reason);
    }
    manifest.usage.tokens += usage?.totalTokens || 0;
    manifest.usage.runs++;
    manifest.updatedAt = at;
    await saveManifest(dir, manifest);
  }
  if (!manifest.updatedAt) {
    manifest.updatedAt = at;
    await saveManifest(dir, manifest);
  }
  return { results, usage: manifest.usage };
}

function finish(record, session, usage, elpis, started) {
  return {
    ...record,
    durationMs: Date.now() - started,
    tools: session.log.map((entry) => ({
      tool: entry.tool,
      ...(entry.query ? { query: cleanText(String(entry.query), 80) } : {}),
      ...(entry.ref ? { ref: String(entry.ref).slice(0, 8) } : {}),
      ...(entry.section ? { section: String(entry.section).slice(0, 16) } : {}),
    })),
    ...(usage ? { usage } : {}),
    elpis,
  };
}
