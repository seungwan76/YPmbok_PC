/**
 * Builds the unified standalone Windows desktop app (release/YPmbok.exe) using Tauri v2 + Rust.
 *
 * Pipeline:
 *  1. Vite build (`ypmind.html` + `public/key-dialog.html` -> `dist/`).
 *  2. Stage PMBOK offline HTML/CSS/JS assets (excluding `weekly_scrum.html` and `ypmind.html`) into `dist/`.
 *  3. Compile Rust Tauri v2 release binary with `custom-protocol` (embeds `dist/` inside `YPmbok.exe`).
 *  4. Output single executable `release/YPmbok.exe` (preserves any existing user data/profile/logs next to it).
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tauriDir = path.join(root, 'src-tauri');
const stagingDir = path.join(root, 'dist');
const releaseDir = path.join(root, 'release');

const LOCAL_JS_LIBS = ['tailwind-cdn.js', 'sortable.min.js', 'mermaid.min.js', 'yp-editor.js'];
const EXCLUDED_ROOT_HTML = new Set(['ypmind.html', 'ypmd.html', 'weekly_scrum.html']);
const EXE_NAME = 'YPmbok.exe';

const log = (msg) => console.log(`\n\x1b[36m▶ ${msg}\x1b[0m`);

function resolveMsvcEnv(baseEnv) {
  try {
    execFileSync('where.exe', ['link.exe'], { env: baseEnv, stdio: 'ignore' });
    return baseEnv;
  } catch {
    // Fall back to common VS2022/2019 vcvars64.bat locations
  }

  const candidates = [
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\Community\\VC\\Auxiliary\\Build\\vcvars64.bat',
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\Professional\\VC\\Auxiliary\\Build\\vcvars64.bat',
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\Enterprise\\VC\\Auxiliary\\Build\\vcvars64.bat',
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\BuildTools\\VC\\Auxiliary\\Build\\vcvars64.bat',
    'C:\\Program Files (x86)\\Microsoft Visual Studio\\2022\\BuildTools\\VC\\Auxiliary\\Build\\vcvars64.bat',
  ];
  const vcvars = candidates.find((p) => fs.existsSync(p));
  if (!vcvars) return baseEnv;

  try {
    const out = execSync(`call "${vcvars}" >nul && set`, {
      env: baseEnv,
      shell: 'cmd.exe',
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    const merged = { ...baseEnv };
    for (const line of out.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0) {
        merged[line.slice(0, idx)] = line.slice(idx + 1);
      }
    }
    return merged;
  } catch (err) {
    console.warn(`Warning: failed to load MSVC env from ${vcvars}: ${err.message}`);
    return baseEnv;
  }
}

function resolveCargoBin() {
  const cargoHomeBin = path.join(os.homedir(), '.cargo', 'bin');
  const candidate = path.join(cargoHomeBin, process.platform === 'win32' ? 'cargo.exe' : 'cargo');
  const baseEnv = fs.existsSync(candidate)
    ? {
        ...process.env,
        PATH: `${cargoHomeBin}${path.delimiter}${process.env.PATH || ''}`,
      }
    : { ...process.env };

  return {
    cargoCmd: fs.existsSync(candidate) ? candidate : 'cargo',
    env: process.platform === 'win32' ? resolveMsvcEnv(baseEnv) : baseEnv,
  };
}

function runViteBuild() {
  const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(viteBin)) {
    throw new Error(`Vite binary not found at ${viteBin}. Run npm install first.`);
  }
  execFileSync(process.execPath, [viteBin, 'build'], {
    cwd: root,
    stdio: 'inherit',
  });
}

function stagePmbokAssets() {
  fs.mkdirSync(stagingDir, { recursive: true });
  const entries = fs.readdirSync(root, { withFileTypes: true });
  const htmlFiles = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.html') && !EXCLUDED_ROOT_HTML.has(e.name.toLowerCase()))
    .map((e) => e.name)
    .sort();

  for (const name of htmlFiles) {
    fs.copyFileSync(path.join(root, name), path.join(stagingDir, name));
  }

  const cssFiles = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.css'))
    .map((e) => e.name)
    .sort();

  for (const name of cssFiles) {
    fs.copyFileSync(path.join(root, name), path.join(stagingDir, name));
  }

  for (const lib of LOCAL_JS_LIBS) {
    const src = path.join(root, lib);
    if (!fs.existsSync(src)) {
      throw new Error(`Required offline JS library missing: ${src}`);
    }
    fs.copyFileSync(src, path.join(stagingDir, lib));
  }

  for (const reqFile of ['ypmind.html', 'ypmd.html', 'key-dialog.html']) {
    if (!fs.existsSync(path.join(stagingDir, reqFile))) {
      throw new Error(`Missing built SPA asset in dist/: ${reqFile}`);
    }
  }

  console.log(
    `  Staged ${htmlFiles.length} PMBOK HTML pages, ${cssFiles.length} CSS files, ${LOCAL_JS_LIBS.length} JS libs + Vite YPmind SPA into dist/`,
  );
}

function copyExecutableSafely(srcExe, destExe) {
  fs.mkdirSync(path.dirname(destExe), { recursive: true });
  try {
    fs.copyFileSync(srcExe, destExe);
  } catch {
    const oldExe = `${destExe}.old.${Date.now()}`;
    fs.renameSync(destExe, oldExe);
    fs.copyFileSync(srcExe, destExe);
    try {
      fs.rmSync(oldExe, { force: true });
    } catch {
      // Old executable may still be running
    }
  }
}

async function build() {
  log('1/4: Building YPmind React SPA via Vite (dist/ypmind.html + key-dialog.html)');
  runViteBuild();

  log('2/4: Staging PMBOK offline HTML/CSS/JS assets into dist/');
  stagePmbokAssets();

  log('3/4: Compiling Tauri v2 Rust release executable (src-tauri, custom-protocol)');
  const { cargoCmd, env } = resolveCargoBin();
  execFileSync(
    cargoCmd,
    [
      'build',
      '--release',
      '--features',
      'custom-protocol',
      '--manifest-path',
      path.join(tauriDir, 'Cargo.toml'),
    ],
    {
      cwd: root,
      env,
      stdio: 'inherit',
    },
  );

  const candidateExes = [
    path.join(tauriDir, 'target', 'release', 'YPmbok.exe'),
    path.join(tauriDir, 'target', 'release', 'ypmbok-pc.exe'),
  ];
  const builtExe = candidateExes.find((p) => fs.existsSync(p));
  if (!builtExe) {
    throw new Error(`Expected built executable not found in: ${path.join(tauriDir, 'target', 'release')}`);
  }

  log('4/4: Packaging single YPmbok.exe into release/');
  fs.mkdirSync(releaseDir, { recursive: true });
  const standaloneExe = path.join(releaseDir, EXE_NAME);
  copyExecutableSafely(builtExe, standaloneExe);

  const sizeMb = (fs.statSync(standaloneExe).size / 1024 / 1024).toFixed(2);
  console.log(`\n\x1b[32m✔ Standalone executable created: ${standaloneExe} (${sizeMb} MB)\x1b[0m`);

  fs.rmSync(stagingDir, { recursive: true, force: true });
  console.log('  Removed temporary dist/ staging folder.');
}

build().catch((err) => {
  console.error('\n\x1b[31m[ERROR] YPmbok desktop build failed:\x1b[0m', err);
  process.exit(1);
});
