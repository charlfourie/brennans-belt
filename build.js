// Bundles the observer into one self-contained HTML file: dist/brennans-belt.html
// (open it straight from disk, or drop it on any static host).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const order = ['core/rng.js', 'core/names.js', 'core/station.js', 'core/ai.js', 'core/sim.js', 'observer/ui.js'];
const js = order.map((f) => `// ---- ${f} ----\n` + readFileSync(f, 'utf8')
  .replace(/^import .*;$/gm, '')
  .replace(/^export (?=(function|const|class|let) )/gm, '')).join('\n');

const html = readFileSync('observer/index.html', 'utf8')
  .replace('<script type="module" src="./ui.js"></script>', () => `<script type="module">\n${js}\n</script>`);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/brennans-belt.html', html);
console.log(`dist/brennans-belt.html written (${(html.length / 1024).toFixed(1)} KB)`);
