import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PLUGINS_DIR = path.join(ROOT, 'plugins');
const DIST = path.join(ROOT, 'dist');
const RELEASES = path.join(DIST, 'releases');

function collectPluginDirs() {
  if (!fs.existsSync(PLUGINS_DIR)) return [];
  return fs
    .readdirSync(PLUGINS_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(PLUGINS_DIR, e.name))
    .filter((dir) => fs.existsSync(path.join(dir, 'manifest.json')));
}

function copyDirRecursive(src, dst) {
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(dstPath, { recursive: true });
      copyDirRecursive(srcPath, dstPath);
    } else if (entry.isFile() && !entry.name.endsWith('.svg')) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function copyPluginFiles(pluginDir, tempDir) {
  const files = [
    'manifest.json',
    'background.js',
    'popup.html',
    'popup.js',
    'popup.css',
    'options.html',
    'options.js',
    'options.css',
  ];
  for (const file of files) {
    const src = path.join(pluginDir, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(tempDir, file));
    }
  }

  const dirs = ['icons', 'popup', 'options', '_locales', 'assets'];
  for (const dir of dirs) {
    const src = path.join(pluginDir, dir);
    if (fs.existsSync(src) && fs.statSync(src).isDirectory()) {
      const dst = path.join(tempDir, dir);
      fs.mkdirSync(dst, { recursive: true });
      copyDirRecursive(src, dst);
    }
  }
}

function zipDir(sourceDir, destPath) {
  if (process.platform === 'win32') {
    execSync(
      `powershell -Command "Compress-Archive -Path '${path.join(sourceDir, '*')}' -DestinationPath '${destPath}' -Force"`,
      { stdio: 'inherit' }
    );
  } else {
    execSync(`cd "${sourceDir}" && zip -r "${destPath}" . -x "*.svg"`, {
      stdio: 'inherit',
    });
  }
}

function buildPlugin(pluginDir) {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'exthub-build-')
  );

  try {
    const rawManifest = fs.readFileSync(
      path.join(pluginDir, 'manifest.json'),
      'utf-8'
    );
    const manifest = JSON.parse(rawManifest);
    const key = manifest.name.replace(/\s+/g, '');
    const version = manifest.version;

    copyPluginFiles(pluginDir, tempDir);

    const zipName = `${key}-${version}.zip`;
    const zipLatest = `${key}-latest.zip`;
    const zipDest = path.join(RELEASES, zipName);

    zipDir(tempDir, zipDest);
    fs.copyFileSync(zipDest, path.join(RELEASES, zipLatest));

    const zipSize = (fs.statSync(zipDest).size / 1024).toFixed(2);

    return {
      key,
      manifest,
      version,
      zipName,
      zipUrl: `/releases/${zipName}`,
      zipSizeKB: zipSize,
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function buildAll() {
  if (fs.existsSync(DIST)) {
    fs.rmSync(DIST, { recursive: true, force: true });
  }
  fs.mkdirSync(RELEASES, { recursive: true });

  const pluginDirs = collectPluginDirs();
  if (pluginDirs.length === 0) {
    console.log('⚠️  未找到任何插件，请在 plugins/ 下放置包含 manifest.json 的子目录');
    process.exit(1);
  }

  console.log('📦 开始构建插件 zip 包\n');

  const pluginsJson = {};
  const summary = [];

  for (const pluginDir of pluginDirs) {
    const pluginName = path.basename(pluginDir);
    console.log(`🔨 构建插件: ${pluginName}`);
    const result = buildPlugin(pluginDir);
    const manifest = result.manifest;

    if (!pluginsJson[result.key]) {
      pluginsJson[result.key] = {
        name: manifest.name || result.key,
        description: manifest.description || '',
        icon: '',
        releases: [],
      };
    }
    pluginsJson[result.key].releases.push({
      version: result.version,
      zipUrl: result.zipUrl,
    });

    summary.push(result);
    console.log(`   ✅ ${result.key} v${result.version} (zip ${result.zipSizeKB} KB)`);
  }

  fs.writeFileSync(
    path.join(DIST, 'plugins.json'),
    JSON.stringify(pluginsJson, null, 2)
  );

  console.log('\n📦 构建完成！');
  console.log('');
  console.log('已打包插件:');
  for (const s of summary) {
    console.log(`   • ${s.key} v${s.version} (zip ${s.zipSizeKB} KB)`);
    console.log(`     zip: ${s.zipUrl}`);
  }
}

buildAll();