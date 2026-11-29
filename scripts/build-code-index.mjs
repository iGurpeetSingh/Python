import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = process.cwd();
const output = path.join(root, 'server/generated/codebase-index.ts');
const allowedExtensions = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '.scss',
  '.html', '.md', '.yml', '.yaml', '.xml', '.kt', '.kts', '.gradle',
  '.py', '.sh', '.toml',
]);
const ignoredDirectories = new Set([
  '.git', '.vercel', 'node_modules', 'dist', 'build', 'coverage',
  '.next', '.turbo', '.gradle', 'Pods', 'vendor', '__pycache__',
]);
const ignoredFiles = new Set([
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', '.npmrc',
  'codebase-index.ts',
]);
const maxFiles = 2500;
const maxFileBytes = 160 * 1024;
const maxTotalBytes = 3 * 1024 * 1024;
const files = [];
let totalBytes = 0;
let skippedFiles = 0;
let redactedValues = 0;

function isSensitivePath(relativePath) {
  const normalized = relativePath.replaceAll('\\\\', '/').toLowerCase();
  const name = path.posix.basename(normalized);
  return normalized.split('/').some((part) =>
    part === '.env' || part.startsWith('.env.') || part === 'secrets' ||
    part === 'credentials' || part === 'private' || part === 'certificates'
  ) || /(^|[._-])(secret|credential|keystore|private-key)([._-]|$)/i.test(name) ||
    /\\.(pem|key|p12|pfx|jks|keystore|mobileprovision)$/i.test(name);
}

function redactSensitiveText(source) {
  let text = source;
  const before = text;
  text = text.replace(
    /((?:api[_-]?key|access[_-]?token|client[_-]?secret|password|private[_-]?key)\\s*[:=]\\s*)(["'`])([^"'`]{8,})\\2/gi,
    (_match, prefix, quote) => prefix + quote + '[REDACTED]' + quote,
  );
  text = text.replace(/\\b(?:ghp|github_pat|gsk|sk_live|sk_test)_[A-Za-z0-9_]{12,}\\b/g, '[REDACTED]');
  text = text.replace(/\\bBearer\\s+[A-Za-z0-9._~+/=-]{16,}/gi, 'Bearer [REDACTED]');
  if (text !== before) redactedValues += 1;
  return text;
}

function walk(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(root, absolute).split(path.sep).join('/');
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name) && !isSensitivePath(relative)) walk(absolute);
      continue;
    }
    if (!entry.isFile() || ignoredFiles.has(entry.name) || isSensitivePath(relative)) continue;
    if (!allowedExtensions.has(path.extname(entry.name).toLowerCase())) continue;
    if (files.length >= maxFiles) { skippedFiles += 1; continue; }
    const stat = fs.statSync(absolute);
    if (stat.size > maxFileBytes || totalBytes + stat.size > maxTotalBytes) {
      skippedFiles += 1;
      continue;
    }
    const raw = fs.readFileSync(absolute, 'utf8');
    if (raw.includes('\\0')) { skippedFiles += 1; continue; }
    const content = redactSensitiveText(raw);
    const bytes = Buffer.byteLength(content, 'utf8');
    files.push({
      path: relative,
      content,
      bytes,
      lineCount: content.split(/\\r?\\n/).length,
      sha256: crypto.createHash('sha256').update(content).digest('hex'),
    });
    totalBytes += bytes;
  }
}

walk(root);
files.sort((a, b) => a.path.localeCompare(b.path));
const snapshot = {
  version: 1,
  generatedAt: new Date().toISOString(),
  fileCount: files.length,
  totalBytes,
  skippedFiles,
  redactedValues,
  files,
};
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, '/* Generated during prebuild. Do not edit by hand. */\\nexport const CODEBASE_INDEX = ' +
  JSON.stringify(snapshot) + ' as const;\\n');
console.log('[Agent Code Fix] Embedded source snapshot: ' + files.length + ' files, ' + totalBytes + ' bytes, ' +
  skippedFiles + ' skipped, ' + redactedValues + ' files redacted.');
