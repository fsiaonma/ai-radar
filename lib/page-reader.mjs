// Gets the body of one picked story. A whole page is mostly menus and related links, so
// the page's own <article> is preferred, and a site that renders in the browser is read
// through the JSON it loads. Addresses are checked by fetchPage as for any other page.
import { fetchPage, htmlToText } from './cognition/tools.mjs';

const jiqizhixin = /^https:\/\/www\.jiqizhixin\.com\/articles\/([\w-]+)$/;

export function articleElement(html) {
  const start = html.search(/<article[\s>]/i);
  if (start < 0) return html;
  // With one article the last closing tag is its own, however deeply it nests. With
  // several, the others are related stories and the longest one is the story.
  const single = html.match(/<article[\s>]/gi).length === 1;
  const end = html.toLowerCase().lastIndexOf('</article>');
  const found = single
    ? html.slice(start, end > start ? end : undefined)
    : (html.match(/<article[\s>][\s\S]*?<\/article>/gi) || []).sort((a, b) => b.length - a.length)[0];
  // Some sites wrap only a card or a header in <article>.
  return found && htmlToText(found).length >= 600 ? found : html;
}

export function readStory(url, options) {
  const slug = jiqizhixin.exec(url)?.[1];
  if (!slug) return fetchPage(url, { ...options, pick: articleElement });
  return fetchPage(`https://www.jiqizhixin.com/api/article_library/articles/${slug}.json`, {
    ...options,
    pick: (raw) => String(JSON.parse(raw).content || ''),
  });
}
