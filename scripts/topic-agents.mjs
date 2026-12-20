// Elpis registers one agent per file under dist/agents. This step writes one small
// file per topic config, so a new topic needs a JSON file and nothing else.
import { mkdir, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export async function generateTopicAgents({
  topics = join(root, 'config', 'topics'),
  out = join(root, 'dist', 'agents', 'topics'),
  factory = join(root, 'dist', 'cognition', 'topic-agent'),
} = {}) {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  // Node resolves requires from the real location of a file, so links are computed from it.
  const base = await realpath(out);
  const link = (target) =>
    JSON.stringify(
      relative(base, target)
        .split('\\')
        .join('/')
        .replace(/^(?!\.)/, './'),
    );
  const files = (await readdir(topics)).filter((name) => name.endsWith('.json')).sort();
  for (const file of files) {
    await writeFile(
      join(out, file.replace(/\.json$/, '.agent.js')),
      `'use strict';\nconst { topicAgent } = require(${link(factory)});\nmodule.exports = topicAgent(require(${link(join(topics, file))}));\n`,
    );
  }
  return files.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log('已为 ' + (await generateTopicAgents()) + ' 个议题生成 Topic Agent');
