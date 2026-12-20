// Loads database/scripts/.env and resolves which database a script should target.

const fs = require('fs');
const path = require('path');

const ENV_FILE = path.join(__dirname, '.env');
const REF_RE = /^[a-z0-9]{20}$/;
const HOSTED_ENVS = { prod: 'PROD_PROJECT_REF' };

function fail(msg) {
  console.error('Error: ' + msg);
  process.exit(1);
}

function loadEnv() {
  if (!fs.existsSync(ENV_FILE)) {
    fail('database/scripts/.env not found. Copy .env.example to .env and fill it in.');
  }
  process.loadEnvFile(ENV_FILE); // values already set in the shell win
}

function requireEnv(name) {
  const value = (process.env[name] || '').trim();
  if (!value) fail(`${name} is not set in database/scripts/.env.`);
  return value;
}

// "prod" -> the project ref from .env; an explicit ref overrides it.
function resolveProjectRef(envName, override) {
  const ref = override || requireEnv(HOSTED_ENVS[envName]);
  if (!REF_RE.test(ref)) fail(`"${ref}" does not look like a Supabase project ref.`);
  return ref;
}

module.exports = { fail, loadEnv, requireEnv, resolveProjectRef, HOSTED_ENVS, REF_RE };
