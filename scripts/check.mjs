// Loads every module under tgcloud/ against a stub SDK to catch syntax errors
// and broken imports before deploying. Does not contact Telegram.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hadba-check-'));
const sdk = path.join(tmp, 'node_modules', 'sdk');
fs.mkdirSync(sdk, { recursive: true });
for (const f of ['index.js', 'db.js']) fs.copyFileSync(path.join(root, 'scripts/sdk-stub', f), path.join(sdk, f));
fs.writeFileSync(path.join(sdk, 'package.json'), JSON.stringify({ name: 'sdk', type: 'module',
  exports: { '.': './index.js', './db': './db.js', './api': './index.js', './fetch': './index.js' } }));
fs.cpSync(path.join(root, 'tgcloud'), path.join(tmp, 'app'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'app', 'package.json'), '{"type":"module"}');

const files = fs.readdirSync(path.join(tmp, 'app'), { recursive: true }).filter(f => f.endsWith('.js'));
let failed = 0;
for (const f of files) {
  try { await import(pathToFileURL(path.join(tmp, 'app', f))); }
  catch (e) { failed++; console.error(`FAIL ${f}: ${e.message}`); }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${files.length - failed}/${files.length} modules loaded`);
process.exit(failed ? 1 : 0);
