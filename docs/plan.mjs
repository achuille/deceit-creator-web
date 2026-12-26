const LIST = 'deceit-kit-list-v1';
const STORE = 'deceit-creator.tab.' + LIST;
const PREVIOUS = '2.0.0';
const LIMIT = 128 * 1024;
const FIELDS = ['game', 'name', 'family', 'pack'];
const labels = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const token = (value) =>
  String(value)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const validName = (x) =>
  typeof x === 'string' && x.length <= 200 && x.trim().length && !/[\x00-\x1f]/.test(x);
const key = (x) => JSON.stringify(FIELDS.map((k) => x[k]));
const sameKeys = (x, keys) =>
  x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.length &&
  keys.every((k) => Object.hasOwn(x, k));
const check = (condition, message = 'Catalog does not match the kit records.') => {
  if (!condition) throw Error(message);
};
const amount = (n, unit) => labels.format(n) + ' ' + unit + (n === 1 ? '' : 's');
const url = (name, version) =>
  'https://github.com/achuille/deceit-creator/releases/download/skin-kits-v' + version + '/' + name;
const kitName = (pack) => 'Kit-' + pack + '.zip';
const receiverName = (pack) => 'Receiver-' + pack + '.zip';
export const size = (bytes) => {
  if (bytes < 1000) return bytes + ' B';
  for (const [n, unit] of [
    [1e9, 'GB'],
    [1e6, 'MB'],
    [1e3, 'kB'],
  ])
    if (bytes >= n) return labels.format(bytes / n) + ' ' + unit;
};

export function catalog(source, reference = null) {
  const { version, models } = source;
  check(
    /^\d+\.\d+\.\d+$/.test(version) &&
      Array.isArray(models) &&
      models.length > 0 &&
      models.length <= 5000,
  );
  const items = [],
    byId = new Map(),
    byIdentity = new Map(),
    byPack = new Map(),
    components = new Set();
  const unique = (id) => {
    check(typeof id === 'string' && /^[a-z0-9_-]{1,128}$/.test(id) && !components.has(id));
    components.add(id);
  };
  for (const row of models) {
    const { id, game, name, family, pack, kitBytes, download, parts } = row;
    unique(id);
    check(
      validName(name) &&
        validName(family) &&
        ['D1', 'D2'].includes(game) &&
        /^(d1|d2)-(knives|pistols|special-weapons)-\d\d$/.test(pack),
    );
    check(
      pack.startsWith(game.toLowerCase() + '-') &&
        Number.isSafeInteger(kitBytes) &&
        kitBytes > 0 &&
        kitBytes <= 10e9,
    );
    check(download === url(kitName(pack), version) && Array.isArray(parts) && parts.length <= 100);
    if (byPack.has(pack)) check(byPack.get(pack).bytes === kitBytes);
    if (!byPack.has(pack))
      byPack.set(pack, { name: kitName(pack), pack, bytes: kitBytes, version, download });
    for (const part of parts) {
      unique(part.id);
      check(validName(part.label));
    }
    const item = {
      id,
      game,
      name,
      family,
      pack,
      extra: parts.length,
      partIds: parts.map((p) => p.id),
      text: token([id, game, name, family, pack, ...parts.flatMap((p) => [p.id, p.label])].join(' ')),
    };
    check(!byIdentity.has(key(item)));
    byIdentity.set(key(item), item);
    byId.set(id, item);
    items.push(item);
  }
  const files = [],
    receivers = new Map();
  if (reference) {
    check(
      reference.format === 'deceit-kit-verification-v1' &&
        reference.current === version &&
        reference.models?.length === items.length,
    );
    const remaining = new Set(byIdentity.keys());
    for (const model of reference.models) {
      check(remaining.delete(key(model)) && byIdentity.get(key(model)).extra === model.extra);
    }
    check(!remaining.size);
    const expected = new Map();
    for (const [pack, kit] of byPack) {
      expected.set(kit.name + '@' + version, { pack, current: true, kit });
      expected.set(kit.name + '@' + PREVIOUS, { pack, current: false });
      expected.set(receiverName(pack) + '@' + PREVIOUS, { pack, current: true, receiver: true });
    }
    const digests = new Set();
    for (const record of reference.files) {
      const { name, version, bytes, sha256 } = record;
      const descriptor = expected.get(name + '@' + version);
      check(
        descriptor &&
          Number.isSafeInteger(bytes) &&
          bytes > 0 &&
          bytes <= 10e9 &&
          typeof sha256 === 'string' &&
          /^[a-f0-9]{64}$/.test(sha256) &&
          !digests.has(sha256),
      );
      digests.add(sha256);
      expected.delete(name + '@' + version);
      const item = {
        name,
        version,
        bytes,
        sha256,
        download: url(name, version),
        pack: descriptor.pack,
        current: descriptor.current,
      };
      if (descriptor.kit) check(bytes === descriptor.kit.bytes);
      if (descriptor.receiver) receivers.set(item.pack, item);
      files.push(item);
    }
    check(!expected.size);
  }
  return { items, byId, byIdentity, byPack, files, receivers, version };
}

export function deserialize(data, raw) {
  const invalid = 'This list is invalid or belongs to a different kit release.';
  check(typeof raw === 'string' && raw.length <= LIMIT, invalid);
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    throw Error(invalid);
  }
  check(
    sameKeys(obj, ['format', 'version', 'models']) &&
      obj.format === LIST &&
      obj.version === data.version &&
      Array.isArray(obj.models) &&
      obj.models.length &&
      obj.models.length <= data.items.length,
    invalid,
  );
  const ids = new Set();
  for (const entry of obj.models) {
    check(sameKeys(entry, FIELDS), invalid);
    const item = data.byIdentity.get(key(entry));
    check(item && !ids.has(item.id), invalid);
    ids.add(item.id);
  }
  return ids;
}

export function serialize(data, selected) {
  const models = data.items
    .filter((row) => selected.has(row.id))
    .map(({ game, name, family, pack }) => ({ game, name, family, pack }));
  check(models.length === selected.size && selected.size > 0, 'Choose at least one model.');
  const raw = JSON.stringify({ format: LIST, version: data.version, models }, null, 2) + '\n';
  check(new TextEncoder().encode(raw).length <= LIMIT, 'This list is too large to save.');
  return raw;
}

export function filter(data, selected, { game = '', query = '', only = false } = {}) {
  const words = token(query).split(' ');
  return data.items.filter(
    (item) =>
      (!only || selected.has(item.id)) &&
      (!game || game === item.game) &&
      words.every((part) => item.text.includes(part)),
  );
}

export function plan(data, selected, windows, verified = new Set()) {
  const groups = new Map();
  let full = 0,
    remaining = 0,
    unverified = 0;
  for (const row of data.items) {
    if (!selected.has(row.id)) continue;
    const { pack } = row;
    if (!groups.has(pack)) {
      const kit = data.byPack.get(pack);
      const files = [kit];
      if (windows && data.receivers.has(pack)) files.push(data.receivers.get(pack));
      for (const file of files) {
        full += file.bytes;
        if (!verified.has(file.name)) {
          remaining += file.bytes;
          unverified++;
        }
      }
      groups.set(pack, { pack, files, models: [] });
    }
    groups.get(pack).models.push(row);
  }
  const sorted = [...groups.values()].sort((a, b) => a.pack.localeCompare(b.pack));
  return { groups: sorted, full, remaining, unverified };
}

export function identify(files, file, digest) {
  const candidates = files.filter((x) => x.bytes === file.size);
  if (!candidates.length) {
    const expected = files.find((x) => x.current && x.name === file.name);
    return {
      status: !expected
        ? 'Unknown size'
        : file.size < expected.bytes
          ? 'Incomplete download'
          : 'Size does not match',
    };
  }
  if (digest === undefined) return null;
  const match = candidates.find((x) => x.sha256 === digest);
  if (!match) return { status: 'Checksum does not match' };
  return { status: match.current ? 'Verified' : 'Older kit', record: match };
}

function checksum(code, file, signal, progress) {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    let worker,
      done = false;
    const finish = (err, result) => {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', cancel);
      worker?.terminate();
      URL.revokeObjectURL(src);
      if (err) reject(err);
      else resolve(result);
    };
    const cancel = () => finish(Error('Cancelled'));
    if (signal.aborted) {
      cancel();
      return;
    }
    signal.addEventListener('abort', cancel, { once: true });
    try {
      worker = new Worker(src);
      worker.onerror = () => finish(Error('Worker could not start'));
      worker.onmessageerror = () => finish(Error('Bad worker response'));
      // WebKit can fail to read File slices in a file:// blob worker.
      // Keep the handle on its own origin and transfer just one chunk per ACK.
      let sent = 0,
        lastPaint = 0;
      worker.onmessage = async ({ data }) => {
        if (done) return;
        try {
          if (data.sha256) {
            if (sent !== file.size || !/^[a-f0-9]{64}$/.test(data.sha256)) throw Error();
            finish(null, data.sha256);
            return;
          }
          if (data.received !== sent || sent >= file.size) throw Error();
          if (performance.now() - lastPaint > 75) {
            progress(sent);
            lastPaint = performance.now();
          }
          const end = Math.min(file.size, sent + 2 * 1024 * 1024);
          const block = await file.slice(sent, end).arrayBuffer();
          if (done) return;
          if (block.byteLength !== end - sent) throw Error();
          sent = end;
          worker.postMessage(block, [block]);
        } catch {
          finish(Error('Could not read the file'));
        }
      };
      worker.postMessage({ size: file.size });
    } catch (error) {
      finish(error);
    }
  });
}

const $ = (id) => document.getElementById(id);
function element(tag, cls = '', text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function ctrl(label, description, click, cls = '') {
  const button = element('button', cls, label);
  button.type = 'button';
  button.setAttribute('aria-label', description);
  button.addEventListener('click', click);
  return button;
}

function install(data, workerSource) {
  const local = Boolean(workerSource && data.files.length);
  let selected = new Set(),
    undo = null,
    only = false,
    page = 1,
    pending = 0,
    job = null;
  const reports = new Map(),
    pageSize = 24;
  let verified = new Set();
  const message = (text, old = null) => {
    undo = old;
    $('message').textContent = text;
    $('undo').hidden = !undo;
  };
  function store() {
    try {
      if (!selected.size) sessionStorage.removeItem(STORE);
      else sessionStorage.setItem(STORE, serialize(data, selected));
    } catch {
      $('temporary').hidden = false;
    }
  }
  function totals() {
    const { groups, full, remaining, unverified } = plan(data, selected, $('windows').checked, verified);
    $('remaining').textContent = size(remaining);
    $('remaining').title = labels.format(remaining) + ' bytes';
    $('amount').textContent =
      amount(selected.size, 'model') +
      ' · ' +
      amount(groups.length, 'kit') +
      (full && full !== remaining ? ' · ' + amount(unverified, 'file') + ' left' : '');
    if (!groups.length)
      $('note').textContent = 'Pick the models you want. Models in the same kit share one download.';
    else if (!remaining) $('note').textContent = 'All required ZIPs were verified in this tab.';
    else if (remaining !== full)
      $('note').textContent = size(full) + ' in total. The amount above excludes verified files.';
    else $('note').textContent = amount(unverified, 'file') + ' to download. Each pack is counted once.';
    $('save').disabled = $('clear').disabled = !selected.size;
    $('sign-in').hidden = !selected.size;
    $('jump').textContent = 'Downloads · ' + size(remaining) + ' ↓';
    const content = document.createDocumentFragment();
    for (const group of groups) {
      const block = element('li', 'pack');
      const title = element('h3', '', group.pack);
      const linkset = element('div', 'links');
      for (const file of group.files) {
        const checked = verified.has(file.name);
        const a = element('a', 'pack-link' + (checked ? ' verified' : ''));
        a.href = file.download;
        a.rel = 'noopener noreferrer';
        a.target = '_blank';
        a.title = file.name + ' · ' + labels.format(file.bytes) + ' bytes';
        a.setAttribute(
          'aria-label',
          (checked ? 'Verified in this tab. ' : '') +
            'Download ' +
            file.name +
            ', version ' +
            file.version +
            ', ' +
            size(file.bytes),
        );
        a.append(
          element('span', '', (file.name.startsWith('Kit-') ? 'Kit' : 'Receiver') + ' ' + file.version),
          element('span', '', checked ? '✓ Verified' : size(file.bytes) + ' ↗'),
        );
        linkset.append(a);
      }
      const remove = ctrl(
        'Remove',
        'Remove ' + group.pack,
        () => {
          const previous = new Set(selected);
          for (const model of group.models) selected.delete(model.id);
          message('Removed ' + group.pack + '.', previous);
          update();
          $('undo').focus();
        },
        'text',
      );
      const head = element('div', 'line');
      head.append(title, remove);
      const names = element('p', 'names', group.models.map((m) => m.name).join(' · '));
      block.append(head, names, linkset);
      content.append(block);
    }
    $('packs').replaceChildren(content);
    return new Set(groups.map((g) => g.pack));
  }
  function draw(focusIndex = -1) {
    const visible = filter(data, selected, { only, query: $('query').value, game: $('game').value });
    const total = Math.ceil(visible.length / pageSize);
    page = Math.max(1, Math.min(page, total));
    const rows = visible.slice((page - 1) * pageSize, page * pageSize);
    const packs = totals();
    $('count').textContent = amount(visible.length, 'model') + (only ? ' selected' : '');
    $('chosen').setAttribute('aria-pressed', String(only));
    $('chosen').textContent = only ? '✓ Selected only' : 'Selected only';
    $('pages').hidden = total < 2;
    $('previous').disabled = page === 1;
    $('next').disabled = page >= total;
    $('page').textContent = page + ' / ' + total;
    $('empty').hidden = Boolean(rows.length);
    $('empty-label').textContent =
      only && !selected.size ? 'Your list is empty.' : 'No models match these filters.';
    const list = document.createDocumentFragment();
    for (const [i, row] of rows.entries()) {
      const on = selected.has(row.id),
        included = packs.has(row.pack);
      const li = element('li');
      const b = ctrl(
        '',
        [row.name, row.game, row.family, row.pack].join(', '),
        () => {
          if (on) selected.delete(row.id);
          else selected.add(row.id);
          message('');
          update(i);
        },
        'choice',
      );
      b.dataset.id = row.id;
      b.setAttribute('aria-pressed', String(on));
      const name = element('span', 'identity');
      name.append(
        element('strong', '', row.name),
        element('small', '', row.family + (row.extra ? ' · ' + amount(row.extra, 'extra part') : '')),
      );
      const cost = on
        ? 'Selected'
        : verified.has(kitName(row.pack))
          ? 'Verified'
          : included
            ? 'No extra ZIP'
            : size(data.byPack.get(row.pack).bytes);
      const info = element('span', 'cost', cost);
      const icon = element('span', 'mark', on ? '✓' : '+');
      icon.setAttribute('aria-hidden', 'true');
      b.append(icon, element('span', 'game', row.game), name, info);
      b.title = row.pack + ' · ' + cost;
      li.append(b);
      list.append(li);
    }
    $('choices').replaceChildren(list);
    if (focusIndex >= 0) {
      const next = $('choices').children[Math.min(focusIndex, rows.length - 1)];
      (next?.firstChild || $('chosen')).focus({ preventScroll: true });
    }
  }
  function update(focusIndex = -1) {
    store();
    draw(focusIndex);
  }
  function reset() {
    $('query').value = '';
    $('game').value = '';
    only = false;
    page = 1;
    draw();
    $('query').focus();
  }
  function turn(delta) {
    page += delta;
    draw(0);
    $('catalog').scrollIntoView({ block: 'start' });
  }
  $('version').textContent = data.version;
  $('back').hidden = local;
  $('local').hidden = $('verify').hidden = $('include').hidden = $('jump-check').hidden = !local;
  $('init').hidden = true;
  $('workspace').hidden = false;
  $('open').disabled = false;
  try {
    const saved = sessionStorage.getItem(STORE);
    if (saved) selected = deserialize(data, saved);
  } catch {
    $('temporary').hidden = false;
  }
  function addRequested() {
    if (local) return;
    const params = new URLSearchParams(location.hash.slice(1));
    const adding = params.has('add');
    const id = adding ? params.get('add') : history.state?.preview;
    const part = adding ? params.get('part') : history.state?.part;
    if (!id) return;
    const row = data.byId.get(id);
    if (!row) {
      message('This model is outside the current catalog.');
      return;
    }
    const target = new URLSearchParams({ model: row.id });
    if (row.partIds.includes(part)) target.set('part', part);
    $('back').href = './#' + target;
    if (!adding) return;
    try {
      history.replaceState(
        { preview: row.id, part: target.get('part') },
        '',
        location.pathname + location.search,
      );
    } catch {
      /* The browser may keep the fragment. */
    }
    const on = selected.has(id);
    selected.add(id);
    message(row.name + (on ? ' is already on your list.' : ' added.'));
    store();
  }
  addRequested();
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    try {
      const saved = sessionStorage.getItem(STORE);
      selected = saved ? deserialize(data, saved) : new Set();
      message('');
    } catch {
      $('temporary').hidden = false;
    }
    draw();
  });
  $('query').oninput = $('game').onchange = () => {
    page = 1;
    draw();
  };
  $('chosen').onclick = () => {
    only = !only;
    page = 1;
    draw();
  };
  $('previous').onclick = () => turn(-1);
  $('next').onclick = () => turn(1);
  $('windows').onchange = () => totals();
  $('reset').onclick = reset;
  $('undo').onclick = () => {
    if (!undo) return;
    selected = undo;
    message('Restored the previous list.');
    update();
    $('query').focus();
  };
  $('clear').onclick = () => {
    pending++;
    const previous = selected;
    selected = new Set();
    only = false;
    message('List cleared.', previous);
    update();
    $('undo').focus();
  };
  $('save').onclick = () => {
    const text = serialize(data, selected);
    const href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = element('a');
    a.href = href;
    a.download = 'kit-list.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  };
  $('open').onclick = () => $('list-file').click();
  $('list-file').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const request = ++pending;
    try {
      check(file.size <= LIMIT);
      const ids = deserialize(
        data,
        new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
      );
      if (request !== pending) return;
      const previous = new Set(selected);
      for (const id of ids) selected.add(id);
      const added = selected.size - previous.size;
      message(
        added ? 'Added ' + amount(added, 'model') + '.' : 'These models were already selected.',
        added ? previous : null,
      );
      update();
    } catch {
      if (request === pending)
        message(
          'Could not add that list. Check the release and file format. Your selection is unchanged.',
          undo,
        );
    }
  };
  document.addEventListener('keydown', (e) => {
    if (
      e.key === '/' &&
      !e.isComposing &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.defaultPrevented &&
      e.target !== $('query')
    ) {
      e.preventDefault();
      $('query').focus();
      $('query').select();
    }
  });
  draw();
  if (!local) return;
  function renderReports() {
    verified = new Set([...reports.values()].filter((r) => r.record?.current).map((r) => r.record.name));
    $('findings').replaceChildren(
      ...Array.from(reports, ([name, result]) => {
        const li = element('li');
        li.append(
          element('div', 'filename', name),
          element('strong', result.record?.current ? 'good' : 'warning', result.status),
        );
        if (result.record)
          li.append(element('small', '', result.record.name + ' · ' + result.record.version));
        return li;
      }),
    );
    $('forget').hidden = !reports.size;
    draw();
  }
  function cancel() {
    job?.abort();
    job = null;
    $('busy').hidden = true;
    $('checked').textContent = 'Check cancelled. Previous results kept.';
  }
  async function start(files) {
    if (!files.length) return;
    if (job) cancel();
    const names = new Set(files.map((x) => x.name));
    if (names.size !== files.length || new Set([...names, ...reports.keys()]).size > 100) {
      $('checked').textContent =
        'Check up to 100 different file names. Choose duplicates separately or forget previous checks.';
      return;
    }
    const controller = (job = new AbortController());
    const staged = new Map();
    $('checked').textContent = 'Checking locally…';
    $('busy').hidden = false;
    for (const [i, file] of files.entries()) {
      $('reading').textContent = i + 1 + ' / ' + files.length + ' · ' + file.name;
      $('progress').value = 0;
      let match = identify(data.files, file);
      if (!match) {
        try {
          const digest = await checksum(workerSource, file, controller.signal, (n) => {
            if (controller === job) $('progress').value = n / file.size;
          });
          match = identify(data.files, file, digest);
        } catch {
          match = { status: 'Could not check this file' };
        }
      }
      if (controller !== job) return;
      staged.set(file.name, match);
    }
    for (const [name, match] of staged) reports.set(name, match);
    job = null;
    $('busy').hidden = true;
    renderReports();
    $('checked').textContent =
      amount(verified.size, 'current ZIP') +
      ' verified in this tab. Checking the same name replaces its result.';
  }
  $('pick').onclick = () => $('files').click();
  $('files').onchange = (e) => {
    const files = Array.from(e.target.files);
    e.target.value = '';
    start(files);
  };
  $('cancel').onclick = cancel;
  $('forget').onclick = () => {
    if (job) cancel();
    reports.clear();
    renderReports();
    $('checked').textContent = 'Results cleared.';
    $('pick').focus();
  };
  window.addEventListener('pagehide', () => {
    if (job) cancel();
  });
  for (const type of ['dragenter', 'dragover', 'drop'])
    document.addEventListener(type, (event) => {
      if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
      event.preventDefault();
      $('verify').classList.toggle('over', type !== 'drop');
      if (type === 'drop') {
        start(Array.from(event.dataTransfer.files));
        $('verify').focus();
      }
    });
  document.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) $('verify').classList.remove('over');
  });
}

async function start() {
  try {
    const edition = JSON.parse($('edition').textContent);
    if (edition) {
      install(catalog(edition.source, edition.reference), edition.worker);
      return;
    }
    const response = await fetch('./catalog.json', { credentials: 'omit' });
    check(response.ok);
    install(catalog(await response.json()), null);
  } catch {
    $('init').hidden = false;
    $('init').textContent =
      'Could not load a consistent catalog. Reload the page or use the latest offline file.';
    $('workspace').hidden = true;
  }
}
if (typeof document !== 'undefined') start();
