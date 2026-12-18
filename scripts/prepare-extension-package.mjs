import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from 'vite';

const projectRoot = process.cwd();
const distDir = path.join(projectRoot, 'dist_extension');
const sourceManifestPath = path.join(projectRoot, 'src', 'extension', 'manifest.json');
const publicManifestPath = path.join(projectRoot, 'public', 'manifest.json');
const builtManifestPath = path.join(distDir, 'manifest.json');

if (!fs.existsSync(builtManifestPath)) {
  throw new Error('dist_extension/manifest.json is missing. Run the extension build first.');
}

const reviewOnlyArtifacts = [
  'PERSPECTIVE_GENERATION_RULES.md',
  'debug.html',
  'focustab.crx',
  'google122897cdb80e0d58.html',
  'privacy.html',
  'robots.txt',
  'sitemap.xml',
];

for (const relativePath of reviewOnlyArtifacts) {
  fs.rmSync(path.join(distDir, relativePath), { force: true });
}
fs.rmSync(path.join(distDir, 'downloads'), { recursive: true, force: true });
fs.rmSync(path.join(distDir, 'privacy'), { recursive: true, force: true });

function removeFinderMetadata(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      removeFinderMetadata(entryPath);
    } else if (entry.name === '.DS_Store') {
      fs.rmSync(entryPath, { force: true });
    }
  }
}

removeFinderMetadata(distDir);

const sourceManifest = JSON.parse(fs.readFileSync(sourceManifestPath, 'utf8'));
const publicManifest = JSON.parse(fs.readFileSync(publicManifestPath, 'utf8'));
const builtManifest = JSON.parse(fs.readFileSync(builtManifestPath, 'utf8'));

function normalizeJson(value) {
  if (Array.isArray(value)) return value.map(normalizeJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, normalizeJson(child)])
    );
  }
  return value;
}

if (JSON.stringify(normalizeJson(sourceManifest)) !== JSON.stringify(normalizeJson(publicManifest))) {
  throw new Error('src/extension/manifest.json and public/manifest.json have drifted.');
}

if (JSON.stringify(normalizeJson(publicManifest)) !== JSON.stringify(normalizeJson(builtManifest))) {
  throw new Error('The built manifest does not match public/manifest.json.');
}

const expectedPermissions = ['bookmarks', 'tabs', 'search', 'storage', 'sidePanel'];
if (JSON.stringify(builtManifest.permissions) !== JSON.stringify(expectedPermissions)) {
  throw new Error(`Unexpected extension permissions: ${builtManifest.permissions?.join(', ')}`);
}

if (builtManifest.action?.default_popup || builtManifest.side_panel?.default_path !== 'popup.html') {
  throw new Error('The toolbar action must open the native side panel.');
}
for (const entry of ['popup.html', 'index.html', 'assets/background.js', 'ai/gemma3-1b/model.wasm']) {
  if (!fs.existsSync(path.join(distDir, entry))) throw new Error(`Missing extension entry: ${entry}`);
}

if (builtManifest.host_permissions?.length) {
  throw new Error('host_permissions must remain empty for this extension.');
}

if (builtManifest.oauth2) {
  throw new Error('oauth2 must not be present while sign-in is delegated to startlytab.com.');
}

const forbiddenFragments = [
  'https://apis.google.com/js/',
  'https://accounts.google.com/gsi/client',
  'https://www.google.com/recaptcha/',
  'https://www.recaptcha.net/recaptcha/',
  'https://www.gstatic.com/recaptcha/',
  'https://www.gstatic.com/firebasejs/',
  'api_compliant.js',
  'enterprise_compliant.js',
];
const forbiddenExecutablePatterns = [
  {
    label: 'remote JavaScript or WebAssembly URL',
    pattern: /https?:\/\/[^\s"'`<>]+\.(?:m?js|wasm)(?:[?#][^\s"'`<>]*)?/i,
  },
  {
    label: 'remote module import',
    pattern: /\bimport\s*\(\s*["'`]https?:\/\//i,
  },
  {
    label: 'remote importScripts call',
    pattern: /\bimportScripts\s*\(\s*["'`]https?:\/\//i,
  },
  {
    label: 'eval call',
    pattern: /\beval\s*\(/,
  },
  {
    label: 'Function constructor',
    pattern: /\bnew\s+Function\s*\(/,
  },
];
const packageExtensions = new Set(['.crx', '.pem', '.zip']);
const violations = [];
let executableContents = '';

function inspectDirectory(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      inspectDirectory(entryPath);
      continue;
    }

    const relativePath = path.relative(distDir, entryPath);
    if (packageExtensions.has(path.extname(entry.name).toLowerCase())) {
      violations.push(`${relativePath}: nested package or signing file`);
      continue;
    }

    if (!/\.(?:html|js|mjs|json)$/i.test(entry.name)) continue;
    const contents = fs.readFileSync(entryPath, 'utf8');
    executableContents += `\n${contents}`;

    for (const fragment of forbiddenFragments) {
      if (contents.includes(fragment)) {
        violations.push(`${relativePath}: forbidden remote-code marker ${fragment}`);
      }
    }

    if (/\<script\b[^>]*\bsrc=["']https?:\/\//i.test(contents)) {
      violations.push(`${relativePath}: remotely hosted script tag`);
    }

    for (const { label, pattern } of forbiddenExecutablePatterns) {
      if (pattern.test(contents)) {
        violations.push(`${relativePath}: ${label}`);
      }
    }
  }
}

inspectDirectory(distDir);

const extensionEnv = { ...loadEnv('extension', projectRoot, ''), ...process.env };
for (const keyName of [
  'DEEPSEEK_API_KEY',
  'VITE_DEEPSEEK_API_KEY',
  'SILICONFLOW_API_KEY',
  'VITE_SILICONFLOW_API_KEY',
  'ZHIPUAI_API_KEY',
  'VITE_ZHIPUAI_API_KEY',
]) {
  const secret = extensionEnv[keyName];
  if (typeof secret === 'string' && secret.length >= 8 && executableContents.includes(secret)) {
    violations.push(`private AI credential ${keyName} is embedded in the package`);
  }
}

if (violations.length > 0) {
  throw new Error(`Extension compliance scan failed:\n${violations.join('\n')}`);
}

console.log(`Extension package prepared: StartlyTab ${builtManifest.version}`);
console.log(`Permissions: ${builtManifest.permissions.join(', ')}`);
console.log('Remote hosted code markers: none');
