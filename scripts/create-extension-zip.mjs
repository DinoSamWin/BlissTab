import './prepare-extension-package.mjs';

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const projectRoot = process.cwd();
const distDir = path.join(projectRoot, 'dist_extension');
const outputPath = path.join(projectRoot, 'startlytab-extension.zip');
const bestzipPath = path.join(
  projectRoot,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'bestzip.cmd' : 'bestzip'
);

fs.rmSync(outputPath, { force: true });

const result = spawnSync(bestzipPath, [outputPath, '*'], {
  cwd: distDir,
  encoding: 'utf8',
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.status !== 0) {
  throw new Error(`bestzip failed with exit code ${result.status ?? 'unknown'}.`);
}

if (!fs.existsSync(outputPath)) {
  throw new Error('The extension ZIP was not created.');
}

console.log(`Review ZIP: ${outputPath}`);
