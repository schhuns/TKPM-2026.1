import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const testDirectory = mkdtempSync(join(process.cwd(), 'prisma', '.smart-grocery-tests-'));
const relativeDatabasePath = join(testDirectory.replace(`${process.cwd()}/prisma/`, ''), 'test.db');
writeFileSync(join(testDirectory, 'test.db'), '');
const env = { ...process.env, DATABASE_URL: `file:./${relativeDatabasePath}` };

try {
  const setup = spawnSync('npx', ['prisma', 'db', 'push', '--schema', 'prisma/schema.prisma', '--skip-generate'], {
    env,
    stdio: 'inherit',
  });
  if (setup.status !== 0) process.exitCode = setup.status || 1;
  else {
    const testFiles = readdirSync('tests').filter((file) => file.endsWith('.test.mjs')).map((file) => join('tests', file));
    const tests = spawnSync(process.execPath, ['--test', ...testFiles], { env, stdio: 'inherit' });
    process.exitCode = tests.status || 0;
  }
} finally {
  rmSync(testDirectory, { recursive: true, force: true });
}
