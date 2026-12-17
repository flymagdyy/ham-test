/* الحلقات اللي بتتنزّل بعد تثبيت الأبلكيشن.
   بيقرا ملف episodes.json من الموقع، ينزّل اللي ناقص (الحكاية والغلاف والصوت)
   ويحفظه في تخزين الأبلكيشن نفسه، فالحلقة بتشتغل بعد كده من غير إنترنت.
   مفيش أي تحميل بيحصل قبل ما المفتاح يفتح. */
(function (root) {
  'use strict';

  var C = root.HAM_CONFIG || {};
  var DB_NAME = 'ham_episodes';
  var DB_VER = 1;
  var MANIFEST = C.EPISODES_MANIFEST || '';
  var dbPromise = null;
  var urls = {};        // id -> {cover, audio}
  var cache = null;     // last manifest read from storage

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = root.indexedDB && root.indexedDB.open(DB_NAME, DB_VER);
      if (!req) { reject(new Error('no indexeddb')); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('db error')); };
    });
    return dbPromise;
  }

  function tx(store, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(store, mode);
        var s = t.objectStore(store);
        var out;
        Promise.resolve(fn(s)).then(function (v) { out = v; }, reject);
        t.oncomplete = function () { resolve(out); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error); };
      });
    });
  }

  function get(store, key) {
    return tx(store, 'readonly', function (s) {
      return new Promise(function (resolve, reject) {
        var r = s.get(key);
        r.onsuccess = function () { resolve(r.result); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }

  function put(store, key, value) {
    return tx(store, 'readwrite', function (s) {
      return new Promise(function (resolve, reject) {
        var r = s.put(value, key);
        r.onsuccess = function () { resolve(r.result); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }

  function fetchBlob(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error(url + ' ' + res.status);
      return res.blob();
    });
  }

  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error(url + ' ' + res.status);
      return res.json();
    });
  }

  function fileKey(id, name) { return id + '/' + name; }

  function baseName(url) {
    var s = String(url || '').split('?')[0].split('#')[0];
    var parts = s.split('/');
    return parts[parts.length - 1] || 'file';
  }

  function blobUrl(id, kind, blob) {
    urls[id] = urls[id] || {};
    if (!urls[id][kind]) urls[id][kind] = URL.createObjectURL(blob);
    return urls[id][kind];
  }

  /* يحوّل مدخل المانيفست لحكاية زي حكايات الموقع، بمسارات محلية */
  function decorate(entry) {
    var story = entry.storyData || {};
    return {
      id: entry.id,
      title: entry.title || story.title || entry.id,
      subtitle: entry.subtitle || story.subtitle || '',
      kicker: story.kicker || '',
      excerpt: story.excerpt || '',
      narrator: story.narrator || '',
      stations: story.stations || [],
      remote: true,
      cover: urls[entry.id] && urls[entry.id].cover,
      coverTall: urls[entry.id] && urls[entry.id].coverTall,
      audio: urls[entry.id] && urls[entry.id].audio,
      duration: entry.duration || (story.media && story.media.audio && story.media.audio.duration) || 0
    };
  }

  /* حجم الملف على الموقع، عشان نعرف إذا اتغيّر من غير ما ننزّله كله */
  function remoteSize(url) {
    return fetch(url, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
      var n = r.headers.get('content-length');
      return n ? Number(n) : null;
    }).catch(function () { return null; });
  }

  function sigOf(entry) { return JSON.stringify(entry); }

  function haveAll(id) {
    return Promise.all(['story.json', 'cover', 'audio'].map(function (name) {
      return get('files', fileKey(id, name)).then(function (b) { return !!b; });
    })).then(function (f) { return f[0] && f[1] && f[2]; });
  }

  /* بينزّل الملف لو ناقص أو لو حجمه على الموقع اتغيّر (يعني اتبدّل) */
  function ensureFile(id, name, url) {
    if (!url) return Promise.resolve(false);
    return get('files', fileKey(id, name)).then(function (have) {
      if (!have) {
        return fetchBlob(url).then(function (blob) { return put('files', fileKey(id, name), blob); }).then(function () { return true; });
      }
      return remoteSize(url).then(function (size) {
        if (size == null || size === have.size) return false;
        return fetchBlob(url).then(function (blob) { return put('files', fileKey(id, name), blob); }).then(function () { return true; });
      });
    });
  }

  /* ملف الحكاية (فيه المحطات) بيتنزّل دايمًا لما المانيفست يتغيّر */
  function syncOne(entry) {
    var id = entry.id;
    var sig = sigOf(entry);
    return Promise.all([get('kv', 'sig:' + id), haveAll(id)]).then(function (r) {
      var unchanged = (r[0] === sig) && r[1];
      if (unchanged) return null;
      var storyUrl = entry.story || entry.stations || entry.storyUrl;
      var audioUrl = entry.audio || entry.audioUrl;
      return Promise.all([
        ensureFile(id, 'audio', audioUrl),
        ensureFile(id, 'cover', entry.cover),
        ensureFile(id, 'coverTall', entry.coverTall),
        fetchBlob(storyUrl).then(function (blob) { return put('files', fileKey(id, 'story.json'), blob); })
      ]).then(function () { return put('kv', 'sig:' + id, sig); });
    });
  }

  function readManifest() {
    if (cache) return Promise.resolve(cache);
    return get('kv', 'manifest').then(function (m) {
      cache = m || null;
      return cache;
    });
  }

  function buildList(manifest) {
    if (!manifest || !manifest.stories) return Promise.resolve([]);
    var out = [];
    return manifest.stories.reduce(function (p, entry) {
      return p.then(function () {
        return Promise.all([
          get('files', fileKey(entry.id, 'story.json')),
          get('files', fileKey(entry.id, 'cover')),
          get('files', fileKey(entry.id, 'coverTall')),
          get('files', fileKey(entry.id, 'audio'))
        ]).then(function (f) {
          if (!f[3]) return null;
          return Promise.all([
            f[0] ? f[0].text().then(function (t) { return JSON.parse(t); }) : Promise.resolve({}),
            null, null, null
          ]).then(function (r) {
            var story = decorate({
              id: entry.id,
              title: entry.title,
              subtitle: entry.subtitle,
              duration: entry.duration,
              storyData: r[0]
            });
            if (f[1]) story.cover = blobUrl(entry.id, 'cover', f[1]);
            if (f[2]) story.coverTall = blobUrl(entry.id, 'coverTall', f[2]);
            story.audio = blobUrl(entry.id, 'audio', f[3]);
            out.push(story);
            return null;
          });
        });
      });
    }, Promise.resolve()).then(function () { return out; });
  }

  /* المزامنة: بتتنادى بعد ما القفل يفتح وبس */
  function sync() {
    if (!MANIFEST) return Promise.resolve({ skipped: 'no-manifest' });
    if (!root.navigator || !root.navigator.onLine) return Promise.resolve({ skipped: 'offline' });
    if (root.HamLock && !root.HamLock.active()) return Promise.resolve({ skipped: 'locked' });

    return fetchJson(MANIFEST).then(function (remote) {
      return readManifest().then(function (local) {
        if (local && Number(remote.version) === Number(local.version)) {
          return { skipped: 'same', version: local.version };
        }
        return remote.stories.reduce(function (p, entry) {
          return p.then(function () { return syncOne(entry); });
        }, Promise.resolve()).then(function () {
          return put('kv', 'manifest', remote);
        }).then(function () {
          cache = remote;
          return { version: remote.version, count: remote.stories.length };
        });
      });
    }).catch(function (err) {
      return { error: String(err && err.message || err) };
    });
  }

  function list() {
    return readManifest().then(buildList);
  }

  function story(id) {
    return readManifest().then(function (m) {
      var entry = m && m.stories ? m.stories.filter(function (s) { return s.id === id; })[0] : null;
      if (!entry) return null;
      return buildList({ stories: [entry] }).then(function (l) { return l[0] || null; });
    });
  }

  root.HamEpisodes = {
    sync: sync,
    list: list,
    story: story,
    manifestUrl: MANIFEST
  };
})(typeof window !== 'undefined' ? window : globalThis);
