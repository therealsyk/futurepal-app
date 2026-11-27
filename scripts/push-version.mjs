// Põe no Supabase (tabela app_versions) a versão do package.json, com as notas da última secção do CHANGELOG.md.
// Usa SUPABASE_SECRET_KEY (variável do Windows). É o que o release.mjs faz no fim; isto serve para o repetir à mão.
//   node scripts/push-version.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const cfg = JSON.parse(readFileSync(join(root, 'release.config.json'), 'utf8'));
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const url = (readFileSync(join(root, '.env'), 'utf8').match(/^VITE_SUPABASE_URL=(.+)$/m)?.[1] || '').trim().replace(/['"]/g, '');
if (!key || !url) { console.log('[!] Falta SUPABASE_SECRET_KEY ou VITE_SUPABASE_URL.'); process.exit(1); }
const log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
const sec = log.slice(log.lastIndexOf(`## ${version}`));
const notes = sec.split('\n').filter((l) => /^- /.test(l)).map((l) => l.slice(2).trim()).join(' · ');
const owner = cfg.github?.owner, repo = cfg.github?.repo;
const rows = [
  { platform: 'windows', latest_version: version, notes, download_url: owner ? `https://github.com/${owner}/${repo}/releases/latest` : '', published_at: new Date().toISOString() },
  { platform: 'android', latest_version: version, notes, download_url: cfg.storeUrls?.android || '', published_at: new Date().toISOString() },
].map((r) => (r.download_url ? r : (({ download_url, ...x }) => x)(r)));
const r = await fetch(`${url}/rest/v1/app_versions?on_conflict=platform`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
console.log(r.ok ? `Supabase atualizado: versão ${version} (Windows e Android).` : `[!] O Supabase respondeu ${r.status}: ${await r.text()}`);
process.exit(r.ok ? 0 : 1);
