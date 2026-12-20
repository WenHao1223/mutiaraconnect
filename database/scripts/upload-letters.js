#!/usr/bin/env node
// Uploads the announcement letter PDFs in frontend/src/data/letters to the
// "announcement-letters" Storage bucket (created by snippets/8-storage.sql).
//
// Usage (from database/scripts, after `npm install` and creating .env):
//   node upload-letters.js local                 local Supabase stack   (LOCAL_API_URL / LOCAL_SERVICE_ROLE_KEY)
//   node upload-letters.js prod                  hosted prod project    (PROD_PROJECT_REF / PROD_SERVICE_ROLE_KEY)
//   node upload-letters.js prod --project <ref>  any hosted project by ref
//
// Each file is renamed on upload to match ANNOUNCEMENTS.LETTER_PATH in
// 7-insert-data.sql: letter-AN-101.pdf -> AN-101.pdf.
//
// Uploads use the service-role key, which bypasses the Storage RLS policies
// (announcement_letters_insert only allows authenticated admins). Existing
// objects with the same name are overwritten.

const fs = require('fs');
const path = require('path');

const { fail, loadEnv, requireEnv, resolveProjectRef } = require('./env');

const REPO_DIR = path.join(__dirname, '..', '..');
const LETTERS_DIR = path.join(REPO_DIR, 'frontend', 'src', 'data', 'letters');
const BUCKET = 'announcement-letters';
const LOCAL_API_URL_DEFAULT = 'http://127.0.0.1:54351'; // api.port in ../supabase/config.jsonc

function parseArgs(argv) {
  const opts = { env: null, project: null, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => (i + 1 < argv.length ? argv[++i] : fail(`${a} needs a value`));
    if (a === 'local' || a === 'prod') opts.env = a;
    else if (a === '--project') opts.project = value();
    else if (a.startsWith('--project=')) opts.project = a.slice(10);
    else if (a === '--dry-run') opts.dryRun = true;
    else fail(`unknown argument "${a}". See the usage notes at the top of upload-letters.js.`);
  }
  if (!opts.env) fail('first argument must be "local" or "prod".');
  if (opts.env === 'local' && opts.project) fail('--project only applies to prod.');
  return opts;
}

// letter-AN-101.pdf -> AN-101.pdf; other PDFs keep their name.
function objectName(fileName) {
  return fileName.replace(/^letter-/, '');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  loadEnv();

  const hosted = opts.env === 'prod';
  const ref = hosted ? resolveProjectRef(opts.env, opts.project) : null;
  const apiUrl = (hosted
    ? `https://${ref}.supabase.co`
    : (process.env.LOCAL_API_URL || '').trim() || LOCAL_API_URL_DEFAULT
  ).replace(/\/+$/, '');
  if (!fs.existsSync(LETTERS_DIR)) fail(`letters folder not found: ${LETTERS_DIR}`);
  const files = fs.readdirSync(LETTERS_DIR)
    .filter((f) => f.toLowerCase().endsWith('.pdf'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!files.length) fail(`no PDFs found in ${LETTERS_DIR}`);

  const target = hosted ? `hosted project ${ref} (prod)` : `local stack at ${apiUrl}`;
  console.log(`Target: ${target}`);
  console.log(`Bucket: ${BUCKET}`);
  if (opts.dryRun) {
    console.log(`Files (${files.length}):`);
    for (const f of files) console.log(`  ${f} -> ${objectName(f)}`);
    return;
  }
  const serviceKey = hosted ? requireEnv('PROD_SERVICE_ROLE_KEY') : requireEnv('LOCAL_SERVICE_ROLE_KEY');

  let failed = 0;
  for (const f of files) {
    const object = objectName(f);
    const body = fs.readFileSync(path.join(LETTERS_DIR, f));
    process.stdout.write(`  ${f} -> ${object} ... `);
    try {
      const res = await fetch(`${apiUrl}/storage/v1/object/${BUCKET}/${encodeURIComponent(object)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': 'application/pdf',
          'x-upsert': 'true',
        },
        body,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        console.log('FAILED');
        console.error(`\n${f}: ${res.status} ${text.trim().slice(0, 300)}`);
        failed++;
        continue;
      }
      console.log('ok');
    } catch (e) {
      console.log('FAILED');
      console.error(`\n${f}: ${e.message}`);
      failed++;
    }
  }

  if (failed) {
    console.error(`\n${failed} of ${files.length} file(s) failed. Is the stack running and the key valid?`);
    process.exit(1);
  }
  console.log(`\nDone: ${files.length} file(s) uploaded to ${BUCKET} on ${target}.`);
}

main().catch((e) => fail(e.message));
