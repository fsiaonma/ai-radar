// The editor's desk. A model reads every new foreground item once and says whether a
// programmer moving into AI should spend time on it. Its verdict decides what the news
// list shows by default and what the morning edition is picked from.
import meter from './meter.cjs';

const HOUR = 3_600_000;
export const TYPES = ['发布', '模型', '实践', '观点', '行业', '招聘'];
// From 2 upward an item is shown as worth reading.
export const WORTH = 2;
const han = (s) => typeof s === 'string' && /\p{Script=Han}/u.test(s);
const chinese = (s, max) =>
  han(s) && [...s].length <= max && !/[<>\n]|https?:|www\./i.test(s);
const time = (v) => Date.parse(v?.length === 10 ? v + 'T00:00:00+08:00' : v);

// A finished verdict. Placeholders left by a failed attempt only carry a retry count.
export const verdict = (judgments, id) => {
  const j = judgments?.[id];
  return j && Number.isInteger(j.s) ? j : null;
};

// A reply cut off at the output limit still holds complete rows. Keep those.
function parseRows(raw) {
  const text = String(raw).trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try {
    const { rows } = JSON.parse(text);
    if (Array.isArray(rows)) return rows;
  } catch {}
  const rows = [];
  for (const part of text.match(/\{[^{}]*\}/g) || []) {
    try {
      rows.push(JSON.parse(part));
    } catch {}
  }
  if (!rows.length) throw new Error('rows');
  return rows;
}

/**
 * Judge what has not been judged yet, newest first. Nothing here throws: without a
 * verdict an item simply stays out of the "worth reading" view until a later run.
 */
export async function judge({ items, cache, now, ask, batches = 4, size = 15, hours = 72 }) {
  const judgments = (cache.judgments ??= {});
  const live = new Set(items.map((i) => i.id));
  for (const id of Object.keys(judgments)) if (!live.has(id)) delete judgments[id];
  if (!ask) return 0;
  const pending = items
    .filter((i) => !i.background && now - time(i.publishedAt) < hours * HOUR)
    .filter((i) => !judgments[i.id] || (judgments[i.id].x && judgments[i.id].x < 2))
    .sort((a, b) => time(b.publishedAt) - time(a.publishedAt));
  let done = 0;
  for (let n = 0; n < batches && pending.length; n++) {
    // One batch costs a few thousand tokens. Stop before a request would be refused.
    if (meter.remaining('edit') < 9000) break;
    const batch = pending.splice(0, size);
    // Recent worthwhile headlines let the model fold a later report into the first one.
    const known = items
      .filter((i) => verdict(judgments, i.id)?.s >= WORTH && !judgments[i.id].same)
      .filter((i) => now - time(i.publishedAt) < 72 * HOUR)
      .sort((a, b) => time(b.publishedAt) - time(a.publishedAt))
      .slice(0, 30);
    const records = batch.map((i, n) => ({
      n,
      source: i.sourceName,
      title: i.title.slice(0, 120),
      text: (i.summary || '').slice(0, 200),
    }));
    let rows;
    try {
      const raw = await meter.scope('edit', () =>
        ask({
          task: 'edit',
          records,
          known: known.map((i, k) => ({ e: 'E' + k, title: (judgments[i.id].title || i.title).slice(0, 80) })),
        }),
      );
      rows = parseRows(raw);
    } catch (error) {
      if (meter.budgetError(error, 'edit')) break;
      console.warn('编辑判断本批未完成，稍后重试。');
      rows = [];
    }
    const at = new Date(now).toISOString();
    for (const row of rows) {
      const item = Number.isInteger(row?.n) ? batch[row.n] : null;
      if (!item || verdict(judgments, item.id)) continue;
      const s = Number(row.score);
      if (!Number.isInteger(s) || s < 0 || s > 3 || !TYPES.includes(row.type)) continue;
      if (!chinese(row.title, 60) || !chinese(row.summary, 110)) continue;
      if (s >= WORTH && !chinese(row.why, 70)) continue;
      const same =
        Number.isInteger(row.same) && row.same !== row.n && batch[row.same]
          ? batch[row.same].id
          : typeof row.same === 'string' && /^E\d+$/.test(row.same)
            ? known[Number(row.same.slice(1))]?.id
            : undefined;
      judgments[item.id] = {
        s,
        t: row.type,
        title: row.title.trim(),
        summary: row.summary.trim(),
        ...(chinese(row.why, 70) ? { why: row.why.trim() } : {}),
        ...(same && same !== item.id ? { same } : {}),
        at,
      };
      done++;
    }
    // Two failed attempts are enough. The item stays available under "all" and in search.
    for (const item of batch)
      if (!verdict(judgments, item.id)) judgments[item.id] = { x: (judgments[item.id]?.x || 0) + 1 };
  }
  return done;
}

/**
 * The published view of the archive: Chinese copy from the editor, its verdict, and
 * reports of one event folded into a single entry that lists every outlet.
 * The input rows are left untouched, because research reads the original excerpts.
 */
export function editorial(items, judgments = {}) {
  const byId = new Map();
  const rows = items.map((item) => {
    const j = verdict(judgments, item.id);
    const copy = { ...item, sources: [...(item.sources || [])] };
    if (j) {
      copy.worth = j.s;
      copy.type = j.t;
      if (j.why) copy.why = j.why;
      // One short Chinese headline and one sentence of fact for every entry. What the
      // publisher wrote stays one tap away.
      copy.originalTitle = item.title;
      copy.originalSummary = item.summary || '';
      copy.title = j.title;
      copy.summary = j.summary;
      copy.ai = true;
    }
    byId.set(copy.id, copy);
    return copy;
  });
  const folded = new Set();
  const target = (id) => {
    // Follow "same as" links to the first report, guarding against loops.
    const seen = new Set([id]);
    for (let next = verdict(judgments, id)?.same; next && byId.has(next) && !seen.has(next); ) {
      seen.add(next);
      id = next;
      next = verdict(judgments, id)?.same;
    }
    return id;
  };
  for (const row of rows) {
    const lead = byId.get(target(row.id));
    if (!lead || lead === row || folded.has(lead.id)) continue;
    for (const s of row.sources)
      if (!lead.sources.some((o) => o.url === s.url)) lead.sources.push(s);
    lead.worth = Math.max(lead.worth ?? 0, row.worth ?? 0);
    folded.add(row.id);
  }
  return rows
    .filter((row) => !folded.has(row.id))
    .map((row) => {
      const outlets = new Set(row.sources.map((s) => s.sourceId)).size;
      return outlets > 1 ? { ...row, outlets } : row;
    });
}

// What research is given: the excerpts as the publishers wrote them.
export const original = (i) =>
  i.originalTitle ? { ...i, title: i.originalTitle, summary: i.originalSummary ?? '' } : i;
