import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = path.resolve(pkgDir, '..', '..');
const distDir = path.join(pkgDir, 'dist');
const tscBin = path.join(rootDir, 'node_modules', '.bin', 'tsc');

fs.rmSync(distDir, { recursive: true, force: true });

execFileSync(tscBin, ['-p', path.join(pkgDir, 'tsconfig.esm.json')], { stdio: 'inherit' });
execFileSync(tscBin, ['-p', path.join(pkgDir, 'tsconfig.cjs.json')], { stdio: 'inherit' });

// Copy canonical manifest into dist so ESM and CJS work standalone regardless of cwd
const manifestSrc = path.join(rootDir, 'spec', 'registry-manifest.json');
for (const sub of ['esm', 'cjs']) {
  const targetDir = path.join(distDir, sub);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.copyFileSync(manifestSrc, path.join(targetDir, 'registry-manifest.json'));
}

// Mark dist/cjs as CommonJS and rename .js -> .cjs (recursively updating local requires)
const cjsDir = path.join(distDir, 'cjs');
fs.writeFileSync(path.join(cjsDir, 'package.json'), JSON.stringify({ type: 'commonjs' }, null, 2));
function collectJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectJs(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}
for (const full of collectJs(cjsDir)) {
  let content = fs.readFileSync(full, 'utf-8');
  content = content.replace(/require\("(\.{1,2}\/[^"]+)\.js"\)/g, 'require("$1.cjs")');
  fs.writeFileSync(full.replace(/\.js$/, '.cjs'), content);
  fs.rmSync(full);
}
fs.writeFileSync(
  path.join(distDir, 'esm', 'dir.js'),
  'import path from "node:path";\nimport { fileURLToPath } from "node:url";\nexport function getModuleDir() { return path.dirname(fileURLToPath(import.meta.url)); }\n',
);
fs.writeFileSync(
  path.join(cjsDir, 'dir.cjs'),
  '"use strict";\nObject.defineProperty(exports, "__esModule", { value: true });\nexports.getModuleDir = function () { return __dirname; };\n',
);

// Ensure CLI has executable permission
const cliPath = path.join(distDir, 'esm', 'cli.js');
if (fs.existsSync(cliPath)) {
  fs.chmodSync(cliPath, 0o755);
}
