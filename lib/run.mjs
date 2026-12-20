import elpis from '@fsiaonma/elpis';

// CLI, local timer and Pages all execute the same business module.
export function runRadar(input = {}, task = 'collect-news') {
  return elpis.jobStart(task, { input, timeoutMs: 10 * 60_000 });
}

// Topic research is a separate Elpis Job. Its agents plan over several steps, so the
// step limit is raised for this job only and the token budget is enforced in the cycle.
export async function runResearch(input = {}, task = 'topic-research') {
  const { loadSettings } = await import('./cognition/index.mjs');
  const settings = { ...(await loadSettings(input.settingsPath)), ...input.settings };
  const previous = process.env.RADAR_AGENT_MAX_STEPS;
  process.env.RADAR_AGENT_MAX_STEPS = String(settings.maxSteps);
  try {
    return await elpis.jobStart(task, { input, timeoutMs: 25 * 60_000 });
  } finally {
    if (previous === undefined) delete process.env.RADAR_AGENT_MAX_STEPS;
    else process.env.RADAR_AGENT_MAX_STEPS = previous;
  }
}
