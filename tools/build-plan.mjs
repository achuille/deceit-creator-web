import { readFileSync as file, writeFileSync as write, realpathSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { join, dirname, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { catalog } from '../docs/plan.mjs';

const { values } = parseArgs({
  options: {
    manifest: { type: 'string' },
    output: { type: 'string' },
    'hash-wasm': { type: 'string' },
    check: { type: 'boolean' },
  },
});
if (!values.manifest || !values.output || !values['hash-wasm'])
  throw Error('Use --manifest, --hash-wasm and --output for a local file outside docs.');
const repo = realpathSync(new URL('../', import.meta.url));
const dir = realpathSync(dirname(resolve(values.output)));
if (dir === repo || dir.startsWith(repo + sep))
  throw Error('Choose a private destination outside the repository.');
const read = (x) => file(x, 'utf8');
const lib = (name) => read(join(values['hash-wasm'], name));
const source = JSON.parse(read(new URL('../docs/catalog.json', import.meta.url)));
const reference = JSON.parse(read(values.manifest));
const data = catalog(source, reference);
const pin = (name, expected) => {
  const text = lib(name);
  if (createHash('sha256').update(text).digest('hex') !== expected)
    throw Error('Expected hash-wasm 4.12.0, unchanged.');
  return text;
};
const hashing = pin(
  'dist/sha256.umd.min.js',
  'ed7f5896b41aba98909ab143264c5b2ae5c81abf2e47f08dd2d1c0d02ce623de',
);
const license = pin('LICENSE', 'c14dea172f72f2714284a0ac2ab1b00b5352a01409d58255a46227ffc541debd');
const worker = hashing + '\n' + read(new URL('./hash-worker.js', import.meta.url));
const content = (name) => read(new URL('../docs/plan.' + name, import.meta.url));
const js = content('mjs'),
  css = content('css');
if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw Error('Unexpected raw HTML in source.');
const minimal = {
  version: source.version,
  models: source.models.map(({ id, name, game, family, pack, kitBytes, download, parts }) => ({
    id,
    name,
    game,
    family,
    pack,
    kitBytes,
    download,
    parts: parts.map(({ id, label }) => ({ id, label })),
  })),
};
const safe = {
  format: reference.format,
  current: reference.current,
  files: reference.files.map(({ name, version, bytes, sha256 }) => ({ name, version, bytes, sha256 })),
  models: reference.models.map(({ game, name, family, pack, extra }) => ({
    game,
    name,
    family,
    pack,
    extra,
  })),
};
const seed = JSON.stringify({ source: minimal, reference: safe, worker, license }).replaceAll(
  '<',
  '\\u003c',
);
const output = content('html')
  .replace(
    "script-src 'self'; style-src 'self'; connect-src 'self'",
    "script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src 'none'; worker-src blob:",
  )
  .replace('<link rel="stylesheet" href="./plan.css">', () => '<style>' + css + '</style>')
  .replace('<a id="back" href="./">', '<a id="back" hidden>')
  .replace('id="edition">null</script>', () => 'id="edition">' + seed + '</script>')
  .replace(
    '<script type="module" src="./plan.mjs"></script>',
    () => '<script type="module">' + js + '</script>',
  );
if (!output.includes("connect-src 'none'") || output.includes('src="./plan.') || !output.includes(seed))
  throw Error('Could not embed the offline application.');
if (values.check) {
  if (read(values.output) !== output) throw Error('Outdated local file.');
} else write(values.output, output, { mode: 0o600, flag: 'wx' });
console.log(
  data.items.length,
  'models',
  data.files.length,
  'file identities',
  Buffer.byteLength(output),
  'HTML bytes',
);
