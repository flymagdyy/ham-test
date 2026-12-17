/* شاشة القفل + شريط الأيام الباقية + إغلاق تلقائي عند انتهاء المدة.
   بيتحمّل في <head> قبل أي حاجة تانية، عشان المحتوى مايظهرش أبدًا
   قبل ما نعرف حالة المفتاح. */
(function (root) {
  'use strict';

  var HL = root.HamLicense;
  var C = root.HAM_CONFIG || {};

  var state = HL.current();
  document.documentElement.setAttribute('data-lock', state.ok ? 'open' : 'locked');

  var MESSAGES = {
    none: 'اكتب مفتاح التفعيل عشان تفتح الحكايات. المفتاح بيشتغل 30 يوم على الجهاز ده.',
    expired: 'انتهت مدة الاشتراك، والحكايات اتقفلت تاني. جدّد عشان تكمّل.',
    device: 'المفتاح ده مربوط بجهاز تاني. كل مفتاح بيشتغل على جهاز واحد.',
    clock: 'ساعة الجهاز اتغيّرت. رجّع التاريخ والوقت الصح وجرّب تاني.',
    format: 'المفتاح مش مظبوط. راجع الحروف والأرقام وجرّب تاني.',
    cancelled: 'المفتاح ده اتلغى على الجهاز ده. لو عايز ترجع، محتاج مفتاح جديد من البائع.',
    signature: 'المفتاح مش مظبوط. راجع الحروف والأرقام وجرّب تاني.'
  };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function arDate(ms) {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
        day: 'numeric', month: 'long', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      }).format(new Date(ms));
    } catch (e) {
      return new Date(ms).toLocaleString();
    }
  }

  function moonSvg() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'lock-moon');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M15.6 3.4a8.6 8.6 0 1 0 5 12.9 7 7 0 1 1-5-12.9z');
    path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
    return svg;
  }

  /* ---------- شاشة القفل ---------- */

  function buildLock(reason, extra) {
    var wrap = el('div', 'lock');
    var card = el('div', 'lock-card');

    var mark = el('div', 'lock-mark');
    mark.appendChild(moonSvg());
    card.appendChild(mark);

    card.appendChild(el('p', 'lock-eyebrow', 'حم — حكايات الصحابة'));
    card.appendChild(el('h1', 'lock-title', reason === 'expired' ? 'انتهت المدة' : 'الحكايات مقفولة'));

    var lead = el('p', 'lock-lead', MESSAGES[reason] || MESSAGES.none);
    card.appendChild(lead);

    if (extra && extra.expiresAt) {
      card.appendChild(el('p', 'lock-meta', 'الاشتراك كان شغّال لحد ' + arDate(extra.expiresAt)));
    }

    var form = el('form', 'lock-form');
    form.setAttribute('novalidate', 'novalidate');

    var label = el('label', 'lock-label', 'مفتاح التفعيل');
    label.setAttribute('for', 'lockKey');
    form.appendChild(label);

    var input = el('input', 'lock-input');
    input.id = 'lockKey';
    input.type = 'text';
    input.dir = 'ltr';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('inputmode', 'latin');
    input.setAttribute('placeholder', 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX');
    form.appendChild(input);

    var err = el('p', 'lock-err');
    err.setAttribute('role', 'alert');
    err.hidden = true;
    form.appendChild(err);

    var btn = el('button', 'lock-btn', 'افتح الحكايات');
    btn.type = 'submit';
    form.appendChild(btn);

    card.appendChild(form);

    var alt = el('div', 'lock-alt');
    var payLink = el('a', 'lock-link', 'مش عندي مفتاح — إزاي أحصل عليه؟');
    payLink.href = 'pay.html';
    alt.appendChild(payLink);

    var dev = el('p', 'lock-dev');
    dev.appendChild(document.createTextNode('كود الجهاز: '));
    var devCode = el('b', null, HL.deviceCode());
    devCode.dir = 'ltr';
    dev.appendChild(devCode);
    alt.appendChild(dev);
    alt.appendChild(el('p', 'lock-hint', 'الكود ده بيتبعت مع التحويل، عشان المفتاح يتربط بالجهاز ده.'));
    card.appendChild(alt);

    wrap.appendChild(card);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var res = HL.activate(input.value);
      if (res.ok) {
        window.location.reload();
        return;
      }
      err.textContent = MESSAGES[res.reason] || MESSAGES.format;
      err.hidden = false;
      input.classList.add('is-bad');
      input.focus();
      input.select();
    });

    input.addEventListener('input', function () {
      err.hidden = true;
      input.classList.remove('is-bad');
    });

    return wrap;
  }

  var lastReason = null;

  function renderLock(reason, extra) {
    lastReason = reason;
    var host = document.getElementById('lockRoot');
    if (!host) return;
    host.textContent = '';
    host.appendChild(buildLock(reason, extra));
    document.documentElement.setAttribute('data-lock', 'locked');
    var input = document.getElementById('lockKey');
    if (input) setTimeout(function () { input.focus(); }, 60);
  }

  /* ---------- شريط الأيام الباقية ---------- */

  function renderBar(s) {
    var shell = document.getElementById('appShell');
    if (!shell || !s.ok) return;
    var old = document.getElementById('licBar');
    if (old) old.parentNode.removeChild(old);

    /* الوحدة على قد المتبقي: يوم، ساعة، أو دقيقة */
    var ms = s.msLeft;
    var amount, unit;
    if (ms >= 86400000) { amount = Math.ceil(ms / 86400000); unit = 'يوم'; }
    else if (ms >= 3600000) { amount = Math.ceil(ms / 3600000); unit = 'ساعة'; }
    else { amount = Math.max(1, Math.ceil(ms / 60000)); unit = 'دقيقة'; }

    var bar = el('div', 'lic-bar');
    bar.id = 'licBar';
    if (ms <= 3 * 86400000) bar.className += ' is-warn';

    var inner = el('div', 'wrap lic-bar-in');
    var text = el('span', 'lic-text');
    text.appendChild(document.createTextNode('متبقي '));
    text.appendChild(el('b', null, String(amount)));
    text.appendChild(document.createTextNode(' ' + unit + ' من اشتراكك'));
    inner.appendChild(text);

    var link = el('a', 'lic-link', 'تفاصيل الاشتراك');
    link.href = 'pay.html';
    inner.appendChild(link);

    bar.appendChild(inner);

    var header = shell.querySelector('header');
    if (header && header.parentNode) header.parentNode.insertBefore(bar, header.nextSibling);
    else shell.insertBefore(bar, shell.firstChild);
  }

  /* ---------- الإغلاق عند انتهاء المدة ---------- */

  function stopAudio() {
    var audios = document.querySelectorAll('audio');
    for (var i = 0; i < audios.length; i++) {
      var a = audios[i];
      try { a.pause(); } catch (e) {}
      try { a.removeAttribute('src'); a.load(); } catch (e) {}
    }
  }

  function relock(s) {
    stopAudio();
    renderLock(s.reason, s);
    var shell = document.getElementById('appShell');
    if (shell) {
      var bar = document.getElementById('licBar');
      if (bar) bar.parentNode.removeChild(bar);
    }
  }

  function tick() {
    var s = HL.current();
    if (!s.ok) {
      /* بنعيد رسم الشاشة لما السبب يتغيّر بس، عشان الكتابة جوه الخانة ماتتمسحش */
      if (lastReason !== s.reason) relock(s);
      return;
    }
    renderBar(s);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var s = HL.current();
    if (s.ok) renderBar(s);
    else renderLock(s.reason, s);
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) tick();
  });
  window.addEventListener('focus', tick);

  /* فحص كل 10 ثواني: لو المدة خلصت والحكاية شغّالة، الصوت بيقف فورًا */
  setInterval(tick, 10000);

  root.HamLock = {
    active: function () { return HL.current().ok; },
    state: function () { return HL.current(); },
    relock: relock
  };
})(typeof window !== 'undefined' ? window : globalThis);
