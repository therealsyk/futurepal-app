// Lança uma versão nova da MyFuturePal.
//
//   node scripts/release.mjs <patch|minor|major|x.y.z> [--notes "O que mudou"] [--min x.y.z] [--skip-windows] [--skip-mobile]
//
// O que faz, por esta ordem:
//   1. muda a versão em todo o lado (package.json, Android, iOS)
//   2. corre os testes e compila (para em qualquer erro)
//   3. Windows: cria o instalador e, se houver GH_TOKEN, publica-o no GitHub Releases (é daí que as apps instaladas o vão buscar)
//   4. Android/iOS: copia a versão nova para os projetos nativos (depois compilas e envias para as lojas)
//   5. mostra o SQL a colar no Supabase para todas as apps verem o aviso "Há uma atualização"
import { execSync } from 'node:child_process';
import { readFileSync, existsSync, writeFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const has = (name) => args.includes(name);
const bump = args[0];
if (!bump || bump.startsWith('--')) {
  console.error('Uso: node scripts/release.mjs <patch|minor|major|x.y.z> [--notes "texto"] [--min x.y.z] [--skip-windows] [--skip-mobile]');
  process.exit(1);
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const run = (cmd, env) => { console.log(`\n> ${cmd}`); execSync(cmd, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }); };
const cfg = JSON.parse(readFileSync(join(root, 'release.config.json'), 'utf8'));
const owner = cfg.github?.owner?.trim();
const repo = cfg.github?.repo?.trim() || 'wallet-releases';

// 1. versão
run(`node scripts/set-version.mjs ${bump}`);
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

// 2. testes + build web
run(`${npm} test`);
run(`${npm} run build`);
// Demonstração do website (website/demo): sempre igual à versão nova da app.
try { run(`${npm} run demo:build`); } catch { console.log('[!] Não foi possível atualizar a demonstração do website.'); }

// 3. Windows
let windowsUrl = '';
if (!has('--skip-windows')) {
  const publishFlags = owner ? `-c.publish.provider=github -c.publish.owner=${owner} -c.publish.repo=${repo} -c.publish.releaseType=release` : '';
  const publish = 'never'; // só compila (gera .exe, .blockmap e latest.yml); o envio é feito no fim por scripts/upload-apk.mjs, ficheiro a ficheiro
  // Cada versão na sua pasta (release/x.y.z): uma app aberta de uma versão anterior já não bloqueia a compilação.
  run(`${npx} electron-builder --win nsis --publish ${publish} ${publishFlags} -c.directories.output=release/${version}`.trim());
  if (!owner) {
    console.log('\n[!] release.config.json sem "github.owner": o instalador foi criado em release/, mas as apps instaladas NÃO se vão atualizar sozinhas.');
  } else if (!process.env.GH_TOKEN) {
    console.log('\n[!] Sem GH_TOKEN: o instalador NÃO foi publicado. Carrega release/' + version + '/MyFuturePal-Setup-' + version + '.exe, o .blockmap e release/' + version + '/latest.yml');
    console.log(`    numa release "v${version}" em https://github.com/${owner}/${repo}/releases/new (ou define GH_TOKEN e corre de novo).`);
  }
  if (owner) windowsUrl = `https://github.com/${owner}/${repo}/releases/latest`;
}

// 4. Android / iOS
if (!has('--skip-mobile')) {
  if (existsSync(join(root, 'android')) || existsSync(join(root, 'ios'))) run(`${npx} cap sync`);
  // APK assinado na mesma pasta do instalador do PC: release/<versão>/MyFuturePal-<versão>.apk
  if (existsSync(join(root, 'android', 'keystore.properties'))) {
    try { run('node scripts/android-apk.mjs'); run('node scripts/upload-apk.mjs'); } // compila e publica o APK na mesma release do GitHub
    catch { console.log('[!] O APK não compilou ou não foi enviado (vê a mensagem acima).'); }
  }
}

// 5. SQL para o aviso nas apps
// notas: --notes "..." ou, se não vier, as linhas "- ..." de PATCH-NOTES.md (escritas à medida que se fazem alterações)
const notesFile = join(root, 'PATCH-NOTES.md');
const pending = existsSync(notesFile) ? readFileSync(notesFile, 'utf8').split('\n').filter((l) => /^\s*[-*]\s+\S/.test(l)).map((l) => l.replace(/^\s*[-*]\s+/, '').trim()) : [];
const notesRaw = flag('--notes') ?? pending.join(' · ');
const notes = notesRaw.replace(/'/g, "''");
const min = flag('--min');
const row = (platform, url) =>
  `insert into public.app_versions (platform, latest_version${min ? ', min_version' : ''}, notes, download_url, published_at)\n` +
  `values ('${platform}', '${version}'${min ? `, '${min}'` : ''}, '${notes}', '${url}', now())\n` +
  `on conflict (platform) do update set latest_version = excluded.latest_version${min ? ', min_version = excluded.min_version' : ''}, notes = excluded.notes,\n` +
  `  download_url = case when excluded.download_url <> '' then excluded.download_url else app_versions.download_url end, published_at = now();`;

console.log(`\n================ Versão ${version} pronta ================`);
console.log('\nQuando a versão estiver DISPONÍVEL (no GitHub / aprovada nas lojas), cola isto no Supabase > SQL Editor:\n');
if (!has('--skip-windows')) console.log(row('windows', windowsUrl) + '\n');
if (!has('--skip-mobile')) {
  console.log(row('android', cfg.storeUrls?.android || '') + '\n');
  console.log(row('ios', cfg.storeUrls?.ios || '') + '\n');
}
// o SQL também fica num ficheiro .sql (para copiar sem enganos) e as notas passam para o CHANGELOG
const sql = [!has('--skip-windows') && row('windows', windowsUrl), !has('--skip-mobile') && row('android', cfg.storeUrls?.android || ''), !has('--skip-mobile') && row('ios', cfg.storeUrls?.ios || '')].filter(Boolean).join('\n');
try { writeFileSync(join(root, 'release', version, 'supabase.sql'), sql + '\n'); console.log(`SQL guardado em release/${version}/supabase.sql`); } catch { /* sem pasta */ }
if (!flag('--notes') && pending.length) {
  appendFileSync(join(root, 'CHANGELOG.md'), `\n## ${version} (${new Date().toISOString().slice(0, 10)})\n` + pending.map((l) => `- ${l}`).join('\n') + '\n');
  writeFileSync(notesFile, '# Notas da próxima versão\n\nUma linha "- ..." por alteração. São usadas e limpas no próximo `npm run release`.\n\n');
}
// Com SUPABASE_SECRET_KEY (chave secreta do Supabase, só neste computador) a versão é posta no Supabase sozinha:
// as apps instaladas veem logo o aviso de atualização, sem colar SQL. iOS fica de fora (não há versão para iPhone).
// terminal aberto antes de guardar a chave: lê-a das variáveis do Windows (utilizador)
const winVar = (n) => { if (process.platform !== 'win32') return ''; try { return execSync(`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('${n}','User')"`, { encoding: 'utf8' }).trim(); } catch { return ''; } };
const sbKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || winVar('SUPABASE_SECRET_KEY');
const sbUrl = (readFileSync(join(root, '.env'), 'utf8').match(/^VITE_SUPABASE_URL=(.+)$/m)?.[1] || '').trim().replace(/['"]/g, '');
if (sbKey && sbUrl) {
  const rows = [!has('--skip-windows') && ['windows', windowsUrl], !has('--skip-mobile') && ['android', cfg.storeUrls?.android || '']].filter(Boolean)
    .map(([platform, url]) => ({ platform, latest_version: version, ...(min ? { min_version: min } : {}), notes: notesRaw, ...(url ? { download_url: url } : {}), published_at: new Date().toISOString() }));
  const r = await fetch(`${sbUrl}/rest/v1/app_versions?on_conflict=platform`, { method: 'POST', headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
  console.log(r.ok ? `\nSupabase atualizado: as apps já veem a versão ${version} (não precisas de colar o SQL).` : `\n[!] O Supabase respondeu ${r.status}: cola o SQL acima à mão. ${await r.text()}`);
} else console.log('\n[!] Sem SUPABASE_SECRET_KEY: cola o SQL acima no Supabase > SQL Editor.');
console.log('Dica: só atualiza a linha de cada plataforma DEPOIS de essa versão estar publicada; senão o aviso aparece antes de haver o que descarregar.');
// 6. limpa versões antigas neste computador (fica a atual e a anterior; o GitHub guarda todas)
try { run('node scripts/clean-releases.mjs'); } catch { console.log('[!] Limpeza das versões antigas falhou (não é grave).'); }
console.log(`Para guardar no Git:  git add -A && git commit -m "Versão ${version}" && git tag v${version}`);
