// Opt in only for the daily edition. A machine-wide model key does not enable billing.
module.exports = {
  name: 'AI Radar',
  ai: {
    runtime: { maxIterations: 2 },
    llm: {
      default: 'daily',
      models: {
        daily: {
          provider: 'openai-compatible',
          baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
          model: 'qwen-plus',
          apiKey: process.env.RADAR_DAILY_API_KEY?.trim(),
        },
      },
    },
  },
};
