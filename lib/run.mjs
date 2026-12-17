import elpis from '@fsiaonma/elpis';

// CLI, local timer and Pages all execute the same business module.
export function runRadar(input = {}, task = 'collect-news') {
  return elpis.jobStart(task, { input, timeoutMs: 10 * 60_000 });
}
