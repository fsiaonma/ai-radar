// Model calls are opt in. A machine-wide model key does not enable billing:
// the daily edition needs RADAR_DAILY_API_KEY and topic research needs RADAR_RESEARCH_API_KEY.
const dashscope = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const meter = require('../lib/meter.cjs');
const metered = meter.active() ? { use: meter.MeteredModel } : {};

module.exports = {
  name: 'AI Radar',
  ai: {
    runtime: {
      // Elpis reads one step limit per job. The daily analyst keeps its two steps, and
      // lib/run.mjs raises the limit for the duration of a topic research job.
      get maxIterations() {
        return Number(process.env.RADAR_AGENT_MAX_STEPS) || 2;
      },
    },
    llm: {
      default: 'daily',
      models: {
        daily: {
          ...metered,
          provider: 'openai-compatible',
          baseURL: dashscope,
          model: 'qwen-plus',
          apiKey: process.env.RADAR_DAILY_API_KEY?.trim(),
        },
        // Writes the article for each pick. Everything else stays on the cheaper model.
        writer: {
          ...metered,
          provider: 'openai-compatible',
          baseURL: dashscope,
          model: process.env.RADAR_ARTICLE_MODEL?.trim() || 'qwen4-max',
          apiKey: process.env.RADAR_DAILY_API_KEY?.trim(),
        },
        research: {
          ...metered,
          provider: 'openai-compatible',
          baseURL: process.env.RADAR_RESEARCH_BASE_URL?.trim() || dashscope,
          model: process.env.RADAR_RESEARCH_MODEL?.trim() || 'qwen-plus',
          apiKey: process.env.RADAR_RESEARCH_API_KEY?.trim(),
        },
      },
    },
  },
};
