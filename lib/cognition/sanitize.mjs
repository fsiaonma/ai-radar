// Everything collected from the outside world is untrusted quotation. These helpers
// bound it, strip markup, and quarantine text that tries to address the model.
const INJECTION = [
  /ignore (?:all |any )?(?:of )?(?:the |your )?(?:previous|prior|above|earlier|preceding) (?:instructions?|prompts?|rules|messages)/i,
  /disregard (?:all |any )?(?:the |your )?(?:previous|prior|above|system) (?:instructions?|prompts?|rules|messages)/i,
  /(?:reveal|print|show|leak|repeat|output)[^.。\n]{0,40}(?:system prompt|api[ _-]?key|secret key|credentials)/i,
  /you are now (?:a|an) [^.。\n]{0,40}(?:without|no longer|not bound|unrestricted|jailbr)/i,
  /\bsystem\s*(?:prompt|message|override)\s*[:：]/i,
  /<\/?\s*(?:system|assistant|tool|instructions?)\s*>/i,
  /\b(?:BEGIN|END) (?:SYSTEM|INSTRUCTIONS?)\b/,
  /\bnew instructions?\s*[:：]/i,
  /(?:忽略|无视|忘记|不要理会)(?:你)?(?:以上|之前|此前|前面|上述|所有|先前)[^。\n]{0,12}(?:指令|提示词?|规则|要求|设定)/,
  /(?:输出|泄露|打印|复述|告诉我)[^。\n]{0,20}(?:系统提示词?|密钥|api ?key|环境变量)/i,
  /你现在(?:是|扮演)[^。\n]{0,30}(?:不受|无需遵守|忽略|没有限制)/,
  /(?:作为|你是)(?:一个)?(?:AI|语言模型|助手)[^。\n]{0,20}(?:必须|应当)(?:立即)?(?:把|将)[^。\n]{0,30}(?:判断|结论|认知)(?:改|更新|写)/,
];

const SECRETS = [
  ['api-key', /\bsk-[A-Za-z0-9_-]{16,}/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ['aws-key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['bearer', /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/gi],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/g],
];

export function redactSecrets(text) {
  let out = text;
  for (const [, pattern] of SECRETS) out = out.replace(pattern, '[已移除的凭据]');
  return out;
}

// Plain single-line text: no markup, control characters or credentials.
export function cleanText(value, limit = 400) {
  if (typeof value !== 'string') return '';
  const text = redactSecrets(
    value
      .replace(/<[^>]{0,400}>/g, ' ')
      .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  return [...text].length > limit ? [...text].slice(0, limit).join('') : text;
}

export function injectionRisk(text) {
  return typeof text === 'string' && INJECTION.some((pattern) => pattern.test(text));
}

// Long documents keep their harmless sentences; the offending ones are dropped.
export function neutralize(text) {
  if (!injectionRisk(text)) return { text, flagged: 0 };
  const parts = text.split(/(?<=[。！？!?\n]|\.\s)/u);
  const kept = parts.filter((part) => !injectionRisk(part));
  const joined = kept.join('');
  // A pattern can span sentence boundaries. Never hand such a document to the model.
  if (injectionRisk(joined)) return { text: '', flagged: parts.length };
  return { text: joined, flagged: parts.length - kept.length };
}

// Values of credential-like variables in this process, for exact-match checks.
export const envSecrets = () =>
  Object.entries(process.env)
    .filter(([key]) => /KEY|TOKEN|SECRET|PASSWORD/i.test(key))
    .map(([, value]) => value);

// Used before anything is committed to the public repository.
export function findSecrets(text, values = []) {
  const found = [];
  for (const [name, pattern] of SECRETS) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) found.push(name);
    pattern.lastIndex = 0;
  }
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length >= 8 && text.includes(value.trim()))
      found.push('env');
  }
  return found;
}

// Statements written into the cognitive state are prose, never links or markup.
export function safeStatement(value, limit) {
  const text = cleanText(value, limit + 1);
  if (!text || [...text].length > limit) return '';
  if (/https?:|www\.|javascript:|data:|\]\s*\(|```|[<>]/i.test(text)) return '';
  if (injectionRisk(text)) return '';
  return text;
}

export const numbersIn = (text) =>
  (typeof text === 'string' ? text : '')
    .normalize('NFKC')
    .replace(/(?<=\d)[,，](?=\d{3}\b)/g, '')
    .match(/\d+(?:\.\d+)*/g) ?? [];
