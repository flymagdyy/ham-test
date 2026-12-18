(function () {
  'use strict';

  var MEDIA_BASE = (window.HAM_CONFIG && window.HAM_CONFIG.MEDIA_BASE) || '';
  function media(path) {
    if (!path) return path;
    return /^(https?:|blob:|data:)/i.test(path) ? path : MEDIA_BASE + path;
  }

  var featured = document.getElementById('featured');
  var cards = document.getElementById('cards');

  function fmtDur(seconds) {
    var s = Math.max(0, Math.round(seconds || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function svgPlay() {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M8 5.5v13l11-6.5z');
    path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
    return svg;
  }

  function storyHref(story) {
    return 'story.html?id=' + encodeURIComponent(story.id);
  }

  /* حكاية مقفولة = مش من الخمس المجانية ومفيش مفتاح شغّال */
  function lockedNow(story) {
    var L = window.HamLock;
    if (!L || !L.gate) return false;
    if (L.active()) return false;
    return !L.isFree(story.id);
  }

  /* الكارت المقفول بيفتح شاشة المفتاح وقت الضغط، مش بيقفل التطبيق */
  function wireGate(a, story) {
    if (!lockedNow(story)) return;
    a.classList.add('is-locked');
    a.addEventListener('click', function (e) {
      if (!lockedNow(story)) return;
      e.preventDefault();
      window.HamLock.gate(story.id);
    });
  }

  // The duration shown anywhere comes from the audio file itself, not from the
  // number stored in stories.json: every node carrying data-dur="<id>" is
  // rewritten as soon as that story's mp3 reports its length.
  function durNode(story, cls) {
    var n = el('span', cls, fmtDur(story.duration));
    n.setAttribute('data-dur', story.id);
    return n;
  }

  function audioSrc(story) {
    return media(story.audio || ('media/' + story.id + '/narration.mp3'));
  }

  function setDur(id, seconds) {
    var txt = fmtDur(seconds);
    var nodes = document.querySelectorAll('[data-dur="' + id + '"]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = txt;
  }

  // Each story's mp3 is asked for its header in parallel: a metadata-only range
  // request of a few KB. Whatever the file says wins over stories.json.
  function readDurations(list) {
    list.forEach(function (story) {
      var probe = document.createElement('audio');
      var settled = false;
      probe.preload = 'metadata';
      function finish() {
        if (settled) return;
        settled = true;
        var d = probe.duration;
        if (isFinite(d) && d > 0) setDur(story.id, d);
        probe.removeAttribute('src');
        try { probe.load(); } catch (e) {}
      }
      probe.addEventListener('loadedmetadata', finish);
      probe.addEventListener('error', finish);
      probe.src = audioSrc(story);
    });
  }

  function metaChips(story) {
    var box = el('div', 'hero-meta');
    box.appendChild(durNode(story, 'chip'));
    box.appendChild(el('span', 'chip', story.stationCount + ' محطة'));
    box.appendChild(el('span', 'chip', 'حكاية مسموعة'));
    return box;
  }

  function renderHero(story) {
    var article = el('article', 'hero');
    var link = el('a', 'hero-link');
    link.href = storyHref(story);

    var img = el('img', 'hero-img');
    img.src = media(story.coverTall || story.cover);
    img.alt = '';
    img.decoding = 'async';

    var grad = el('div', 'hero-grad');
    var body = el('div', 'hero-body');
    body.appendChild(el('h2', 'hero-title', story.title));
    body.appendChild(el('p', 'hero-sub', story.subtitle || ''));
    body.appendChild(metaChips(story));

    var cta = el('span', 'cta');
    cta.appendChild(svgPlay());
    cta.appendChild(document.createTextNode('اسمع الحكاية'));
    body.appendChild(cta);

    link.appendChild(img);
    link.appendChild(grad);
    link.appendChild(body);
    article.appendChild(link);
    featured.appendChild(article);
    wireGate(link, story);
  }

  function renderCard(story) {
    var a = el('a', 'card');
    a.href = storyHref(story);

    var imgBox = el('div', 'card-img');
    var img = el('img');
    img.src = media(story.cover);
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    imgBox.appendChild(img);
    imgBox.appendChild(durNode(story, 'card-dur'));

    var body = el('div', 'card-body');
    body.appendChild(el('h3', 'card-title', story.title));
    body.appendChild(el('p', 'card-sub', story.subtitle || ''));

    a.appendChild(imgBox);
    a.appendChild(body);
    if (lockedNow(story)) {
      body.appendChild(el('p', 'card-lock', 'بالمفتاح'));
    }
    wireGate(a, story);
    return a;
  }

  function renderSoonCard() {
    var box = el('div', 'card card-soon');
    box.appendChild(el('span', null, '+'));
    box.appendChild(el('p', null, 'حكايات أخرى في الطريق'));
    return box;
  }

  function fail() {
    document.body.classList.add('is-error');
    var n = el('p', 'notice', 'لم نتمكن من تحميل الحكايات. جرّب تحديث الصفحة.');
    featured.appendChild(n);
  }

  var boot = (window.HamLock && window.HamLock.ready) ? window.HamLock.ready : Promise.resolve();

  boot.then(function () {
    return fetch('stories.json', { cache: 'no-store' });
  })
    .then(function (res) {
      if (!res.ok) throw new Error('stories.json ' + res.status);
      return res.json();
    })
    .then(function (data) {
      var list = (data.stories || []).filter(function (s) { return s.status !== 'draft'; });
      if (!list.length) { fail(); return; }
      renderHero(list[0]);
      list.forEach(function (story) { cards.appendChild(renderCard(story)); });
      var soon = renderSoonCard();
      cards.appendChild(soon);
      readDurations(list);

      // الحلقات اللي نزلت بعد التثبيت: بتتقرا من تخزين الأبلكيشن وتتحط قبل كارت «حكايات أخرى في الطريق»
      if (window.HamEpisodes && window.HamEpisodes.manifestUrl) {
        var known = {};
        list.forEach(function (s) { known[s.id] = true; });
        window.HamEpisodes.sync().then(function () {
          return window.HamEpisodes.list();
        }).then(function (remote) {
          var added = [];
          (remote || []).forEach(function (story) {
            if (known[story.id]) {
              // نسخة منزّلة لنفس الحكاية بتحل محل المدمجة (صوت أو غلاف اتغيّر)
              var old = cards.querySelector('a.card[href="story.html?id=' + story.id + '"]');
              if (old) cards.replaceChild(renderCard(story), old);
              if (list[0] && list[0].id === story.id) {
                featured.textContent = '';
                renderHero(story);
              }
              added.push(story);
              return;
            }
            cards.insertBefore(renderCard(story), soon);
            added.push(story);
          });
          if (added.length) readDurations(added);
        }).catch(function () {});
      }
      document.title = data.app && data.app.name
        ? data.app.name + ' — ' + data.app.tagline
        : document.title;
    })
    .catch(fail);
})();
