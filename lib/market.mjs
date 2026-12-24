// Indeed Hiring Lab, US industry CSV, CC BY 4.0. Preserve the vintage for each edition:
// the last observation can be earlier than the issue date and the series can be revised.
const url = 'https://raw.githubusercontent.com/hiring-lab/job_postings_tracker/master/US/job_postings_by_sector_US.csv';
const day = 86400000;
const maxBytes = 24 * 1024 * 1024;

export function validMarket(series, date) {
  const { dates, values } = series ?? {};
  if (!Array.isArray(dates) || !Array.isArray(values) || dates.length !== 31 || values.length !== 31) return false;
  const lag = Date.parse(date) - Date.parse(dates.at(-1));
  if (!(lag >= 0 && lag <= 45 * day)) return false;
  return dates.every((d, i) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d &&
    (!i || Date.parse(d) - Date.parse(dates[i - 1]) === day) &&
    Number.isFinite(values[i]) && values[i] >= 0 && values[i] < 100000);
}

export function parseMarket(csv, date) {
  // Match only the five unquoted columns in this specific sector; ignore new postings
  // and sectors with commas. Reject changes to the upstream schema.
  if (!csv.startsWith('date,jobcountry,indeed_job_postings_index,variable,display_name\n') &&
      !csv.startsWith('date,jobcountry,indeed_job_postings_index,variable,display_name\r\n')) return null;
  const samples = new Map();
  const rows = /^(\d{4}-\d\d-\d\d),US,(\d+(?:\.\d+)?),total postings,Software Development\r?$/gm;
  for (const [, stamp, value] of csv.matchAll(rows)) {
    if (stamp > date) continue;
    if (samples.has(stamp)) return null;
    samples.set(stamp, Number(value));
  }
  const dates = [...samples.keys()].sort().slice(-31);
  const series = { dates, values: dates.map((d) => samples.get(d)) };
  return validMarket(series, date) ? series : null;
}

export async function collectMarket({ date, signal, fetchImpl = fetch }) {
  const timeout = AbortSignal.timeout(18000);
  const res = await fetchImpl(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    redirect: 'error',
  });
  if (!res.ok || !res.body) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  return parseMarket(Buffer.concat(chunks).toString('utf8'), date);
}

// Keep the statistical interpretation tied directly to observations. The model
// writes the career advice, never the published counts, rank or index changes.
export function employmentReading({ hiring, hiringCn, market }) {
  const sentences = [];
  if (market) {
    const current = market.values.at(-1);
    const compare = (days) => {
      const diff = Math.round((current - market.values.at(-1 - days)) * 100);
      return diff === 0
        ? '与 ' + days + ' 天前持平'
        : '比 ' + days + ' 天前' + (diff > 0 ? '高 ' : '低 ') + (Math.abs(diff) / 100).toFixed(2) + ' 点';
    };
    sentences.push('截至 ' + market.dates.at(-1) + '，美国软件开发在招职位指数' + compare(7) + '，' + compare(30) + '。');
  }
  if (hiring) {
    const count = hiring.sources.filter((s) => s.ok).length;
    const ranked = hiring.roles.filter((r) => r.month).sort((a, b) => b.month - a.month);
    const leader = ranked.filter((r) => r.month === ranked[0]?.month);
    if (ranked.length) {
      const top = leader.map((r) => r.name).join('、') + (leader.length > 1 ? '各' : '有') + ' ' + leader[0].month + ' 条';
      sentences.push('在 ' + count + ' 家海外公司的样本中，近 30 天发布且仍在招的 ' + hiring.month +
        ' 条可归类公告里，' + top + '，' + (leader.length > 1 ? '并列' : '数量') + '最多。');
      sentences.push('较早发布的职位可能已经下架，不能用两个星期的公告数差值推算招聘增幅。');
    } else {
      sentences.push('本期 ' + count + ' 家海外公司的样本中未匹配到可归类岗位的近月公告，无法据此判断招聘需求。');
    }
  }
  if (hiringCn) {
    const count = hiringCn.sources.filter((s) => s.ok).length;
    const ranked = hiringCn.roles.filter((r) => r.month).sort((a, b) => b.month - a.month);
    const leader = ranked.filter((r) => r.month === ranked[0]?.month);
    if (ranked.length) {
      const top = leader.map((r) => r.name).join('、') + (leader.length > 1 ? '各' : '有') + ' ' + leader[0].month + ' 条';
      sentences.push('国内样本覆盖 ' + count + ' 家公司，近 30 天按最近更新且仍在招的公告有 ' + hiringCn.month +
        ' 条可归类记录，' + top + '，' + (leader.length > 1 ? '并列' : '数量') + '最多。');
    } else {
      sentences.push('国内 ' + count + ' 家公司的样本中未匹配到可归类岗位的近月公告。');
    }
  }
  return sentences.join('');
}
