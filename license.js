/* التحقق من مفتاح التفعيل، وربطه بالجهاز، وحساب الوقت الباقي.
   كل ده بيشتغل جوّه المتصفح من غير سيرفر. */
(function (root) {
  'use strict';

  var C = root.HAM_CONFIG || {};
  var HC = root.HamCrypto;

  /* مفتاح = 15 بايت = 24 حرف: 10 بايت بيانات + 5 بايت توقيع */
  var KEY_BYTES = 15;
  var PAYLOAD_BYTES = 10;
  var VERSION = 1;

  var SK_LICENSE = 'ham_test_license_v1';
  var SK_CANCELLED = 'ham_test_cancelled_v1';
  var SK_DEVICE = 'ham_test_device_id';
  var SK_SEEN = 'ham_test_last_seen';

  /* لو ساعة الجهاز رجعت لورا أكتر من كده، بنعتبره تغيير مقصود */
  var CLOCK_TOLERANCE = 10 * 60 * 1000;

  function read(k) {
    try { return window.localStorage.getItem(k); } catch (e) { return null; }
  }
  function write(k, v) {
    try {
      if (v === null) window.localStorage.removeItem(k);
      else window.localStorage.setItem(k, v);
    } catch (e) {}
  }

  function epochMs() {
    return Date.parse(C.KEY_EPOCH || '2026-01-01T00:00:00Z');
  }
  function secretBytes() {
    return HC.utf8(String(C.KEY_SECRET || ''));
  }

  function uuid() {
    var c = window.crypto || {};
    if (c.randomUUID) return c.randomUUID();
    var b = new Uint8Array(16);
    if (c.getRandomValues) c.getRandomValues(b);
    else for (var j = 0; j < 16; j++) b[j] = Math.floor(Math.random() * 256);
    var hex = '';
    for (var i = 0; i < 16; i++) hex += (b[i] + 0x100).toString(16).slice(1);
    return hex;
  }

  /* هوية الجهاز: رقم عشوائي بيتحفظ في المتصفح ده وبس */
  function deviceId() {
    var id = read(SK_DEVICE);
    if (!id) { id = uuid(); write(SK_DEVICE, id); }
    return id;
  }

  /* 3 بايت من بصمة الجهاز، هي اللي بتتربط بالمفتاح */
  function deviceHash() {
    return HC.sha256(HC.utf8('ham-dev-1|' + deviceId())).slice(0, 3);
  }

  /* الكود اللي المستخدم بيبعته مع التحويل: 5 حروف */
  function deviceCode() {
    return HC.b32encode(deviceHash());
  }

  /* المفاتيح اللي اتلغت على الجهاز ده */
  function cancelledList() {
    try {
      var raw = read(SK_CANCELLED);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  function isCancelled(key) {
    var k = formatKey(key);
    return cancelledList().indexOf(k) >= 0;
  }

  function cancel() {
    var rec = null;
    try { rec = JSON.parse(read(SK_LICENSE) || 'null'); } catch (e) { rec = null; }
    if (rec && rec.key) {
      var list = cancelledList();
      if (list.indexOf(rec.key) < 0) {
        list.push(rec.key);
        write(SK_CANCELLED, JSON.stringify(list));
      }
    }
    write(SK_LICENSE, null);
    write(SK_SEEN, null);
    return { ok: true, cancelledKey: rec ? rec.key : null };
  }

  function clean(input) {
    return String(input || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  }

  function formatKey(input) {
    var s = clean(input);
    return s.replace(/(.{4})(?=.)/g, '$1-');
  }

  function parse(input) {
    var bytes;
    try { bytes = HC.b32decode(input); } catch (e) { return { ok: false, reason: 'format' }; }
    if (bytes.length !== KEY_BYTES) return { ok: false, reason: 'format' };
    if (bytes[0] !== VERSION) return { ok: false, reason: 'format' };

    var payload = bytes.slice(0, PAYLOAD_BYTES);
    var tag = bytes.slice(PAYLOAD_BYTES, KEY_BYTES);
    var mac = HC.hmacSha256(secretBytes(), payload).slice(0, 5);
    if (!HC.equal(mac, tag)) return { ok: false, reason: 'signature' };

    var expMin = ((payload[1] << 24) | (payload[2] << 16) | (payload[3] << 8) | payload[4]) >>> 0;
    var kid = (payload[5] << 8) | payload[6];

    return {
      ok: true,
      expiresAt: epochMs() + expMin * 60000,
      kid: kid,
      dev: payload.slice(7, 10)
    };
  }

  function activate(input) {
    if (isCancelled(input)) return { ok: false, reason: 'cancelled' };
    var p = parse(input);
    if (!p.ok) return { ok: false, reason: p.reason };
    if (Date.now() >= p.expiresAt) return { ok: false, reason: 'expired', expiresAt: p.expiresAt };
    if (!HC.equal(p.dev, deviceHash())) return { ok: false, reason: 'device' };

    var rec = {
      key: formatKey(input),
      kid: p.kid,
      expiresAt: p.expiresAt,
      activatedAt: Date.now(),
      deviceCode: deviceCode()
    };
    write(SK_LICENSE, JSON.stringify(rec));
    write(SK_SEEN, String(Date.now()));
    return { ok: true, record: rec, expiresAt: p.expiresAt };
  }

  function current() {
    var raw = read(SK_LICENSE);
    if (!raw) return { ok: false, reason: 'none' };

    var rec;
    try { rec = JSON.parse(raw); } catch (e) { return { ok: false, reason: 'none' }; }
    if (!rec || !rec.expiresAt) return { ok: false, reason: 'none' };

    if (rec.deviceCode && rec.deviceCode !== deviceCode()) {
      return { ok: false, reason: 'device', record: rec };
    }

    var now = Date.now();
    var seen = Number(read(SK_SEEN) || 0);
    if (seen && now < seen - CLOCK_TOLERANCE) {
      return { ok: false, reason: 'clock', record: rec, expiresAt: rec.expiresAt };
    }
    write(SK_SEEN, String(now));

    if (now >= rec.expiresAt) {
      return { ok: false, reason: 'expired', record: rec, expiresAt: rec.expiresAt };
    }

    var msLeft = rec.expiresAt - now;
    return {
      ok: true,
      record: rec,
      expiresAt: rec.expiresAt,
      msLeft: msLeft,
      daysLeft: Math.max(0, Math.ceil(msLeft / 86400000))
    };
  }

  function clear() {
    write(SK_LICENSE, null);
  }

  root.HamLicense = {
    parse: parse,
    activate: activate,
    current: current,
    clear: clear,
    deviceCode: deviceCode,
    deviceId: deviceId,
    cancel: cancel,
    isCancelled: isCancelled,
    formatKey: formatKey,
    epochMs: epochMs
  };
})(typeof window !== 'undefined' ? window : globalThis);
