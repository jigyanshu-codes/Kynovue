const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'public');
const DIST = path.join(ROOT, 'dist');

function rmDir(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

function minifyCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s*([{}:;,>+~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .replace(/\s+/g, ' ')
    .trim();
}

function minifyJsSafe(js) {
  // Strip full-line comments and collapse blank lines while preserving regex/strings/template literals
  return js
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('//')) return '';
      return trimmed;
    })
    .filter(Boolean)
    .join('\n');
}

function copyAndOptimize(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyAndOptimize(s, d);
    } else if (entry.name.endsWith('.css')) {
      fs.writeFileSync(d, minifyCss(fs.readFileSync(s, 'utf8')));
    } else if (entry.name.endsWith('.js')) {
      fs.writeFileSync(d, minifyJsSafe(fs.readFileSync(s, 'utf8')));
    } else if (entry.name.endsWith('.html')) {
      const html = fs.readFileSync(s, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/\n\s+/g, '\n');
      fs.writeFileSync(d, html);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

rmDir(DIST);
copyAndOptimize(SRC, DIST);
console.log('Built production bundle -> dist/');
