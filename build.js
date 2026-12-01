// Bundles the observer into one self-contained HTML file: dist/brennans-belt.html
// (open it straight from disk, or drop it on any static host).
// Each module becomes a function scope; imports become lookups on the bundle.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const order = ['core/rules.js', 'core/rng.js', 'core/names.js', 'core/station.js', 'core/ai.js', 'core/policy.js', 'core/sim.js', 'core/coarse.js', 'observer/ui.js'];
const key = (p) => p.split('/').pop().replace(/\.js$/, '');

let js = 'const __m = {};\n';
for (const f of order) {
  let src;
  try { src = readFileSync(f, 'utf8'); } catch { continue; }
  const names = [];
  src = src
    .replace(/^import \* as (\w+) from '([^']+)';$/gm, (_, n, p) => `const ${n} = __m['${key(p)}'];`)
    .replace(/^import \{([^}]+)\} from '([^']+)';$/gm, (_, list, p) => `const {${list.replace(/(\w+) as (\w+)/g, '$1: $2')}} = __m['${key(p)}'];`)
    .replace(/^export (function|const|class|let) (\w+)/gm, (_, kw, n) => { names.push(n); return `${kw} ${n}`; });
  js += `// ---- ${f} ----\n__m['${key(f)}'] = (() => {\n${src}\nreturn { ${names.join(', ')} };\n})();\n`;
}

const html = readFileSync('observer/index.html', 'utf8')
  .replace('<script type="module" src="./ui.js"></script>', () => `<script type="module">\n${js}\n</script>`);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/brennans-belt.html', html);
console.log(`dist/brennans-belt.html written (${(html.length / 1024).toFixed(1)} KB)`);
