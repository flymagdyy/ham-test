/* صفحة الإدارة: توليد مفاتيح موقّعة، وعرض المفاتيح الصادرة وحالتها. */
(function () {
  'use strict';

  var C = window.HAM_CONFIG;
  var HC = window.HamCrypto;
  var HL = window.HamLicense;

  var SK_SESSION = 'ham_test_admin_session';
  var SK_KEYS = 'ham_test_admin_keys_v1';

  var DURATIONS = [
    { label: '30 يومًا (الخطة)', minutes: 30 * 24 * 60 },
    { label: '7 أيام', minutes: 7 * 24 * 60 },
    { label: 'يوم واحد', minutes: 24 * 60 },
    { label: 'تجربة: 10 دقائق', minutes: 10 },
    { label: 'تجربة: دقيقتان', minutes: 2 },
    { label: 'تجربة: دقيقة واحدة', minutes: 1 }
  ];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function write(k, v) {
    try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {}
  }

  function arDate(ms) {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
        day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
      }).format(new Date(ms));
    } catch (e) { return new Date(ms).toLocaleString(); }
  }

  /* التاريخ: قريب = بالوقت، بعيد = باليوم بس */
  function shortDate(ms, msLeft) {
    try {
      if (msLeft < 2 * 86400000) {
        return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
          day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
        }).format(new Date(ms));
      }
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
        day: 'numeric', month: 'short', year: 'numeric'
      }).format(new Date(ms));
    } catch (e) { return new Date(ms).toLocaleDateString(); }
  }

  function remaining(msLeft) {
    if (msLeft <= 0) return '—';
    var mins = Math.ceil(msLeft / 60000);
    if (mins < 60) return mins + ' دقيقة';
    var hours = Math.ceil(mins / 60);
    if (hours < 48) return hours + ' ساعة';
    return Math.ceil(hours / 24) + ' يوم';
  }

  /* ---------- توليد المفتاح ---------- */

  function sign(devCode, minutes) {
    var dev = HC.b32decode(devCode);
    if (dev.length < 3) throw new Error('bad device code');

    var expMin = Math.floor(Date.now() / 60000) + Math.round(minutes) -
                 Math.round(HL.epochMs() / 60000);
    if (expMin < 0) expMin = 0;

    var kid = Math.floor(Math.random() * 65536);
    var payload = new Uint8Array(10);
    payload[0] = 1;
    payload[1] = (expMin >>> 24) & 255;
    payload[2] = (expMin >>> 16) & 255;
    payload[3] = (expMin >>> 8) & 255;
    payload[4] = expMin & 255;
    payload[5] = (kid >>> 8) & 255;
    payload[6] = kid & 255;
    payload[7] = dev[0];
    payload[8] = dev[1];
    payload[9] = dev[2];

    var tag = HC.hmacSha256(HC.utf8(C.KEY_SECRET), payload).slice(0, 5);
    return HC.b32encode(HC.concat(payload, tag));
  }

  /* ---------- قائمة المفاتيح ---------- */

  function loadKeys() {
    try { return JSON.parse(read(SK_KEYS) || '[]'); } catch (e) { return []; }
  }
  function saveKeys(list) { write(SK_KEYS, JSON.stringify(list)); }

  function renderTable() {
    var box = document.getElementById('admTable');
    if (!box) return;
    box.textContent = '';

    var list = loadKeys();
    if (!list.length) {
      box.appendChild(el('p', 'adm-empty', 'لسه مفيش مفاتيح. أول مفتاح تطلعه هيظهر هنا.'));
      return;
    }

    var table = el('table', 'adm-table');
    var thead = el('thead');
    var hr = el('tr');
    ['المفتاح', 'انتهاء', 'الحالة', 'الباقي'].forEach(function (h) {
      hr.appendChild(el('th', null, h));
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el('tbody');
    list.slice().reverse().forEach(function (rec) {
      var tr = el('tr');
      var msLeft = rec.expiresAt - Date.now();
      var active = msLeft > 0;

      var keyCell = el('td', 'adm-key');
      var code = el('code', null, rec.key);
      code.dir = 'ltr';
      keyCell.appendChild(code);
      var devLine = el('span', 'adm-devline', 'جهاز ' + rec.deviceCode);
      devLine.dir = 'rtl';
      keyCell.appendChild(devLine);
      tr.appendChild(keyCell);

      tr.appendChild(el('td', 'adm-date', shortDate(rec.expiresAt, msLeft)));

      var st = el('td');
      var badge = el('span', 'adm-badge' + (active ? ' is-on' : ' is-off'), active ? 'نشط' : 'منتهي');
      st.appendChild(badge);
      tr.appendChild(st);

      tr.appendChild(el('td', 'adm-left', active ? remaining(msLeft) : '—'));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    var scroller = el('div', 'adm-scroll');
    scroller.appendChild(table);
    box.appendChild(scroller);
  }

  /* ---------- الواجهة ---------- */

  function boot() {
    var gate = document.getElementById('admGate');
    var panel = document.getElementById('admPanel');
    if (read(SK_SESSION) === 'ok') {
      gate.hidden = true;
      panel.hidden = false;
      start();
    } else {
      gate.hidden = false;
      panel.hidden = true;
      var input = document.getElementById('admPass');
      if (input) input.focus();
    }
  }

  function start() {
    var sel = document.getElementById('admDuration');
    sel.textContent = '';
    DURATIONS.forEach(function (d, i) {
      var o = el('option', null, d.label);
      o.value = String(i);
      sel.appendChild(o);
    });

    renderTable();

    document.getElementById('admMake').addEventListener('click', function () {
      var err = document.getElementById('admErr');
      var out = document.getElementById('admOut');
      err.hidden = true;
      out.hidden = true;

      var devCode = String(document.getElementById('admDev').value || '').toUpperCase()
        .replace(/[^0-9A-Z]/g, '');
      if (devCode.length !== 5) {
        err.textContent = 'كود الجهاز لازم يكون 5 حروف. هتلاقيه تحت شاشة القفل في التطبيق.';
        err.hidden = false;
        return;
      }

      var dur = DURATIONS[Number(sel.value) || 0];
      var raw;
      try { raw = sign(devCode, dur.minutes); }
      catch (e) {
        err.textContent = 'الكود مش مقروء. اتأكد من الحروف (مفيش حرف U).';
        err.hidden = false;
        return;
      }

      var formatted = HL.formatKey(raw);
      var check = HL.parse(formatted);
      if (!check.ok) {
        err.textContent = 'حصلت مشكلة في توليد المفتاح. جرّب تاني.';
        err.hidden = false;
        return;
      }

      var rec = {
        key: formatted,
        deviceCode: devCode,
        minutes: dur.minutes,
        createdAt: Date.now(),
        expiresAt: check.expiresAt
      };
      var list = loadKeys();
      list.push(rec);
      saveKeys(list);
      renderTable();

      var codeEl = document.getElementById('admOutKey');
      codeEl.textContent = formatted;
      document.getElementById('admOutExp').textContent = 'بيسري لحد ' + arDate(check.expiresAt);
      out.hidden = false;
      document.getElementById('admDev').value = '';

      var copyBtn = document.getElementById('admCopy');
      copyBtn.onclick = function () {
        copyText(formatted, copyBtn);
      };
    });

    document.getElementById('admExport').addEventListener('click', function () {
      var box = document.getElementById('admExportBox');
      box.value = JSON.stringify(loadKeys(), null, 2);
      box.hidden = false;
      box.select();
    });
  }

  function copyText(text, btn) {
    var done = function () {
      var old = btn.textContent;
      btn.textContent = 'اتنسخ ✓';
      setTimeout(function () { btn.textContent = old; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
    function fallback() {
      var t = document.createElement('textarea');
      t.value = text;
      t.setAttribute('readonly', 'readonly');
      t.style.position = 'fixed';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      try { document.execCommand('copy'); done(); } catch (e) {}
      document.body.removeChild(t);
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var form = document.getElementById('admGateForm');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var val = document.getElementById('admPass').value;
      if (val === C.ADMIN_PASSCODE) {
        write(SK_SESSION, 'ok');
        boot();
      } else {
        var err = document.getElementById('admGateErr');
        err.textContent = 'كلمة السر غلط.';
        err.hidden = false;
      }
    });
    boot();
  });
})();
