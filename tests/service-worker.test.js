const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const scope = 'https://celeritas7.github.io/Calender_app/';
const source = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const key = request => new URL(typeof request === 'string' ? request : request.url, scope).href;

function worker(names = []) {
  const handlers = {}, buckets = new Map(names.map(name => [name, new Map()]));
  const deleted = [], installed = [], calls = [];
  const w = { handlers, buckets, deleted, installed, calls, online: true, claims: 0, skipped: 0 };
  const caches = {
    keys: async () => [...buckets.keys()],
    delete: async name => { deleted.push(name); return buckets.delete(name); },
    open: async name => {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const bucket = buckets.get(name);
      return {
        addAll: async requests => {
          installed.push({ name, requests: [...requests] });
          if (w.installGate) await w.installGate;
          for (const request of requests) bucket.set(key(request), new Response('shell: ' + request));
        },
        put: async (request, response) => { bucket.set(key(request), response); }
      };
    },
    match: async request => {
      for (const bucket of buckets.values()) {
        const response = bucket.get(key(request));
        if (response) return response.clone();
      }
    }
  };
  const location = new URL('sw.js', scope);
  vm.runInNewContext(source, {
    self: { location, addEventListener: (name, handler) => { handlers[name] = handler; },
      skipWaiting: async () => { w.skipped++; }, clients: { claim: async () => { w.claims++; } } },
    location, caches, URL,
    fetch: async request => { calls.push(key(request)); if (!w.online) throw Error('offline'); return new Response('network: ' + key(request)); }
  }, { filename: 'sw.js' });
  w.lifecycle = name => { let pending; handlers[name]({ waitUntil: promise => { pending = promise; } }); return pending; };
  w.fetch = request => { let pending; handlers.fetch({ request, respondWith: promise => { pending = promise; } }); return pending; };
  return w;
}

test('worker activation retires only Calendar caches and preserves current and other-app contents', async () => {
  const retained = ['mycal-v7', 'roadmap-offline-pack', 'sukkiri-snapshots', 'akatsuki-assets', 'mycal', 'other-mycal-v6'];
  const w = worker(['mycal-v5', 'mycal-v6', ...retained]);
  for (const name of retained) w.buckets.get(name).set(key('./saved-' + name), new Response('Keep 日本語 ' + name));
  await w.lifecycle('activate');
  assert.deepEqual(w.deleted, ['mycal-v5', 'mycal-v6']);
  assert.deepEqual([...w.buckets.keys()], retained);
  for (const name of retained) assert.equal(await w.buckets.get(name).get(key('./saved-' + name)).clone().text(), 'Keep 日本語 ' + name);
  assert.equal(w.claims, 1);
  await w.lifecycle('activate');
  assert.deepEqual(w.deleted, ['mycal-v5', 'mycal-v6']);
});

test('worker install keeps the current shell and waits for precaching before skipWaiting', async () => {
  const w = worker(); let release;
  w.installGate = new Promise(resolve => { release = resolve; });
  const flight = w.lifecycle('install'); await Promise.resolve();
  assert.equal(w.skipped, 0);
  assert.equal(w.installed[0].name, 'mycal-v7');
  const shell = w.installed[0].requests;
  assert.ok(shell.includes('./index.html') && shell.includes('./js/app.js'));
  for (const file of shell) assert.ok(fs.existsSync(path.join(root, file === './' ? 'index.html' : file)), 'Missing shell asset: ' + file);
  release(); await flight;
  assert.equal(w.skipped, 1);
  assert.equal(w.buckets.get('mycal-v7').size, shell.length);
  assert.deepEqual(Object.keys(w.handlers).sort(), ['activate', 'fetch', 'install']);
});

test('worker still refreshes the current cache online and serves its assets and shell offline', async () => {
  const w = worker(); await w.lifecycle('install'); await w.lifecycle('activate');
  const request = { method: 'GET', url: new URL('css/styles.css', scope).href, mode: 'same-origin' };
  assert.equal(await (await w.fetch(request)).text(), 'network: ' + request.url);
  w.online = false;
  assert.equal(await (await w.fetch(request)).text(), 'network: ' + request.url);
  const navigation = { method: 'GET', url: new URL('unavailable-page', scope).href, mode: 'navigate' };
  assert.equal(await (await w.fetch(navigation)).text(), 'shell: ./index.html');
  assert.deepEqual([...w.buckets.keys()], ['mycal-v7']);
});

test('worker does not intercept writes or unrelated API requests', () => {
  const w = worker();
  assert.equal(w.fetch({ method: 'POST', url: new URL('index.html', scope).href }), undefined);
  assert.equal(w.fetch({ method: 'GET', url: 'https://fixture.supabase.co/rest/v1/calendar_app_entries' }), undefined);
  assert.deepEqual(w.calls, []);
  assert.equal(w.buckets.size, 0);
});
