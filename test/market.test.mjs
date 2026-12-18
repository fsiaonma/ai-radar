import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectMarket, employmentReading, parseMarket, validMarket } from '../lib/market.mjs';

const header = 'date,jobcountry,indeed_job_postings_index,variable,display_name';
const rows = Array.from({ length: 33 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);
  return date + ',US,' + (80 + i / 10) + ',total postings,Software Development';
});
const date = '2026-12-01';
const csv = (...lines) => [header, ...lines].join('\r\n');

test('US software index keeps exactly 31 daily observations and excludes future or unrelated series', async () => {
  const data = csv(...rows.toReversed(), rows[8].replace('total postings', 'new postings'),
    rows[1].replace('US,', 'CA,'), rows[7].replace('Development', 'Support'));
  const result = await collectMarket({ date, fetchImpl: async () => new Response(data) });
  assert.equal(result.dates.at(-1), date);
  assert.equal(result.values.at(-1), 83);
  assert.equal(result.values.at(-8), 82.3);
  assert.equal(result.values.at(-31), 80);
  assert.equal(validMarket(result, '2026-12-17'), true);
  assert.equal(validMarket(result, '2026-11-30'), false);
  assert.equal(validMarket(result, '2027-03-21'), false);
  assert.equal(validMarket({ ...result, values: result.values.with(1, '91') }, date), false);
});

test('market gaps, duplicates, schema changes and errors never become false zero values', async () => {
  for (const content of [
    csv(...rows, rows[3]), csv(...rows.toSpliced(7, 1)), csv(...rows).replace('variable', 'other'),
    csv(...rows).replace('US,80.1', 'US,NA'),
  ]) assert.equal(parseMarket(content, date), null);
  assert.equal(await collectMarket({date, fetchImpl: async () => new Response(null, {status: 503})}), null);
});

test('reading uses dated index point changes, successful boards only, and handles ties and empty samples', async () => {
  const market = parseMarket(csv(...rows), date);
  market.values[0] = market.values.at(-1);
  market.values[23] = 83.59;
  const hiring = {
    sources: [{ok:true},{ok:false}], roles: [{name:'前端',month:3},{name:'后端',month:3}], month:6,
  };
  const note = employmentReading({ hiring, market });
  assert.match(note, /截至 2026-12-01.*低 0.59 点，与 30 天前持平/);
  assert.match(note, /1 家海外公司.*6 条.*前端、后端各 3 条，并列最多/);
  assert.match(employmentReading({ hiring: { ...hiring, roles: [], month: 0 } }), /无法据此判断招聘需求/);
  assert.equal(employmentReading({}), '');
});
