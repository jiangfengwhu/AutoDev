import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const assetsDir = path.join(distDir, 'assets');
const indexHtmlPath = path.join(distDir, 'index.html');

const BASELINE_ENTRY_BYTES = 1829.43 * 1024;
const MAX_ENTRY_BYTES = 500 * 1024;

const REQUIRED_LAZY_CHUNKS = [
  // Six station drawer views
  'EnvironmentView',
  'PrdWorkspaceView',
  'RequirementsBoardView',
  'PipelineBoardView',
  'ApprovalView',
  'QualityRsiView',
  // Four on-demand modals
  'BackgroundTasksPanel',
  'RequirementReportModal',
  'EditUnlockModal',
  'PreviewZoomModal',
];

const REQUIRED_VENDOR_CHUNKS = ['vendor-three', 'vendor-recharts'];

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} kB`;
}

function getFileSizes(filePath) {
  const buf = fs.readFileSync(filePath);
  const gz = zlib.gzipSync(buf);
  return { raw: buf.length, gzip: gz.length, text: buf.toString('utf8') };
}

function fail(errors) {
  console.error('\n[verify-bundle-chunks] FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

const errors = [];

if (!fs.existsSync(indexHtmlPath) || !fs.existsSync(assetsDir)) {
  fail(['dist/index.html or dist/assets/ not found. Run `npm run build` first.']);
}

const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
const jsFiles = fs
  .readdirSync(assetsDir)
  .filter((name) => name.endsWith('.js'))
  .sort();

const entryMatch = indexHtml.match(
  /<script[^>]+type="module"[^>]+src="\/assets\/([^"]+\.js)"/
);
if (!entryMatch) {
  fail(['Could not find module entry script in dist/index.html.']);
}
const entryFile = entryMatch[1];

const preloadedFiles = Array.from(
  indexHtml.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/assets\/([^"]+\.js)"/g),
  (m) => m[1]
);

// 1. Verify required vendor chunks exist
const foundVendorChunks = {};
for (const prefix of REQUIRED_VENDOR_CHUNKS) {
  const match = jsFiles.find((f) => f.startsWith(`${prefix}-`));
  if (!match) {
    errors.push(`Missing required vendor chunk matching "${prefix}-*.js" in dist/assets/.`);
  } else {
    foundVendorChunks[prefix] = match;
  }
}

// 2. Verify required lazy chunks exist
const foundLazyChunks = {};
for (const prefix of REQUIRED_LAZY_CHUNKS) {
  const match = jsFiles.find((f) => f.startsWith(`${prefix}-`));
  if (!match) {
    errors.push(`Missing required lazy chunk matching "${prefix}-*.js" in dist/assets/.`);
  } else {
    foundLazyChunks[prefix] = match;
  }
}

// 3. Verify recharts is NOT preloaded or statically imported by the entry chunk
const rechartsChunk = foundVendorChunks['vendor-recharts'];
if (rechartsChunk && preloadedFiles.includes(rechartsChunk)) {
  errors.push(
    `recharts vendor chunk (${rechartsChunk}) is modulepreloaded in dist/index.html and would download on cold load.`
  );
}

for (const [name, file] of Object.entries(foundLazyChunks)) {
  if (preloadedFiles.includes(file)) {
    errors.push(
      `Lazy chunk ${name} (${file}) is modulepreloaded in dist/index.html instead of loading on demand.`
    );
  }
}

const entryStats = getFileSizes(path.join(assetsDir, entryFile));

// Check static top-level imports of entry file
const staticImportMatches = Array.from(
  entryStats.text.matchAll(/import(?:\s+[^'"]+\s+from\s+|\s*)["']\.\/([^"']+\.js)["']/g),
  (m) => m[1]
);

if (rechartsChunk && staticImportMatches.includes(rechartsChunk)) {
  errors.push(
    `Entry chunk (${entryFile}) statically imports recharts vendor chunk (${rechartsChunk}).`
  );
}

for (const [name, file] of Object.entries(foundLazyChunks)) {
  if (staticImportMatches.includes(file)) {
    errors.push(`Entry chunk (${entryFile}) statically imports lazy chunk ${name} (${file}).`);
  }
}

// Check that recharts library internals did not get bundled directly into the entry chunk
const rechartsLeakMarkers = ['ResponsiveContainer', 'ComposedChart', 'CartesianGrid'];
for (const marker of rechartsLeakMarkers) {
  if (entryStats.text.includes(marker)) {
    errors.push(
      `Entry chunk (${entryFile}) appears to contain recharts symbol "${marker}".`
    );
  }
}

// 4. Verify entry chunk size reduction vs baseline
if (entryStats.raw >= BASELINE_ENTRY_BYTES) {
  errors.push(
    `Entry chunk (${formatKb(entryStats.raw)}) is not smaller than the ${formatKb(BASELINE_ENTRY_BYTES)} baseline.`
  );
}
if (entryStats.raw > MAX_ENTRY_BYTES) {
  errors.push(
    `Entry chunk (${formatKb(entryStats.raw)}) exceeds budget of ${formatKb(MAX_ENTRY_BYTES)}.`
  );
}

if (errors.length > 0) {
  fail(errors);
}

// Print summary report
const coldLoadFiles = [entryFile, ...preloadedFiles];
let coldRaw = 0;
let coldGzip = 0;
console.log('[verify-bundle-chunks] PASSED');
console.log(`Total JS chunks emitted: ${jsFiles.length}`);
console.log('\nCold-load chunks (entry + modulepreload):');
for (const file of coldLoadFiles) {
  const { raw, gzip } = getFileSizes(path.join(assetsDir, file));
  coldRaw += raw;
  coldGzip += gzip;
  console.log(`  - ${file}: ${formatKb(raw)} (gzip: ${formatKb(gzip)})`);
}
console.log(
  `  TOTAL cold-load JS: ${formatKb(coldRaw)} (gzip: ${formatKb(coldGzip)}) vs 1829.43 kB (483.58 kB gzip) baseline`
);

console.log('\nOn-demand vendor & lazy chunks:');
for (const [label, file] of [
  ['vendor-recharts', rechartsChunk],
  ...Object.entries(foundLazyChunks),
]) {
  const { raw, gzip } = getFileSizes(path.join(assetsDir, file));
  console.log(`  - ${label} (${file}): ${formatKb(raw)} (gzip: ${formatKb(gzip)})`);
}
