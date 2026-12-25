// One scope for the entire Pages build, including all Elpis planning and review steps.
const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage();
const limits = { daily: 30000, edit: 60000, article: 150000, research: 80000, brief: 20000, trending: 10000 };
const outputs = { daily: 5000, edit: 4500, article: 4500, research: 3200, brief: 1800, trending: 900 };
const total = 350000;
const used = (row) => (row ? row.input + row.output + row.reserved : 0);
const spent = (ledger) => Object.values(ledger.modules).reduce((sum, row) => sum + used(row), 0);

function scope(module, task) {
  const store = context.getStore();
  return store ? context.run({ ...store, module }, task) : task();
}

// Tokens, not bytes: a Chinese character is three bytes but about one token. The estimate
// stays on the high side so a reservation is never smaller than what the provider bills.
function estimate(body) {
  const text = JSON.stringify(body);
  const han = text.match(/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/g)?.length || 0;
  return Math.ceil(han * 1.2 + (text.length - han) / 3) + body.messages.length * 12 + body.max_tokens;
}

// What a module can still spend today. Unlimited outside a metered build.
function remaining(module) {
  const store = context.getStore();
  if (!store) return Infinity;
  const { ledger } = store;
  return Math.max(0, Math.min(limits[module] - used(ledger.modules[module]), total - spent(ledger)));
}

class MeteredModel {
  constructor(config) {
    this.config = config;
  }

  async chat(messages, { tools, signal } = {}) {
    const { module, ledger, denied } = context.getStore();
    const row = ledger.modules[module] ??= { input: 0, output: 0, reserved: 0 };
    const { model, baseURL, apiKey } = this.config;
    const body = { model, messages, tools, max_tokens: outputs[module] };
    // These models think by default, and thinking would use up the reply's token limit.
    if (/^qwen4/.test(model)) body.enable_thinking = false;
    // Reserve before sending. Keep the reservation on ambiguous failures.
    const cost = estimate(body);
    if (cost + used(row) > limits[module] || spent(ledger) + cost > total) {
      // Elpis may wrap this error, so the refusal is also remembered on the build.
      denied.add(module);
      throw Object.assign(new Error('模型预算不足'), { code: 'BUDGET' });
    }
    row.reserved += cost;
    const timeout = AbortSignal.timeout(module === 'article' ? 150000 : 90000);
    const response = await fetch(baseURL.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      // A request the provider rejected outright was not billed.
      if (response.status >= 400 && response.status < 500) row.reserved -= cost;
      throw Object.assign(new Error('模型请求失败'), { status: response.status });
    }
    const result = await response.json();
    const { prompt_tokens: input, completion_tokens: output } = result.usage || {};
    let usage;
    if ([input, output].every((n) => Number.isSafeInteger(n) && n >= 0) && input + output > 0) {
      row.reserved -= cost;
      row.input += input;
      row.output += output;
      usage = { inputTokens: input, outputTokens: output, totalTokens: input + output };
    }
    const message = result.choices[0].message;
    return { role: 'assistant', content: message.content || '', tool_calls: message.tool_calls, usage };
  }
}

module.exports = {
  limits, total, scope, remaining, estimate, MeteredModel,
  active: () => Boolean(context.getStore()),
  // True once a request of this module was refused for lack of budget in this build.
  denied: (module) => Boolean(context.getStore()?.denied.has(module)),
  budgetError: (error, module) =>
    error?.code === 'BUDGET' || Boolean(context.getStore()?.denied.has(module)),
  run: (ledger, task) => {
    // Modules retired from the site no longer count against today's total.
    for (const name of Object.keys(ledger.modules)) if (!(name in limits)) delete ledger.modules[name];
    return context.run({ ledger, module: 'daily', denied: new Set() }, task);
  },
};
