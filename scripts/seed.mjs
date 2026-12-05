import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const outputDirectory = mkdtempSync(join(process.cwd(), '.seed-build-'));
const compiler = join(process.cwd(), 'node_modules', '.bin', 'tsc');

try {
  const compile = spawnSync(compiler, [
    'prisma/seed.ts', '--target', 'ES2020', '--module', 'commonjs', '--moduleResolution', 'node',
    '--esModuleInterop', '--skipLibCheck', '--noEmit', 'false', '--outDir', outputDirectory,
  ], { stdio: 'inherit', env: process.env });
  if (compile.status !== 0) process.exitCode = compile.status || 1;
  else {
    const run = spawnSync(process.execPath, [join(outputDirectory, 'seed.js')], { stdio: 'inherit', env: process.env });
    process.exitCode = run.status || 0;
  }
} finally {
  rmSync(outputDirectory, { recursive: true, force: true });
}
