// Compila a versão atual (package.json) para PC e Android, com TUDO na mesma pasta: release/<versão>/
//   release/1.1.4/MyFuturePal-Setup-1.1.4.exe (+ .blockmap, latest.yml, win-unpacked)
//   release/1.1.4/MyFuturePal-1.1.4.apk
// Uso:  npm run build:all                 (PC + APK)
//       npm run build:all -- --skip-android   (só PC)       npm run build:all -- --skip-windows   (só APK)
// Não publica nada (para publicar: npm run release). No fim limpa versões antigas (fica a atual e a anterior).
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const has = (f) => process.argv.includes(f);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm', npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const run = (cmd) => { console.log('\n> ' + cmd); execSync(cmd, { cwd: root, stdio: 'inherit', shell: true }); };
const out = `release/${version}`;

console.log(`\n=== MyFuturePal ${version} → ${out}/ ===`);
run(`${npm} run build`); // traduções, tipos, licenças e a app (dist/) — uma só vez para as duas plataformas

if (!has('--skip-windows')) run(`${npx} electron-builder --win nsis --publish never -c.directories.output=${out}`);

if (!has('--skip-android')) {
  if (!existsSync(join(root, 'android', 'keystore.properties'))) console.log('\n[!] Sem android/keystore.properties: APK não compilado (copia de C:/Users/rafae/FuturePal-keys).');
  else { run(`${npx} cap sync android`); run('node scripts/android-apk.mjs'); }
}

try { run('node scripts/clean-releases.mjs'); } catch { console.log('[!] Limpeza das versões antigas falhou (não é grave).'); }
console.log(`\nPronto: tudo da versão ${version} está em app/${out}/`);
