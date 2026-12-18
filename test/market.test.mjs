import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectMarket, parseMarket, validMarket } from '../lib/market.mjs';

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
