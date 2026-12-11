// Runs every number-verification suite in order: the database rules first, then the
// HTTP contract tests against the local stack.
//
//   npm run test:phone
//
// Set PSQL_BIN if psql is not on PATH (Windows: PSQL_BIN=C:/pgsql/bin/psql).

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const suites = [
  'phone-verification.test.mjs',
  'phone-verification.http.test.mjs',
  'staff-phone-verification.http.test.mjs',
];

let psqlBin = process.env.PSQL_BIN;
if (!psqlBin) {
  const local = 'C:/pgsql/bin/psql.exe';
  const onPath = spawnSync('psql', ['--version'], { encoding: 'utf8' });
  psqlBin = onPath.status === 0 && fs.existsSync(local) ? local : 'psql';
}

let failures = 0;
for (const suite of suites) {
  console.log(`\n=== ${suite}`);
  const run = spawnSync(process.execPath, [path.join(here, suite)], {
    stdio: 'inherit',
    env: { ...process.env, PSQL_BIN: psqlBin },
  });
  if (run.status !== 0) failures += 1;
}

console.log(failures === 0 ? '\nall number-verification suites passed' : `\n${failures} suite(s) failed`);
process.exit(failures === 0 ? 0 : 1);
