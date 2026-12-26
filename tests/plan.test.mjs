import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { catalog, serialize, deserialize, filter, plan, identify, size } from '../docs/plan.mjs';

const source = JSON.parse(readFileSync(new URL('../docs/catalog.json', import.meta.url)));
const data = catalog(source);
const ids = (rows) => new Set(rows.map((r) => r.id));
const sha = (name) => createHash('sha256').update(name).digest('hex');
const metadata = () => {
  const files = [];
  for (const [pack, kit] of data.byPack) {
    for (const [name, version, bytes] of [
      [kit.name, data.version, kit.bytes],
      [kit.name, '2.0.0', kit.bytes - 1],
      ['Receiver-' + pack + '.zip', '2.0.0', 10101],
    ]) {
      files.push({ name, version, bytes, sha256: sha(name + version) });
    }
  }
  return {
    format: 'deceit-kit-verification-v1',
    current: source.version,
    files,
    models: data.items.map(({ game, name, family, pack, extra }) => ({
      game,
      name,
      family,
      pack,
      extra,
    })),
  };
};
test('catalog binds the right pack and counts component parts once', () => {
  assert.equal(data.items.length, 186);
  assert.equal(
    data.items.reduce((s, x) => s + x.extra, 0),
    37,
  );
  assert.equal(data.byPack.size, 9);
  assert.equal(plan(data, ids(data.items), false).full, 10838364960);
  const rows = filter(data, new Set(), { query: 'arcane magazinemesh' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Arcane');
  assert.equal(rows[0].extra, 1);
});
test('kit size labels use decimal units for the published byte counts', () => {
  assert.deepEqual([0, 999, 1000, 1234567, 1505654300].map(size), [
    '0 B',
    '999 B',
    '1 kB',
    '1.23 MB',
    '1.51 GB',
  ]);
});
test('five shared names each keep two distinct pack identities', () => {
  for (const name of ['Bone', 'Candy Cane', 'Chocolate', 'Founders', 'Rubber']) {
    const rows = data.items.filter((x) => x.name === name);
    assert.equal(rows.length, 2);
    assert.equal(plan(data, ids(rows), false).groups.length, 2);
    assert.deepEqual(deserialize(data, serialize(data, ids(rows))), ids(rows));
  }
});
test('a search intersects words, game and selection without changing the list', () => {
  const rows = filter(data, new Set(), { query: 'CÀNDY cane PISTOL', game: 'D1' });
  assert.equal(rows.length, 1);
  const selected = ids(rows);
  assert.equal(filter(data, selected, { game: 'D2', only: true }).length, 0);
  assert.equal(filter(data, selected, { only: true }).length, 1);
  assert.equal(selected.size, 1);
});
test('extra models on the same pack do not add downloads or bytes', () => {
  for (const [pack, record] of data.byPack) {
    const models = data.items.filter((x) => x.pack === pack);
    const a = plan(data, ids(models.slice(0, 1)), true);
    const b = plan(data, ids(models), true);
    assert.equal(a.full, b.full);
    assert.equal(b.full, record.bytes);
    assert.equal(b.groups.length, 1);
    assert.equal(b.unverified, 1);
    assert.equal(b.groups[0].models.length, models.length);
  }
});
test('every release combination preserves verified files and receiver pairing', () => {
  const local = catalog(source, metadata());
  const packs = [...local.byPack.keys()];
  for (let mask = 0; mask < 2 ** packs.length; mask++) {
    const chosen = packs.filter((_, i) => mask & (1 << i));
    const models = ids(local.items.filter((x) => chosen.includes(x.pack)));
    const kits = new Set(chosen.map((pack) => 'Kit-' + pack + '.zip'));
    const desktop = plan(local, models, true, kits);
    assert.equal(desktop.groups.length, chosen.length);
    assert.equal(desktop.unverified, chosen.length);
    assert.equal(desktop.remaining, chosen.length * 10101);
    assert.ok(
      desktop.groups.every((x) => x.files.length === 2 && x.files.every((f) => f.pack === x.pack)),
    );
    assert.equal(plan(local, models, false, kits).remaining, 0);
  }
});
test('portable lists contain model identities only and are stable in catalog order', () => {
  const normal = ids(data.items);
  const reverse = ids(data.items.toReversed());
  const text = serialize(data, reverse);
  assert.equal(text, serialize(data, normal));
  assert.deepEqual(deserialize(data, text), normal);
  assert.doesNotMatch(text, /https?:|\.zip|\.jpg|sha256|\/home\/|sessionStorage/);
  assert.equal(JSON.parse(text).models.length, 186);
});
test('bad lists cannot supply a URL or override a pack', () => {
  const raw = serialize(data, ids(data.items.slice(0, 2)));
  const changed = (fn) => {
    const obj = JSON.parse(raw);
    fn(obj);
    return JSON.stringify(obj);
  };
  for (const text of [
    'null',
    'junk',
    ' '.repeat(130000),
    changed((x) => (x.extra = true)),
    changed((x) => (x.format = 'older')),
    changed((x) => (x.version = '2.0.0')),
    changed((x) => (x.models = [])),
    changed((x) => x.models.push(x.models[0])),
    changed((x) => (x.models[0].download = 'https://invalid.invalid')),
    changed((x) => (x.models[0].name = ['Antler'])),
    changed((x) => (x.models[0].pack = 'd1-pistols-02')),
    changed((x) => (x.models[0] = null)),
  ]) {
    assert.throws(() => deserialize(data, text));
  }
});
test('public catalog checks links and identity collisions before showing a download', () => {
  for (const edit of [
    (m) => (m[0].download = 'https://d1.invalid'),
    (m) => m[0].kitBytes++,
    (m) => (m[1].id = m[0].id),
    (m) => (m[1].name = m[0].name),
    (m) => (m[0].pack = '../escape'),
    (m) => (m[0].kitBytes = -1),
    (m) => (m[2].parts[0].id = m[0].id),
    (m) => (m[0].game = 'D2'),
    (m) => (m[0].name = ''),
  ]) {
    const copy = structuredClone(source);
    edit(copy.models);
    assert.throws(() => catalog(copy));
  }
});
test('private manifest must match each model, kit, receiver and old kit exactly once', () => {
  for (const edit of [
    (m) => m.models.pop(),
    (m) => (m.models[1].name = m.models[0].name),
    (m) => (m.models[0].extra = 9),
    (m) => (m.current = '1.0'),
    (m) => m.files.pop(),
    (m) => m.files[0].bytes++,
    (m) => (m.files[0].sha256 = 'unverified'),
    (m) => (m.files[2].sha256 = m.files[1].sha256),
    (m) => (m.files[0].name = 'other.zip'),
    (m) => (m.files[1].bytes = 0),
    (m) => m.files.push(m.files[0]),
  ]) {
    const ref = metadata();
    edit(ref);
    assert.throws(() => catalog(source, ref));
  }
});
test('size alone never validates a ZIP and a renamed archive keeps its real identity', () => {
  const { files } = catalog(source, metadata());
  const [kit, old, receiver] = files;
  const mimic = (row, name) => ({ name: name ?? row.name, size: row.bytes });
  assert.equal(identify(files, mimic(kit)), null);
  assert.equal(identify(files, mimic(kit), old.sha256).status, 'Checksum does not match');
  assert.equal(identify(files, mimic(old), old.sha256).status, 'Older kit');
  assert.equal(identify(files, mimic(receiver), receiver.sha256).status, 'Verified');
  assert.equal(identify(files, mimic(kit, 'renamed.zip'), kit.sha256).record.name, kit.name);
  assert.equal(identify(files, { size: 1, name: kit.name }).status, 'Incomplete download');
  assert.equal(identify(files, { size: 0, name: 'other' }).status, 'Unknown size');
});
