// npm run db:push / npm run db:types against the live Supabase project.
//
//   node scripts/db-remote.mjs push [extra args]   apply new migrations
//   node scripts/db-remote.mjs types               regenerate src/lib/types/database.ts
//
// The CLI's own connection to the session pooler (port 5432) times out from
// the user's PC, while the transaction pooler (port 6543) works. So when
// SUPABASE_DB_PASSWORD is set, both connect through port 6543 with the
// password from the environment; the password is never written to the repo.
// Without it (or, for types, if that fails), they fall back to the linked
// project (`--remote`), which for types can use the Management API.
//
// Overrides: SUPABASE_DB_URL (a full connection string), SUPABASE_PROJECT_REF
// (else read from supabase/.temp/project-ref, written by `supabase link`),
// SUPABASE_POOLER_HOST (default aws-0-us-east-1.pooler.supabase.com).

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('supabase/package.json')), 'dist', 'supabase.js');
const [command, ...extra] = process.argv.slice(2);
const TYPES_FILE = join('src', 'lib', 'types', 'database.ts');

function projectRef() {
  if (process.env.SUPABASE_PROJECT_REF) return process.env.SUPABASE_PROJECT_REF.trim();
  const file = join(process.cwd(), 'supabase', '.temp', 'project-ref');
  return existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
}

function dbUrl() {
  if (process.env.SUPABASE_DB_URL) return process.env.SUPABASE_DB_URL.trim();
  const password = process.env.SUPABASE_DB_PASSWORD;
  if (!password) return null;
  const ref = projectRef();
  if (!ref) {
    console.error('No project ref: run `npx supabase link --project-ref <ref>` once, or set SUPABASE_PROJECT_REF.');
    process.exit(1);
  }
  const host = process.env.SUPABASE_POOLER_HOST?.trim() || 'aws-0-us-east-1.pooler.supabase.com';
  return `postgresql://postgres.${ref}:${encodeURIComponent(password)}@${host}:6543/postgres`;
}

const run = (args, options = {}) => spawnSync(process.execPath, [cli, ...args], options);
const remote = (url) => (url ? `--remote=${url}` : '--remote');
const url = dbUrl();

if (command === 'push') {
  console.log(
    url
      ? 'Pushing through the transaction pooler (port 6543) with the password from the environment.'
      : 'SUPABASE_DB_PASSWORD is not set: pushing to the linked project (may ask for the password).',
  );
  const result = run(['db', 'push', remote(url), ...extra], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
} else if (command === 'types') {
  // Written only on success, so a failed run never empties the types file.
  const generate = (target) =>
    run(['gen', 'types', 'typescript', target, '--agent', 'no'], {
      stdio: ['inherit', 'pipe', 'inherit'],
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
  let result = url ? generate(remote(url)) : null;
  if (url && (result.status !== 0 || !result.stdout.trim())) {
    console.error('Port 6543 failed; trying the linked project instead.');
    result = null;
  }
  result ??= generate('--remote');
  if (result.status !== 0 || !result.stdout.trim()) {
    console.error(`Type generation failed; ${TYPES_FILE} was left unchanged.`);
    process.exit(result.status || 1);
  }
  writeFileSync(TYPES_FILE, result.stdout);
  console.log(`Wrote ${TYPES_FILE}.`);
} else {
  console.error('Usage: node scripts/db-remote.mjs push|types [extra args]');
  process.exit(1);
}
