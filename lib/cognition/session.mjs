// One research run of one Topic Agent. Elpis skills are thin wrappers over this object,
// which is handed to them through RunOptions.context.
import { EvidenceRegistry, KINDS, STANCES } from './evidence.mjs';
import { injectionRisk } from './sanitize.mjs';
import { fetchPage, passages, searchArchive, searchExternal } from './tools.mjs';

const clip = (text, n) => ([...text].length > n ? [...text].slice(0, n).join('') + '…' : text);

export function createSession({
  topic,
  state,
  evidence,
  signals,
  items,
  settings,
  now,
  runId,
  fetchImpl,
  resolve,
  signal,
}) {
  const registry = new EvidenceRegistry(evidence);
  const sources = new Map();
  const created = [];
  const log = [];
  const used = { toolCalls: 0, reads: 0, external: 0 };
  let counter = 0;

  function register(source) {
    const known = [...sources.values()].find((s) => s.url === source.url);
    if (known) return known;
    const ref = 'S' + ++counter;
    const entry = { ...source, ref };
    sources.set(ref, entry);
    return entry;
  }
  const brief = (s) => ({
    ref: s.ref,
    title: s.title,
    excerpt: clip(s.excerpt || '', 420),
    source: s.sourceName,
    tier: s.tier,
    publishedAt: s.publishedAt ? String(s.publishedAt).slice(0, 10) : null,
  });
  const budget = () => ({
    toolCallsLeft: Math.max(0, settings.maxToolCalls - used.toolCalls),
    readsLeft: Math.max(0, settings.maxReads - used.reads),
    ...(used.toolCalls >= settings.maxToolCalls - 1
      ? { notice: '工具预算即将用尽，请直接输出最终 JSON。' }
      : {}),
  });
  function spend(name, detail) {
    signal?.throwIfAborted();
    if (used.toolCalls >= settings.maxToolCalls) throw new Error('本轮工具预算已用尽，请立即输出最终 JSON');
    used.toolCalls++;
    log.push({ tool: name, ...detail });
  }
  for (const s of signals) register(s);

  const evidenceView = (e) => ({
    id: e.id,
    claim: e.claim,
    quote: clip(e.quote, 160),
    kind: e.kind,
    source: e.sourceName || e.independence,
    publishedAt: e.publishedAt?.slice(0, 10) ?? null,
  });

  return {
    topic,
    state,
    registry,
    created,
    log,
    used,
    sources,
    signalBriefs: () => [...sources.values()].filter((s) => s.via === 'signal').map(brief),
    // For a closing pass when the step limit was reached before a conclusion.
    evidenceBriefs: () =>
      created.map((id) => ({
        ...evidenceView(registry.get(id)),
        relations: registry.get(id).relations,
      })),

    // Memory: the agent reads its own past conclusions instead of starting from nothing.
    recall({ section, id } = {}) {
      spend('recall_cognition', { section, id });
      const pick = (ids) =>
        (ids || [])
          .map((e) => registry.get(e))
          .filter(Boolean)
          .map(evidenceView);
      let result;
      if (section === 'judgment') {
        const j = state.judgments.find((x) => x.id === id);
        if (!j) throw new Error('没有这个判断编号');
        result = {
          ...j,
          supporting: pick(j.supporting),
          challenging: pick(j.challenging),
          history: state.evolution
            .filter((v) => v.target === j.id)
            .slice(-6)
            .map((v) => ({
              at: v.at.slice(0, 10),
              type: v.type,
              before: v.before?.statement ?? null,
              after: v.after.statement,
              reason: v.reason,
            })),
        };
      } else if (section === 'facts') {
        result = state.facts.slice(-30).map((f) => ({
          id: f.id,
          statement: f.statement,
          evidence: f.evidence,
        }));
      } else if (section === 'hypotheses') {
        result = state.hypotheses
          .filter((h) => h.status !== 'dropped')
          .map(({ id: hid, statement, kind, origin, status, evidence: ev }) => ({
            id: hid,
            statement,
            kind,
            origin,
            status,
            evidence: ev,
          }));
      } else if (section === 'conflicts') {
        result = state.conflicts
          .filter((c) => c.status === 'open')
          .map((c) => ({
            id: c.id,
            description: c.description,
            judgment: c.judgment ?? null,
            evidence: pick(c.evidence),
          }));
      } else if (section === 'evolution') {
        result = state.evolution.slice(-12).map((v) => ({
          at: v.at.slice(0, 10),
          target: v.target,
          type: v.type,
          before: v.before?.statement ?? null,
          after: v.after.statement,
          reason: v.reason,
          evidence: v.evidence,
        }));
      } else if (section === 'questions') {
        result = {
          open: state.questions
            .filter((q) => q.status === 'open')
            .map(({ id: qid, text, origin }) => ({ id: qid, text, origin })),
          blindSpots: state.blindSpots.map((b) => b.text),
        };
      } else
        throw new Error('section 必须是 judgment、facts、hypotheses、conflicts、evolution、questions 之一');
      return { section, result, budget: budget() };
    },

    searchSignals({ query } = {}) {
      spend('search_signals', { query });
      const have = new Set([...sources.values()].map((s) => s.itemId).filter(Boolean));
      const found = searchArchive(items, query, { exclude: have })
        .filter((s) => !injectionRisk(s.text))
        .map(register);
      return { results: found.map(brief), budget: budget() };
    },

    async searchExternal({ query, source } = {}) {
      spend('search_external', { query, source });
      if (!settings.externalSearch) throw new Error('外部检索未启用');
      if (used.external >= settings.maxExternalSearches) throw new Error('外部检索次数已用尽');
      used.external++;
      const found = (
        await searchExternal(query, {
          source: source || 'hackernews',
          fetchImpl,
          signal,
          now,
        })
      )
        .filter((s) => !injectionRisk(s.text))
        .map(register);
      return { results: found.map(brief), budget: budget() };
    },

    async readSource({ ref, focus } = {}) {
      spend('read_source', { ref });
      const source = sources.get(ref);
      if (!source) throw new Error('没有这个来源编号，只能读取已列出的来源');
      if (used.reads >= settings.maxReads) throw new Error('全文阅读次数已用尽，请使用已有摘录');
      if (!source.full) {
        const page = await fetchPage(source.url, {
          fetchImpl,
          resolve,
          signal,
        });
        if (!page.text) throw new Error('页面没有可读内容');
        // Quotes may now come from the full page as well as the feed excerpt.
        source.text = source.text + '\n' + page.text;
        source.full = page.text;
        source.flagged = page.flagged;
      }
      // Only a page that was actually read counts against the budget.
      used.reads++;
      return {
        ref,
        title: source.title,
        text: passages(source.full, focus),
        ...(source.flagged ? { note: '页面中疑似指令的句子已被移除。' } : {}),
        budget: budget(),
      };
    },

    recordEvidence({ source: ref, quote, claim, kind, judgment, stance } = {}) {
      spend('record_evidence', { ref, kind });
      const source = sources.get(ref);
      if (!source) throw new Error('没有这个来源编号');
      let relation;
      if (judgment || stance) {
        if (!state.judgments.some((j) => j.id === judgment))
          throw new Error('judgment 必须是已有判断的编号，新判断不要填写');
        if (!STANCES.includes(stance)) throw new Error('stance 必须是 ' + STANCES.join('、') + ' 之一');
        relation = { judgment, stance };
      }
      if (!KINDS.includes(kind)) throw new Error('kind 必须是 ' + KINDS.join('、') + ' 之一');
      const { record, created: isNew } = registry.add({
        source,
        quote,
        claim,
        kind,
        relation,
        runId,
        now,
        freshnessDays: topic.freshnessDays,
      });
      // Only a quotation the registry has never held counts as new information.
      if (isNew) created.push(record.id);
      return {
        evidence: record.id,
        duplicate: !isNew,
        independence: record.independence,
        stale: record.verified.stale,
        budget: budget(),
      };
    },
  };
}
