// One scope for the entire Pages build, including all Elpis planning and review steps.
const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage();
const limits = { daily: 20000, news: 30000, research: 100000, brief: 10000, trending: 10000, radar: 10000 };
const outputs = { daily: 3000, news: 1200, research: 3200, brief: 1800, trending: 900, radar: 1000 };
const used = (row) => row.input + row.output + row.reserved;

function scope(module, task) {
  const ledger = context.getStore()?.ledger;
  return ledger ? context.run({ module, ledger }, task) : task();
}

class MeteredModel {
  constructor(config) {
    this.config = config;
  }

  async chat(messages, { tools, signal } = {}) {
    const { module, ledger } = context.getStore();
    const row = ledger.modules[module] ??= { input: 0, output: 0, reserved: 0 };
    const { model, baseURL, apiKey } = this.config;
    const body = { model, messages, tools, max_tokens: outputs[module] };
    // Reserve conservatively before sending. Keep the reservation on ambiguous failures.
    const cost = Buffer.byteLength(JSON.stringify(body)) + messages.length * 12 + body.max_tokens;
    const total = Object.values(ledger.modules).reduce((sum, r) => sum + used(r), 0);
    if (cost + used(row) > limits[module] || total + cost > 200000)
      throw new Error('模型预算不足');
    row.reserved += cost;
    const timeout = AbortSignal.timeout(90000);
    const response = await fetch(baseURL.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw Object.assign(new Error('模型请求失败'), { status: response.status });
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
  limits, scope, MeteredModel,
  active: () => Boolean(context.getStore()),
  run: (ledger, task) => context.run({ ledger, module: 'daily' }, task),
};
