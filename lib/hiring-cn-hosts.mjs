// Hosts allowed in domestic hiring sample links (boards + job postings).
export const cnCareerHost =
  '(?:careers\\.tencent\\.com|talent\\.alibaba\\.com|hr\\.163\\.com|jobs\\.bytedance\\.com|jobs\\.mihoyo\\.com|careers\\.pinduoduo\\.com|hr\\.huya\\.com|hr\\.vip\\.com|careers\\.joyy\\.com)';
export const cnBoardUrlPattern = new RegExp(`^https://${cnCareerHost}(?:/|$)`);
export const cnJobUrlPattern = new RegExp(`^https://${cnCareerHost}/`);