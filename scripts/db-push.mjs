// npm run db:push: push new migrations to the live Supabase project.
//
// The CLI's own connection (`supabase db push --remote`) times out from the
// user's PC on the session pooler (port 5432), while the transaction pooler
// (port 6543) works. So when SUPABASE_DB_PASSWORD is set, this pushes through
// port 6543 with the password from the environment; the password is never
// written to the repo. Without it, it falls back to the linked project.
//
// Overrides: SUPABASE_DB_URL (a full connection string), SUPABASE_PROJECT_REF
// (else read from supabase/.temp/project-ref, written by `supabase link`),
// SUPABASE_POOLER_HOST (default aws-0-us-east-1.pooler.supabase.com).
// Extra arguments pass through, e.g. `npm run db:push -- --dry-run`.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('supabase/package.json')), 'dist', 'supabase.js');
const extra = process.argv.slice(2);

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

const url = dbUrl();
if (url) console.log(`Pushing through the transaction pooler (port 6543) with the password from the environment.`);
else console.log('SUPABASE_DB_PASSWORD is not set: pushing to the linked project (may ask for the password).');

const args = [cli, 'db', 'push', url ? `--remote=${url}` : '--remote', ...extra];
const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
process.exit(result.status ?? 1);
