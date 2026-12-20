#!/usr/bin/env node
// Runs the SQL files under ../supabase/snippets against a database, in order.
//
// Usage (from database/scripts, after `npm install` and creating .env):
//   node run-snippets.js local                   local Supabase stack   (LOCAL_DB_URL)
//   node run-snippets.js prod                    hosted prod project    (PROD_PROJECT_REF)
//   node run-snippets.js prod --project <ref>    any hosted project by ref
//
// Targets come from database/scripts/.env (see .env.example).
//
// Options:
//   --project <ref>   Hosted project ref to use instead of the one in .env (prod only).
//   --only <list>     Only run files whose number starts with these, e.g. --only 3,4,5
//                     or --only 3.1,7. This is the only way to run 6-truncate-data.
//   --reset           Also run 0-reset-all first (drops the whole public schema).
//   --no-seed         Skip 7-insert-data (demo data and demo accounts).
//   --db-url <url>    Postgres URL to use instead of LOCAL_DB_URL (local only).
//   --dry-run         List what would run, then exit.
//   --yes             Skip the confirmation prompt.
//
// Default run: 1 -> 2 -> 3.* -> 4.* -> 5.* -> 7 -> 8. Note that 1-create-tables drops
// and recreates every table, so a default run wipes existing data.
// 7-insert-data is skipped (not an error) when sample data already exists.
//
// Local runs use the `pg` client; hosted runs go through `supabase db query`
// (needs `supabase login`).

const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');

const { fail, loadEnv, requireEnv, resolveProjectRef } = require('./env');

const DATABASE_DIR = path.join(__dirname, '..'); // holds the supabase/ folder
const SNIPPETS_DIR = path.join(DATABASE_DIR, 'supabase', 'snippets');
// Errors that mean "nothing to do" rather than a failure: the file is skipped and the run continues.
const SKIPPABLE = [
  { re: /Insert blocked: sample data already exists/i, note: 'sample data already exists' },
];
const skipReason = (text) => (SKIPPABLE.find((s) => s.re.test(text || '')) || {}).note;
const GUARD_RE = /^(\s*)--\s*(SET\s+app\.allow_\w+\s*=\s*'yes'\s*;)/gim;

function parseArgs(argv) {
  const opts = { env: null, project: null, only: null, reset: false, seed: true, dbUrl: null, dryRun: false, yes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => (i + 1 < argv.length ? argv[++i] : fail(`${a} needs a value`));
    if (a === 'local' || a === 'prod') opts.env = a;
    else if (a === '--project') opts.project = value();
    else if (a.startsWith('--project=')) opts.project = a.slice(10);
    else if (a === '--only') opts.only = value();
    else if (a.startsWith('--only=')) opts.only = a.slice(7);
    else if (a === '--db-url') opts.dbUrl = value();
    else if (a.startsWith('--db-url=')) opts.dbUrl = a.slice(9);
    else if (a === '--reset') opts.reset = true;
    else if (a === '--no-seed') opts.seed = false;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--yes' || a === '-y') opts.yes = true;
    else fail(`unknown argument "${a}". See the usage notes at the top of run-snippets.js.`);
  }
  if (!opts.env) fail('first argument must be "local" or "prod".');
  if (opts.env === 'local' && opts.project) fail('--project only applies to prod.');
  if (opts.env !== 'local' && opts.dbUrl) fail('--db-url only applies to local.');
  return opts;
}

function walk(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return walk(path.join(dir, e.name), prefix + e.name + '/');
    return e.name.endsWith('.sql') ? [prefix + e.name] : [];
  });
}

// "3" matches 3.0-..., 3.1-...; "3.1" matches 3.1-...; "1" matches only 1-create-tables.
function matches(name, prefix) {
  return name === prefix || name.startsWith(prefix + '.') || name.startsWith(prefix + '-');
}

function selectFiles(opts) {
  const all = walk(SNIPPETS_DIR)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((rel) => {
      const raw = fs.readFileSync(path.join(SNIPPETS_DIR, rel), 'utf8');
      GUARD_RE.lastIndex = 0;
      const guarded = GUARD_RE.test(raw);
      // Enable the file's own guard, the same way you would by hand in the SQL editor.
      const sql = guarded ? raw.replace(GUARD_RE, '$1$2') : raw;
      return { rel, name: path.basename(rel, '.sql'), sql, guarded };
    });

  if (opts.only) {
    const prefixes = opts.only.split(',').map((s) => s.trim()).filter(Boolean);
    const unmatched = prefixes.filter((p) => !all.some((f) => matches(f.name, p)));
    if (unmatched.length) fail(`--only matched no files for: ${unmatched.join(', ')}`);
    return all.filter((f) => prefixes.some((p) => matches(f.name, p)));
  }
  return all.filter((f) => {
    if (matches(f.name, '0')) return opts.reset;
    if (matches(f.name, '6')) return false;
    if (matches(f.name, '7')) return opts.seed;
    return true;
  });
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(a.trim()); }));
}

function lineOf(sql, position) {
  const pos = Number(position);
  return Number.isFinite(pos) && pos > 0 ? sql.slice(0, pos - 1).split('\n').length : null;
}

async function runLocal(files, dbUrl, skipped) {
  let Client;
  try { ({ Client } = require('pg')); }
  catch { fail('the "pg" package is missing. Run `npm install` in database/scripts first.'); }
  const client = new Client({ connectionString: dbUrl });
  client.on('notice', () => {}); // keep NOTICE spam out of the output
  try { await client.connect(); }
  catch (e) { fail(`cannot connect to the local database (${e.message}). Is the local Supabase stack running?`); }
  try {
    for (const f of files) {
      const started = Date.now();
      process.stdout.write(`  ${f.rel} ... `);
      try {
        await client.query(f.sql);
        console.log(`ok (${Date.now() - started} ms)`);
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {}); // leave any transaction the file opened
        const skip = skipReason(e.message);
        if (skip) { console.log(`skipped (${skip})`); skipped.push(f.rel); continue; }
        console.log('FAILED');
        const line = lineOf(f.sql, e.position);
        console.error(`\n${f.rel}${line ? ':' + line : ''}: ${e.message}`);
        if (e.detail) console.error('  detail: ' + e.detail);
        if (e.where) console.error('  where: ' + e.where.split('\n')[0]);
        return false;
      }
    }
    return true;
  } finally {
    await client.end();
  }
}

function runHosted(files, ref, skipped) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mutiaraconnect-snippets-'));
  try {
    for (const f of files) {
      const started = Date.now();
      process.stdout.write(`  ${f.rel} ... `);
      const tmpFile = path.join(tmpDir, f.name + '.sql');
      fs.writeFileSync(tmpFile, f.sql);
      const r = spawnSync(
        'supabase',
        ['db', 'query', '--workdir', DATABASE_DIR, `--remote=${ref}`, '--yes', '--file', tmpFile],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      );
      if (r.error) {
        console.log('FAILED');
        console.error(`\nCould not run the Supabase CLI: ${r.error.message}`);
        return false;
      }
      if (r.status !== 0) {
        const skip = skipReason((r.stderr || '') + (r.stdout || ''));
        if (skip) { console.log(`skipped (${skip})`); skipped.push(f.rel); continue; }
        console.log('FAILED');
        console.error(`\n${f.rel}:\n${(r.stderr || '').trim()}\n${(r.stdout || '').trim()}`);
        return false;
      }
      console.log(`ok (${Date.now() - started} ms)`);
    }
    return true;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

(async () => {
  const opts = parseArgs(process.argv.slice(2));
  loadEnv();
  const hosted = opts.env !== 'local';
  const ref = hosted ? resolveProjectRef(opts.env, opts.project) : null;
  const dbUrl = hosted ? null : opts.dbUrl || requireEnv('LOCAL_DB_URL');
  const files = selectFiles(opts);
  if (!files.length) fail('no files selected.');

  const target = hosted
    ? `hosted project ${ref} (${opts.env})`
    : `local stack at ${dbUrl.replace(/\/\/([^:/@]+):[^@]*@/, '//$1:***@')}`;
  console.log(`Target: ${target}`);
  console.log(`Files (${files.length}):`);
  for (const f of files) console.log(`  ${f.rel}${f.guarded ? '   [DESTRUCTIVE - guard will be enabled]' : ''}`);
  if (opts.dryRun) return;

  const destructive = files.filter((f) => f.guarded);
  if (!opts.yes && (hosted || destructive.length)) {
    if (destructive.length) {
      console.log(`\nThis will DROP or TRUNCATE existing data via: ${destructive.map((f) => f.name).join(', ')}`);
    }
    if (hosted) {
      const answer = await ask(`\nType the project ref (${ref}) to run against the hosted database: `);
      if (answer !== ref) fail('project ref did not match. Nothing was run.');
    } else {
      const answer = await ask('\nContinue? (y/N) ');
      if (!/^y(es)?$/i.test(answer)) fail('cancelled. Nothing was run.');
    }
  }

  console.log('\nRunning:');
  const skipped = [];
  const ok = hosted ? runHosted(files, ref, skipped) : await runLocal(files, dbUrl, skipped);
  if (!ok) {
    console.error('\nStopped at the first failure. Files before it were applied; files after it were not run.');
    process.exit(1);
  }
  console.log(`\nDone: ${files.length - skipped.length} file(s) applied to ${target}.`);
  if (skipped.length) {
    console.log(`Skipped: ${skipped.join(', ')}. To clear and reload the sample data, run with --only 6,7.`);
  }
})();
