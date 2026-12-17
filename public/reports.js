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
          ? `<a href="#daily" class="preview-issue"><div class="listhead"><h2>${icon('newspaper', 20)}行业日报</h2>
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
  function developerGuide({ analysis, stories }) {
    if (!analysis?.summary || !validTime(analysis.generatedAt) || !Array.isArray(analysis.actions)) return '';
    // Resolve citations exclusively against this edition, never against model-provided URLs.
    const sources = new Map(stories.map((story, i) => [story.id, { story, number: rankText(i + 1) }]));
    const cited = (refs) => Array.isArray(refs) && refs.length && refs.every((id) => sources.has(id));
    const { actions, refs, summary, watch } = analysis;
    if (
      sources.size !== stories.length ||
      !stories.every((story) => urlOK(story.url)) ||
      !cited(refs) ||
      !actions.length ||
      actions.length > 3 ||
      !actions.every((item) => item?.audience && item.action && item.verify && cited(item.refs))
    )
      return '';
    const links = (ids) =>
      ids
        .map((id) => {
          const { story, number } = sources.get(id);
          const title = esc(story.title);
          return `<a class="guide-ref" href="${esc(story.url)}" ${external} title="${title}" aria-label="原文 ${number} ${title}">原文 ${number}${icon('external', 13)}</a>`;
        })
        .join(' ');
    return `<section class="dev-guide" aria-labelledby="guide-title">
      <div class="guide-heading"><h2 id="guide-title">${icon('sparkle', 20)}程序员指南</h2>
        <span>AI 解读 · ${stamp(analysis.generatedAt)}</span>
      </div>
      <p class="guide-note">解读基于资讯摘录，具体版本和适用范围请核对原文。</p>
      <p class="guide-summary">${esc(summary)} ${links(refs)}</p>
      ${actions
        .map(
          (item) => `<div class="guide-action">
        <h3>${esc(item.audience)}</h3>
        <div>
          <p>${esc(item.action)} ${links(item.refs)}</p>
          <p class="guide-verify"><strong>验收标准</strong> ${esc(item.verify)}</p>
        </div>
      </div>`,
        )
        .join('')}
      ${watch ? `<p class="guide-watch"><strong>暂时观望</strong> ${esc(watch)}</p>` : ''}
    </section>`;
  }
  function daily() {
    const editions = data.daily || [];
    const issue = selected ? editions.find((e) => e.date === selected) : editions[0];
    if (!issue)
      return editions.length
        ? blank('这期日报未收录', '这里可以回看最近 30 期日报。', '#daily', '阅读最新一期')
        : blank('AI 行业日报', '暂时没有完整的日报，先浏览最新资讯。', '#home', '查看资讯');
    const { date: day, stories } = issue;
    const weekdays = '日一二三四五六'[new Date(day).getUTCDay()];
    const file = 'news/' + day.slice(0, 7) + '/ai-news-' + day + '.md';
    const fullList = editions.map((e, index) => [
      index === 0 ? '' : e.date,
      e.date + (index === 0 ? ' · 最新' : ''),
    ]);
    const history = editions.filter((e) => e.date !== day).slice(0, 7);
    return `<div class="sectiontitle report-title">
        <h1>AI 行业日报</h1>
        <div class="report-actions">
          ${picker('edition', '选择日报日期', fullList, issue === editions[0] ? '' : day)}
          <a href="${file}" download class="download-issue" aria-label="下载 Markdown 日报" title="下载 Markdown 日报">${icon('download', 17)}<span>下载日报</span></a>
        </div>
      </div>
      <div class="layout daily-layout">
        <article class="edition-paper">
          <div class="edition-head">
            <div class="print-date"><time datetime="${day}">${fullDate(day)}</time>星期${weekdays}</div>
            <div class="edition-count">从 ${issue.sourceCount} 个来源的 ${number(issue.total)} 条资讯中精选 ${stories.length} 条</div>
            <p>${esc(issue.overview)}</p>
          </div>
          ${developerGuide(issue)}
          <div class="edition-stories">
            ${stories
              .map(
                (i, index) => `<section class="brief-item">
              <b class="brief-index">${rankText(index + 1)}</b>
              <div class="brief-text">
                <div class="brief-meta">${source(i)}<span>${esc(i.category)}</span>${find(i.id) ? bookmark(i) : ''}</div>
                <h2><a href="${esc(i.url)}" ${external}>${esc(i.title)} ${icon('external', 16)}</a></h2>
                ${i.summary ? `<p>${esc(i.summary)}</p>` : ''}
              </div>
            </section>`,
              )
              .join('')}
          </div>
        </article>
        <aside class="archive-side">
          ${
            history.length
              ? `<section class="panel issue-archive"><div class="listhead"><h2>${icon('stack', 19)}更多日报</h2><span>共 ${editions.length} 期</span></div>
            ${history.map((h) => `<a href="#daily/${h.date}"><time datetime="${h.date}">${shortDate(h.date)}</time><span>${esc(h.headline)}</span></a>`).join('')}
          </section>`
              : ''
          }
          <section class="panel issue-info">
            <h2>${icon('clock', 18)}出刊时间</h2>
            <p>北京时间每天 08:00 后汇总前一天的资讯，按主题和来源自动筛选。点击标题可阅读原文。</p>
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
        ${i.description ? `<p>${esc(i.description)}</p>` : ''}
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
