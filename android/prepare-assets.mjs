import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.resolve(__dirname, 'app/src/main/assets/www');

// 1. Clean stale offline bundle
fs.rmSync(outDir, { recursive: true, force: true });

// 2. Build Vite production bundle with relative paths for WebViewAssetLoader
execSync(`npx vite build --base=./ --outDir "${outDir}" --emptyOutDir`, {
  cwd: projectRoot,
  stdio: 'inherit',
});

// 3. Patch packaged index.html copy for 100% offline loading (never touches source index.html)
const indexPath = path.join(outDir, 'index.html');
if (!fs.existsSync(indexPath)) {
  throw new Error(`Missing built index.html at ${indexPath}`);
}

let html = fs.readFileSync(indexPath, 'utf8');
html = html.replace(/<link[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>\s*/gi, '');
html = html.replace(/<title>[^<]*<\/title>/i, '<title>Rohan Racing Master</title>');
html = html.replace(
  /(<meta\s+property="og:title"\s+content=")[^"]*(")/i,
  '$1Rohan Racing Master$2'
);
fs.writeFileSync(indexPath, html, 'utf8');

// 4. Verify offline bundle integrity
const finalHtml = fs.readFileSync(indexPath, 'utf8');
if (/fonts\.(googleapis|gstatic)\.com/i.test(finalHtml)) {
  throw new Error('Offline check failed: external Google Fonts reference still present.');
}
if (!finalHtml.includes('./assets/')) {
  throw new Error('Offline check failed: expected relative ./assets/ paths in index.html.');
}

const assetsDir = path.join(outDir, 'assets');
if (!fs.existsSync(assetsDir)) {
  throw new Error(`Missing built assets directory at ${assetsDir}`);
}
const assetFiles = fs.readdirSync(assetsDir);
const jsCount = assetFiles.filter((f) => f.endsWith('.js')).length;
const cssCount = assetFiles.filter((f) => f.endsWith('.css')).length;
if (jsCount === 0 || cssCount === 0) {
  throw new Error(`Incomplete bundle in ${assetsDir}: found ${jsCount} JS, ${cssCount} CSS files.`);
}

const totalBytes = assetFiles.reduce(
  (sum, f) => sum + fs.statSync(path.join(assetsDir, f)).size,
  fs.statSync(indexPath).size
);
console.log(
  `[prepare-assets] OK: ${assetFiles.length + 1} files (${(totalBytes / 1024).toFixed(1)} KB) ready in ${outDir}`
);
