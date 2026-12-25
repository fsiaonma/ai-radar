'use strict';
// Deferred until app.js has installed the shared reader, theme, and source helpers.
const reports = (() => {
  let selected = '',
    projectType = 'all',
    sortBy = 'rank',
    language = '';
  const number = (n) => n.toLocaleString('en-US');
  const fullDate = (d) =>
    d.slice(0, 4) + ' 年 ' + Number(d.slice(5, 7)) + ' 月 ' + Number(d.slice(8, 10)) + ' 日';
  const shortDate = (d) => d.slice(5, 10).replace('-', '/');
  const when = (value) => {
    const at = Date.parse(value);
    if (!Number.isFinite(at)) return '';
    const t = new Date(at + 8 * 3600_000).toISOString();
    const day = `${Number(t.slice(5, 7))} 月 ${Number(t.slice(8, 10))} 日`;
    return /^\d{4}-\d\d-\d\d(?:T00:00:00(?:\.000)?Z)?$/.test(value) ? day : `${day} ${t.slice(11, 16)}`;
  };
  const rankText = (n) => String(n).padStart(2, '0');
  const external = 'target="_blank" rel="noopener noreferrer"';
  const github = '<img width="20" height="20" class="mono" alt="" src="logos/github.svg">';
  const elpis = 'fsiaonma/elpis';
  const isElpis = (repo) => repo.name.toLowerCase() === elpis;
  const pin = '<span class="repo-pin">置顶</span>';
  function picker(id, label, list, active) {
    const options = list
      .map(
        ([v, text]) => `<option value="${esc(v)}"${active === v ? ' selected' : ''}>${esc(text)}</option>`,
      )
      .join('');
    return `<span class="report-picker"><select class="report-select" id="${id}" aria-label="${esc(label)}">${options}</select>${icon('down', 18)}</span>`;
  }
  const urlOK = (url) => {
    try {
      const u = new URL(url);
      return /^(https?):$/.test(u.protocol) && !u.username && !u.password;
    } catch {
      return false;
    }
  };
  const validTime = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));
  function valid(s) {
    const chartOK = (chart) =>
      chart &&
      validTime(chart.checkedAt) &&
      (!chart.previousAt || validTime(chart.previousAt)) &&
      Array.isArray(chart.items) &&
      (chart.items.length ? validTime(chart.lastSuccess) : !!chart.error) &&
      chart.items.every(
        (repo) =>
          repo &&
          /^[\w-]+\/[\w.-]+$/.test(repo.name) &&
          repo.url === 'https://github.com/' + repo.name &&
          typeof repo.description === 'string' &&
          typeof repo.language === 'string' &&
          [repo.rank, repo.stars, repo.todayStars].every((n) => Number.isSafeInteger(n) && n >= 0) &&
          [repo.delta, repo.previousRank].every((n) => n === null || Number.isSafeInteger(n)),
      );
    return (
      Array.isArray(s.daily) &&
      s.daily.every(
        (issue) =>
          issue &&
          /^\d{4}-\d{2}-\d{2}$/.test(issue.date) &&
          validTime(issue.date) &&
          validTime(issue.generatedAt) &&
          Number.isSafeInteger(issue.total) &&
          Number.isSafeInteger(issue.sourceCount) &&
          Array.isArray(issue.stories) &&
          issue.stories.length &&
          issue.stories.every(
            (i) =>
              i &&
              /^[0-9a-f]{18}$/.test(i.id) &&
              urlOK(i.url) &&
              typeof i.sourceId === 'string' &&
              typeof i.sourceName === 'string' &&
              typeof i.title === 'string',
          ),
      ) &&
      (s.trending === null || chartOK(s.trending)) &&
      Array.isArray(s.trendHistory) &&
      s.trendHistory.every(chartOK)
    );
  }
  function preview() {
    const edition = data.daily?.[0];
    const items = data.trending?.items || [];
    const featured = items.find(isElpis);
    const hot = items.filter((item) => !isElpis(item)).slice(0, 3);
    return `<section class="panel report-preview">
      ${
        edition
          ? `<a href="#daily" class="preview-issue"><div class="listhead"><h2>${icon('newspaper', 20)}今日精选</h2>
        <span>${shortDate(edition.date)} · ${edition.stories.length} 条精选</span></div>
        <strong>${esc(edition.headline)}${icon('arrow', 17)}</strong></a>`
          : ''
      }
      <div class="preview-repos"><div class="listhead"><h2>${github}开源热榜</h2>${items.length ? '<span>今日新增星标</span>' : ''}</div>
        <a href="https://github.com/${elpis}" ${external} class="mini-repo mini-pinned">
          ${pin}<strong>${elpis}</strong>${featured ? `<span>+${number(featured.todayStars)}</span>` : icon('external', 15)}</a>
        ${hot
          .map(
            (i) => `<a href="${esc(i.url)}" ${external} class="mini-repo" title="${esc(i.name)}">
          <b>${rankText(i.rank)}</b><strong>${esc(i.name.split('/')[1])}</strong><span>+${number(i.todayStars)}</span></a>`,
          )
          .join('')}
        <a class="full" href="#trending">查看 GitHub 热榜 ${icon('arrow', 15)}</a></div>
    </section>`;
  }
  function blank(title, hint, link, label) {
    return `<section class="panel empty"><h1>${title}</h1><p>${hint}</p><a class="original" href="${link}">${label} ${icon('arrow', 16)}</a></section>`;
  }
  // The mirror can also be read straight from snapshot.js, without a network request.
  const roleLabels = ['前端', '后端', '客户端', '测试', '架构', 'AI 应用', 'FDE'];
  const knownRoles = (roles) =>
    Array.isArray(roles) &&
    (roles.length === roleLabels.length || roles.length === roleLabels.length - 1) &&
    roles.every((r, i) => r?.name === roleLabels[i]);
  const boardURL = (v) => typeof v === 'string' && /^https:\/\/jobs\.ashbyhq\.com\/[\w-]+(?:\/[\w-]+)?\/?$/.test(v);
  const cnBoardURL = (v) =>
    typeof v === 'string' &&
    /^https:\/\/(?:careers\.tencent\.com|talent\.alibaba\.com|hr\.163\.com|jobs\.bytedance\.com|jobs\.mihoyo\.com|careers\.pinduoduo\.com|hr\.huya\.com|hr\.vip\.com|careers\.joyy\.com|www\.joyy\.com)(?:\/|$)/.test(v);
  function marketFigure(market, day) {
    const { dates, values } = market ?? {};
    if (!Array.isArray(dates) || !Array.isArray(values) || dates.length !== 31 || values.length !== 31 ||
        !dates.every((d, i) => /^\d{4}-\d\d-\d\d$/.test(d) && validTime(d) && d <= day &&
          (!i || Date.parse(d) - Date.parse(dates[i - 1]) === 86400000)) ||
        !values.every((v) => Number.isFinite(v) && v >= 0 && v < 100000)) return '';
    const current = values.at(-1);
    const difference = (n) => {
      const delta = current - values.at(-1 - n);
      return (delta > 0 ? '+' : '') + delta.toFixed(2);
    };
    const low = Math.floor(Math.min(...values));
    const high = Math.max(low + 1, Math.ceil(Math.max(...values)));
    const y = (v) => (89 - ((v - low) * 80) / (high - low)).toFixed(2);
    const points = values.map((v, i) => `${i * 10 + 6},${y(v)}`).join(' ');
    const ends = `${shortDate(dates[0])} 至 ${shortDate(dates[30])}`;
    return `<section class="employment-index">
      <div class="employment-title"><h3>美国软件开发在招职位指数</h3><span>截至 ${dates[30]}</span></div>
      <div class="index-data">
        <div><strong>${current.toFixed(2)}</strong>
          <p>较 7 天前 <b>${difference(7)} 点</b></p><p>较 30 天前 <b>${difference(30)} 点</b></p>
        </div>
        <div class="market-curve">
          <div class="market-scale"><span>${high}</span><span>${low}</span></div>
          <svg viewBox="0 0 312 98" role="img" aria-label="${ends}，指数从 ${values[0].toFixed(2)} 变为 ${current.toFixed(2)}">
            <defs><linearGradient id="index-fill" x1="0" x2="0" y1="0" y2="1">
              <stop stop-color="currentColor" stop-opacity=".19"/><stop offset="1" stop-color="currentColor" stop-opacity=".015"/>
            </linearGradient></defs>
            <path d="M6 9H306 M6 49H306 M6 89H306" class="curve-grid"/>
            <polygon points="6,89 ${points} 306,89" fill="url(#index-fill)"/>
            <polyline points="${points}" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2"/>
            <circle cx="306" cy="${y(current)}" r="3.6" fill="currentColor"/>
            ${values.map((v, i) => `<circle cx="${i * 10 + 6}" cy="${y(v)}" r="5" class="market-point"><title>${dates[i]} · ${v.toFixed(2)}</title></circle>`).join('')}
          </svg>
          <div class="market-axis">${[0, 15, 30].map((i) => `<span>${shortDate(dates[i])}</span>`).join('')}</div>
        </div>
      </div>
      <p class="employment-note">季调后 7 日移动平均，2020-02-01 为 100。数据按周更新。节选自
        <a href="https://github.com/hiring-lab/job_postings_tracker/blob/master/US/job_postings_by_sector_US.csv" ${external}>Indeed Hiring Lab</a>（<a href="https://creativecommons.org/licenses/by/4.0/" ${external}>CC BY 4.0</a>），由 AI Radar 计算点差。</p>
    </section>`;
  }

  function hiringFigure(hiring, day) {
    if (!hiring || !validTime(hiring.asOf)) return '';
    const { roles, sources, examples, week, previous, month } = hiring;
    if (!knownRoles(roles) ||
        !['week', 'previous', 'month'].every((key) =>
          roles.every((r) => Number.isSafeInteger(r[key]) && r[key] >= 0) &&
          roles.reduce((total, r) => total + r[key], 0) === hiring[key]) ||
        !Array.isArray(sources) || !sources.length || !sources.every((s) => s?.name && boardURL(s.url)) ||
        !Array.isArray(examples)) return '';
    const active = sources.filter((s) => s.ok);
    if (!active.length) return '';
    const skipped = sources.filter((s) => !s.ok);
    const peak = Math.max(...roles.map((r) => r.month), 1);
    const matching = examples.filter((e) => e?.title && validTime(e.date) && boardURL(e.url) &&
      active.some((s) => e.company === s.name && e.url.startsWith(s.url + '/')));
    const bars = roles.map((r) =>
      `<tr><th scope="row">${r.name}</th><td>${r.week}</td><td>${r.previous}</td>
       <td><div class="month-cell"><span aria-hidden="true"><i style="width:${(100 * r.month / peak).toFixed(2)}%"></i></span>${r.month}</div></td><td class="fill"></td></tr>`).join('');
    return `<section class="employment-sample">
      <div class="employment-title"><h3>海外科技公司在招公告</h3><span>截至 ${esc(day)} · ${active.length} 家公司</span></div>
      <table class="role-counts">
        <thead><tr><th scope="col">岗位方向</th><th scope="col">近 7 天</th><th scope="col">此前 7 天</th><th scope="col">近 30 天</th><td class="fill"></td></tr></thead>
        <tbody>${bars}</tbody>
        <tfoot><tr><th scope="row">合计</th><td>${week}</td><td>${previous}</td><td>${month}</td><td class="fill"></td></tr></tfoot>
      </table>
      <p class="employment-note">仅统计采集时仍在招且能按标题归类的公告。按最近发布日期分组，含重发，近 30 天包含近 7 天。0 表示样本中未匹配到公告。以上数据无法代表中国市场或新增就业人数。</p>
      <details class="job-sources">
        <summary>查看招聘来源${matching.length ? '和职位示例' : ''} ${icon('down', 15)}</summary>
        <p class="employment-note">采集于 ${stamp(hiring.asOf)}（北京时间）</p>
        <div class="board-links">${active.map((s) => `<a href="${esc(s.url)}" ${external}>${esc(s.name)} ${icon('external', 12)}</a>`).join('')}</div>
        ${skipped.length ? `<p class="employment-note">数据暂缺，未计入本期的公司有 ${skipped.map((s) => esc(s.name)).join('、')}。</p>` : ''}
        ${matching.map((e) => `<a class="job-example" href="${esc(e.url)}" ${external}><span>${esc(shortDate(e.date))} · ${esc(e.role)} · ${esc(e.company)}</span><b>${esc(e.title)} ${icon('external', 13)}</b></a>`).join('')}
      </details>
    </section>`;
  }

  function hiringCnFigure(hiring, day) {
    if (!hiring || !validTime(hiring.asOf)) return '';
    const { roles, sources, examples, week, previous, month } = hiring;
    if (!knownRoles(roles) ||
        !['week', 'previous', 'month'].every((key) =>
          roles.every((r) => Number.isSafeInteger(r[key]) && r[key] >= 0) &&
          roles.reduce((total, r) => total + r[key], 0) === hiring[key]) ||
        !Array.isArray(sources) || !sources.length || !sources.every((s) => s?.name && cnBoardURL(s.url)) ||
        !Array.isArray(examples)) return '';
    const active = sources.filter((s) => s.ok);
    if (!active.length) return '';
    const skipped = sources.filter((s) => !s.ok);
    const peak = Math.max(...roles.map((r) => r.month), 1);
    const matching = examples.filter((e) => e?.title && validTime(e.date) && cnBoardURL(e.url) &&
      active.some((s) => e.company === s.name));
    const bars = roles.map((r) =>
      `<tr><th scope="row">${r.name}</th><td>${r.week}</td><td>${r.previous}</td>
       <td><div class="month-cell"><span aria-hidden="true"><i style="width:${(100 * r.month / peak).toFixed(2)}%"></i></span>${r.month}</div></td><td class="fill"></td></tr>`).join('');
    return `<section class="employment-sample employment-sample-cn">
      <div class="employment-title"><h3>国内科技公司在招公告</h3><span>截至 ${esc(day)} · ${active.length} 家公司</span></div>
      <table class="role-counts">
        <thead><tr><th scope="col">岗位方向</th><th scope="col">近 7 天</th><th scope="col">此前 7 天</th><th scope="col">近 30 天</th><td class="fill"></td></tr></thead>
        <tbody>${bars}</tbody>
        <tfoot><tr><th scope="row">合计</th><td>${week}</td><td>${previous}</td><td>${month}</td><td class="fill"></td></tr></tfoot>
      </table>
      <p class="employment-note">仅统计采集时仍在招且能按标题归类的研发相关公告。有更新时间的岗位按最近更新日期分组，近 30 天包含近 7 天；米哈游等仅提供在招列表的岗位只计入近 30 天。拼多多为官网公开的校招池。唯品会、虎牙、欢聚待接入公开接口。0 表示未匹配到公告。不能代表全行业就业。</p>
      <details class="job-sources">
        <summary>查看招聘来源${matching.length ? '和职位示例' : ''} ${icon('down', 15)}</summary>
        <p class="employment-note">采集于 ${stamp(hiring.asOf)}（北京时间）</p>
        <div class="board-links">${active.map((s) => `<a href="${esc(s.url)}" ${external}>${esc(s.name)} ${icon('external', 12)}</a>`).join('')}</div>
        ${skipped.length ? `<p class="employment-note">数据暂缺，未计入本期的公司有 ${skipped.map((s) => esc(s.name)).join('、')}。</p>` : ''}
        ${matching.map((e) => `<a class="job-example" href="${esc(e.url)}" ${external}><span>${esc(shortDate(e.date))} · ${esc(e.role)} · ${esc(e.company)}</span><b>${esc(e.title)} ${icon('external', 13)}</b></a>`).join('')}
      </details>
    </section>`;
  }

  function employmentReport(issue, career, links) {
    const market = marketFigure(issue.market, issue.statsDate || issue.date);
    const hiring = hiringFigure(issue.hiring, issue.statsDate || issue.date);
    const hiringCn = hiringCnFigure(issue.hiringCn, issue.statsDate || issue.date);
    if (!career && !market && !hiring && !hiringCn) return '';
    return `<section class="dev-guide employment" id="career" aria-labelledby="employment-title">
      <div class="guide-heading">
        <h2 id="employment-title">${icon('trending', 21)}程序员就业趋势</h2>
        <span>${career ? 'AI 解读 · ' + stamp(issue.analysis.generatedAt) + (validTime(issue.reviewedAt) ? ' · 已校订' : '') : '本期数据报告'}</span>
      </div>
      ${issue.employmentReading ? `<p class="career-summary"><strong>招聘数据速读</strong>${esc(issue.employmentReading)}</p>` : ''}
      ${career
        ? `<p class="career-summary"><strong>工作与求职</strong>${esc(career.outlook)} ${links(career.refs)}</p>`
        : '<p class="guide-note">本期暂未生成 AI 岗位分析，以下为公开招聘数据。</p>'}
      ${market || '<p class="employment-note">本期暂无完整的美国软件开发职位指数。</p>'}
      ${hiring || '<p class="employment-note">本期未取得有效的海外企业招聘样本。</p>'}
      ${hiringCn || '<p class="employment-note">本期未取得有效的国内企业招聘样本。</p>'}
      ${career ? `<div class="career-roles" id="roles">
        <div class="employment-title"><h3>${career.roles.length > 6 ? '七类' : '六类'}岗位的影响与实践</h3><span>点击岗位展开建议</span></div>
        ${career.roles.map((r, i) => `<details class="role-reading"${i ? '' : ' open'}>
          <summary>${esc(r.name)}${icon('down', 17)}</summary>
          <p><strong>工作变化</strong>${esc(r.impact)} ${links(r.refs)}</p>
          <p><strong>作品建议</strong>${esc(r.project)}</p>
        </details>`).join('')}
        <p class="employment-note">岗位解读基于本期报道，供学习和求职参考。具体要求请核对目标职位说明。</p>
      </div>` : ''}
    </section>`;
  }

  // The validated career reading of an edition, with a resolver for its citations.
  function reading(issue) {
    const { analysis, stories } = issue;
    if (!analysis || !Array.isArray(stories) || !stories.length) return {};
    // Resolve citations exclusively against this edition, never against model-provided URLs.
    const sources = new Map(stories.map((story, i) => [story.id, { story, number: rankText(i + 1) }]));
    if (sources.size !== stories.length || !stories.every((story) => urlOK(story.url))) return {};
    const cited = (refs) => Array.isArray(refs) && refs.length && refs.every((id) => sources.has(id));
    const links = (ids) =>
      ids
        .map((id) => {
          const { story, number } = sources.get(id);
          const title = esc(story.title);
          return `<a class="guide-ref" href="${esc(story.url)}" ${external} title="${title}" aria-label="原文 ${number} ${title}">原文 ${number}${icon('external', 13)}</a>`;
        })
        .join(' ');
    const report = analysis.career;
    const career =
      report?.outlook &&
      report.skills &&
      report.plan &&
      cited(report.refs) &&
      knownRoles(report.roles) &&
      report.roles.every((r) => r.impact && r.project && cited(r.refs))
        ? report
        : null;
    return career ? { career, links } : {};
  }
  function developerGuide(issue) {
    const { career, links } = reading(issue);
    return employmentReport(issue, career, links);
  }
  // Shown under the career topic. Each edition keeps its own figures and citations.
  function employment(date) {
    const issues = (data.daily || []).filter((issue) => developerGuide(issue));
    const issue = issues.find((i) => i.date === date) || issues[0];
    if (!issue) return '';
    const dates = issues.map((i, index) => [index ? i.date : '', i.date + (index ? '' : ' · 最新')]);
    return `<div class="edition-paper career-paper">
      <div class="career-bar">
        <span>数据与解读按期生成，引用的是当期<a href="#daily/${issue.date}">今日精选</a>的报道</span>
        ${issues.length > 1 ? picker('career-edition', '选择期数', dates, issue === issues[0] ? '' : issue.date) : ''}
      </div>
      ${developerGuide(issue)}
    </div>`;
  }
  function daily() {
    const editions = data.daily || [];
    const issue = selected ? editions.find((e) => e.date === selected) : editions[0];
    if (!issue)
      return editions.length
        ? blank('这期精选未收录', '这里可以回看最近 30 期精选。', '#daily', '阅读最新一期')
        : blank('今日精选', '暂时没有已发布的精选，先浏览最新资讯。', '#home', '查看资讯');
    const { date: day, stories } = issue;
    const releases = (Array.isArray(issue.releases) ? issue.releases : []).filter(
      (r) => r && typeof r.title === 'string' && urlOK(r.url),
    );
    const teaser = developerGuide(issue)
      ? `<a class="career-teaser" href="#topic/programmer-career/career/${day}"><b>${icon('trending', 16)}就业趋势</b>
          <span>${esc(reading(issue).career?.outlook || issue.employmentReading || '本期招聘数据已更新。')}</span>
          <em>查看数据与分岗建议${icon('arrow', 14)}</em></a>`
      : '';
    const weekdays = '日一二三四五六'[new Date(day).getUTCDay()];
    const file = 'news/' + day.slice(0, 7) + '/ai-news-' + day + '.md';
    const fullList = editions.map((e, index) => [
      index === 0 ? '' : e.date,
      e.date + (index === 0 ? ' · 最新' : ''),
    ]);
    const history = editions.filter((e) => e.date !== day).slice(0, 7);
    return `<div class="sectiontitle report-title">
        <h1>今日精选</h1>
        <div class="report-actions">
          ${picker('edition', '选择精选日期', fullList, issue === editions[0] ? '' : day)}
          ${typeof share === 'object' ? share.actions(day) : ''}
          <a href="${file}" download class="download-issue" aria-label="下载 Markdown 精选" title="下载 Markdown 精选">${icon('download', 17)}<span>下载精选</span></a>
        </div>
      </div>
      <div class="layout daily-layout">
        <article class="edition-paper">
          <div class="edition-head">
            <div class="print-date"><time datetime="${day}">${fullDate(day)}</time>星期${weekdays}</div>
            <div class="edition-count">从 ${issue.sourceCount} 个来源的 ${number(issue.total)} 条资讯中精选 ${stories.length} 条</div>
            <p>${esc(issue.overview)}</p>
          </div>
          ${teaser}
          <div class="edition-stories" id="stories">
            ${stories
              .map(
                (i, index) => `${i.section && i.section !== stories[index - 1]?.section ? `<h3 class="edition-part">${esc(i.section)}</h3>` : ''}
            <section class="brief-item${i.section === '头条' ? ' brief-lead' : ''}">
              <b class="brief-index">${rankText(index + 1)}</b>
              <div class="brief-text">
                <div class="brief-meta">${source(i)}<span>${esc(i.type || i.category)}</span>${when(i.publishedAt) ? `<time datetime="${esc(i.publishedAt)}">${when(i.publishedAt)}</time>` : ''}${i.outlets > 1 ? `<span class="outlets">${i.outlets} 家报道</span>` : ''}${find(i.id) ? bookmark(i) : ''}</div>
                <h2>${i.page ? `<a href="read/${i.id}.html">${esc(i.title)}</a>` : `<a href="${esc(i.url)}" ${external}>${esc(i.title)} ${icon('external', 16)}</a>`}</h2>
                ${i.summary ? `<p>${esc(i.summary)}</p>` : ''}
                ${i.why ? `<p class="angle"><b>${i.section ? '为什么值得看' : '为何关注'}</b> ${esc(i.why)}</p>` : ''}
                ${i.impact ? `<p class="angle"><b>开发者影响</b> ${esc(i.impact)}</p>` : ''}
                ${i.page ? `<p class="story-links"><a href="read/${i.id}.html">${i.article ? '阅读解读' : '查看摘要'}</a><a href="${esc(i.url)}" ${external}>原文 ${icon('external', 13)}</a></p>` : ''}
              </div>
            </section>`,
              )
              .join('')}
            ${
              releases.length
                ? `<h3 class="edition-part">版本速览</h3>
            <p class="edition-releases">${releases
              .map((r) => `<a href="${esc(r.url)}" ${external}>${esc(r.title)}</a>`)
              .join('<span>·</span>')}</p>`
                : ''
            }
          </div>
        </article>
        <aside class="archive-side">
          ${
            history.length
              ? `<section class="panel issue-archive"><div class="listhead"><h2>${icon('stack', 19)}往期精选</h2><span>共 ${editions.length} 期</span></div>
            ${history.map((h) => `<a href="#daily/${h.date}"><time datetime="${h.date}">${shortDate(h.date)}</time><span>${esc(h.headline)}</span></a>`).join('')}
          </section>`
              : ''
          }
          <section class="panel issue-info">
            <h2>${icon('clock', 18)}出刊时间</h2>
            <p>${issue.cutoff ? (stories[0].section ? '北京时间每天 08:00 截稿。AI 编辑逐条读过过去 24 小时的资讯，只留下对转向 AI 的程序员有用的内容，没有值得看的就少选。' : '北京时间每天 08:00 截稿，精选过去 24 小时的要闻。') : '历史日报按北京时间自然日汇总。'}${stories.some((i) => i.page) ? '点击标题在本站阅读，原文链接在每条下方。' : '点击标题可阅读原文。'}</p>
            <p>本期生成于 ${stamp(issue.generatedAt)}</p>
            <a class="full" href="#trending">浏览开源热榜 ${icon('arrow', 15)}</a>
          </section>
        </aside>
      </div>`;
  }

  function change(n) {
    return n == null ? '—' : (n > 0 ? '+' : '') + number(n);
  }
  // The recommendation has no GitHub rank or metrics unless it was in this observation.
  function elpisPick() {
    return `<div class="project-row repo-pinned repo-pick">
      <div class="repo-index">${pin}</div>
      <div class="repo-content">
        <h2><a href="https://github.com/${elpis}" ${external}><span>fsiaonma / </span>elpis ${icon('external', 15)}</a></h2>
        <p>用 NestJS、Vue 3 和 LangGraph 构建中后台与 AI Agent。AI Radar 的采集和日报由 Elpis 驱动。</p>
      </div>
      <a class="source-chart" href="https://fsiaonma.github.io/elpis/" ${external}>项目文档 ${icon('external', 15)}</a>
    </div>`;
  }
  function project(i, max, hasPrior, pinned = false) {
    const move = i.previousRank == null ? null : i.previousRank - i.rank;
    const alt =
      move == null ? (hasPrior ? '新上榜' : '') : move ? (move > 0 ? '↑' : '↓') + Math.abs(move) : '';
    const [owner, repo] = i.name.split('/');
    return `<article class="project-row${pinned ? ' repo-pinned' : ''}">
      <div class="repo-index">${pinned ? pin : ''}<b>${rankText(i.rank)}</b>${alt ? `<small class="${move < 0 ? 'down' : ''}">${alt}</small>` : ''}</div>
      <div class="repo-content">
        <h2><a href="${esc(i.url)}" ${external}><span>${esc(owner)} / </span>${esc(repo)} ${icon('external', 15)}</a></h2>
        ${i.reading ? `<p>${esc(i.reading)}</p>` : i.description ? `<p>${esc(i.description)}</p>` : ''}
        <div class="repo-tech">${i.language ? `<span>${esc(i.language)}</span>` : ''}${i.ai ? '<b>AI</b>' : ''}</div>
      </div>
      <div class="star-total"><small>累计</small>${icon('star', 15)}${number(i.stars)}</div>
      <div class="star-today"><small>今日</small>+${number(i.todayStars)}
        <div class="gain"><div style="width:${(100 * i.todayStars) / max}%"></div></div>
      </div>
      <div class="star-delta ${i.delta > 0 ? 'positive' : ''}"><small>较上次</small>${change(i.delta)}</div>
    </article>`;
  }
  function trending() {
    const liveChart = data.trending;
    const snapshots = liveChart?.items.length ? [liveChart, ...data.trendHistory] : [];
    const chart = selected ? snapshots.find((s) => s.lastSuccess === selected) : snapshots[0];
    if (!chart)
      return snapshots.length
        ? blank('这次采集记录已过期', '这里可以回看最近 24 小时的榜单。', '#trending', '返回最新热榜')
        : `<section class="project-panel">${elpisPick()}</section>` + blank(
            'GitHub 开源热榜',
            liveChart?.error
              ? '本轮暂时无法获取榜单。下轮采集会重试。'
              : '首次采集完成后将在这里显示 GitHub 热门项目。',
            'https://github.com/trending?since=daily',
            '访问 GitHub Trending',
          );
    const { items, lastSuccess, previousAt } = chart;
    const languages = [...new Set(items.map((i) => i.language).filter(Boolean))].sort();
    if (!languages.includes(language)) language = '';
    if (!previousAt && sortBy === 'delta') sortBy = 'rank';
    const subset = items.filter(
      (i) => (projectType === 'all' || i.ai) && (!language || i.language === language),
    );
    if (sortBy !== 'rank')
      subset.sort((a, b) => (b[sortBy] ?? -Infinity) - (a[sortBy] ?? -Infinity) || a.rank - b.rank);
    const showPin = !selected && projectType === 'all' && !language && sortBy === 'rank';
    const max = Math.max(1, ...items.map((i) => i.todayStars));
    const featured = showPin ? subset.find(isElpis) : undefined;
    const ordered = featured ? [featured, ...subset.filter((item) => item !== featured)] : subset;
    const rows = ordered.map((item) => project(item, max, !!previousAt, item === featured)).join('');
    const times = snapshots.map((s, i) => [
      i ? s.lastSuccess : '',
      stamp(s.lastSuccess) + (i ? '' : ' · 最新'),
    ]);
    const sortOptions = [
      ['rank', 'GitHub 排名'],
      ['todayStars', '今日新增最多'],
      ['stars', '累计星标最多'],
    ];
    if (previousAt) sortOptions.push(['delta', '较上次增星最多']);
    const prior = previousAt ? `与 ${stamp(previousAt)} 的星标总数对比` : '首次记录，下一次采集后可查看变化';
    return `<div class="sectiontitle report-title">
        <h1>${github}GitHub 开源热榜</h1>
        <div class="report-actions">
          ${picker('observation', '选择采集时间', times, selected)}
          <a class="source-chart" href="https://github.com/trending?since=daily" ${external}>原榜 ${icon('external', 15)}</a>
        </div>
      </div>
      <p class="intro project-intro">每小时记录 GitHub Trending 日榜，保留近 24 小时的榜单。${prior}。</p>
      ${liveChart.error && !selected ? `<p class="chart-warning">${stamp(liveChart.checkedAt)} 采集失败，暂时显示上次成功记录。</p>` : ''}
      <section class="project-panel">
        <div class="repo-options">
          <div class="repo-toggles">
            <button data-projects="all" aria-pressed="${projectType === 'all'}">全部项目 <span>${items.length}</span></button>
            <button data-projects="ai" aria-pressed="${projectType === 'ai'}" title="按项目名和简介中的 AI 关键词筛选">AI 相关 <span>${items.filter((i) => i.ai).length}</span></button>
          </div>
          ${picker('projectLang', '编程语言', [['', '全部语言'], ...languages.map((l) => [l, l])], language)}
          ${picker('projectSort', '项目排序', sortOptions, sortBy)}
        </div>
        <div class="project-row repo-labels" aria-hidden="true"><span>排名</span><span>开源项目</span><span>累计星标</span><span>今日新增</span><span>较上次</span></div>
        ${showPin && !featured ? elpisPick() : ''}
        ${rows || '<div class="empty"><p>本期没有符合筛选条件的项目。</p><button class="pill" data-projects="reset">清除筛选</button></div>'}
      </section>
      <p class="repo-note">排名和今日新增星标取自 GitHub 日榜。AI 相关项目由关键词识别。没有可比记录时显示「—」。</p>`;
  }
  return {
    preview,
    daily,
    employment,
    trending,
    valid,
    navigate(route, param) {
      selected = param;
      if (route !== 'trending') {
        projectType = 'all';
        language = '';
        sortBy = 'rank';
      }
    },
    filter(value) {
      projectType = value === 'ai' ? 'ai' : 'all';
      if (value === 'reset') language = '';
    },
    select(id, value) {
      if (id === 'projectSort') sortBy = value;
      else language = value;
    },
  };
})();
