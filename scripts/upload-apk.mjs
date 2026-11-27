// Publica na release "v<versão>" do GitHub TODOS os ficheiros de que as apps precisam para se atualizarem:
//   PC:      MyFuturePal-Setup-<v>.exe, MyFuturePal-Setup-<v>.exe.blockmap e latest.yml (é o latest.yml que a app lê)
//   Android: MyFuturePal-<v>.apk
// Cria a release se não existir; se um ficheiro já lá estiver, substitui-o. Um ficheiro em falta é avisado, não para o resto.
//   node scripts/upload-apk.mjs            (usa a versão do package.json e os ficheiros de release/<versão>/)
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const cfg = JSON.parse(readFileSync(join(root, 'release.config.json'), 'utf8'));
const owner = cfg.github?.owner, repo = cfg.github?.repo, token = process.env.GH_TOKEN;
if (!owner || !repo) { console.log('[!] release.config.json sem github.owner/repo: nada enviado.'); process.exit(0); }
if (!token) { console.log('[!] Sem GH_TOKEN: nada enviado (carrega os ficheiros à mão na release v' + version + ').'); process.exit(0); }

const dir = join(root, 'release', version);
const files = [
  [`MyFuturePal-Setup-${version}.exe`, 'application/octet-stream'],
  [`MyFuturePal-Setup-${version}.exe.blockmap`, 'application/octet-stream'],
  ['latest.yml', 'text/yaml'],
  [`MyFuturePal-${version}.apk`, 'application/vnd.android.package-archive'],
];

const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'myfuturepal-release' };
const api = `https://api.github.com/repos/${owner}/${repo}`;
let rel = await fetch(`${api}/releases/tags/v${version}`, { headers: h });
if (rel.status === 404) rel = await fetch(`${api}/releases`, { method: 'POST', headers: h, body: JSON.stringify({ tag_name: `v${version}`, target_commitish: 'main', name: version, draft: false, prerelease: false }) });
if (!rel.ok) { console.log(`[!] GitHub respondeu ${rel.status} ao procurar/criar a release v${version}.`); process.exit(1); }
const r = await rel.json();

let failed = 0;
for (const [name, type] of files) { // um de cada vez: envios em paralelo é que fizeram falhar a criação da release
  const path = join(dir, name);
  if (!existsSync(path)) { console.log(`[!] Em falta: ${path}`); failed++; continue; }
  for (const a of r.assets ?? []) if (a.name === name) await fetch(`${api}/releases/assets/${a.id}`, { method: 'DELETE', headers: h });
  const size = statSync(path).size;
  const up = await fetch(`${r.upload_url.replace(/\{.*\}$/, '')}?name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { ...h, 'Content-Type': type, 'Content-Length': String(size) }, body: readFileSync(path),
  });
  console.log(up.ok ? `Enviado: ${name} (${(size / 1048576).toFixed(1)} MB)` : `[!] Falhou ${name}: ${up.status}`);
  if (!up.ok) failed++;
}
console.log(failed ? `[!] ${failed} ficheiro(s) não enviados para v${version}.` : `Release v${version} completa: .exe, .blockmap, latest.yml e APK.`);
process.exit(failed ? 1 : 0);
