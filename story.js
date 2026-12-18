(function () {
  'use strict';

  /* الحكايات المجانية بتفتح عادي. الحكاية المقفولة بتطلّب المفتاح وقت فتحها بس. */

  var MEDIA_BASE = (window.HAM_CONFIG && window.HAM_CONFIG.MEDIA_BASE) || '';
  function media(path) {
    if (!path) return path;
    return /^(https?:|blob:|data:)/i.test(path) ? path : MEDIA_BASE + path;
  }

  var params = new URLSearchParams(window.location.search);
  var id = (params.get('id') || 'abubakr').replace(/[^a-z0-9_-]/gi, '');

  /* مقفولة ومفيش مفتاح: شاشة المفتاح بتظهر فوق الصفحة، والصوت مش بيشتغل */
  if (window.HamLock && window.HamLock.gate && !window.HamLock.gate(id)) return;
  var player = null;

  var headTitle = document.getElementById('headTitle');
  var headBox = document.getElementById('storyHero');
  var playerBox = document.getElementById('player');
  var stationsBox = document.getElementById('stations');
  var stationsWrap = document.getElementById('stationsWrap');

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

  function renderHead(story) {
    headBox.appendChild(el('h1', 'story-title', story.title));
    if (story.subtitle) headBox.appendChild(el('p', 'story-sub', story.subtitle));

    var meta = el('div', 'story-meta');
    var durChip = el('span', 'chip', fmtDur(story.media.audio.duration));
    durChip.setAttribute('data-dur', 'story');
    meta.appendChild(durChip);
    meta.appendChild(el('span', 'chip', (story.stations || []).length + ' محطة'));
    if (story.narrator) meta.appendChild(el('span', 'chip', 'بصوت ' + story.narrator));
    headBox.appendChild(meta);
  }

  function renderPlayerHead(story) {
    var head = el('div', 'player-head');
    var left = el('div', 'player-head-text');
    left.appendChild(el('p', 'player-title', story.title));
    if (story.narrator) left.appendChild(el('p', 'player-narrator', 'التعليق الصوتي: ' + story.narrator));
    head.appendChild(left);
    var badge = el('span', 'player-badge');
    badge.appendChild(el('span', 'player-dot'));
    badge.appendChild(document.createTextNode('مسموعة'));
    head.appendChild(badge);
    playerBox.appendChild(head);
  }

  function renderStations(story) {
    var stations = story.stations || [];
    if (!stations.length) { stationsWrap.hidden = true; return []; }
    var items = [];

    stations.forEach(function (station) {
      var li = el('li');
      var btn = el('button', 'station');
      btn.type = 'button';
      btn.setAttribute('aria-label', 'انتقل إلى ' + station.title + ' عند ' + fmtDur(station.t));
      btn.appendChild(el('span', 'station-time', fmtDur(station.t)));
      btn.appendChild(el('span', 'station-title', station.title));
      btn.addEventListener('click', function () {
        if (!player) return;
        player.seek(station.t);
        player.play();
      });
      li.appendChild(btn);
      stationsBox.appendChild(li);
      items.push(btn);
    });

    return items;
  }

  function markStation(items, index) {
    if (!items || !items.length) return;
    items.forEach(function (btn, i) {
      var on = i === index;
      btn.classList.toggle('is-active', on);
      if (on) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });
  }

  function fail() {
    document.body.classList.add('is-error');
    headBox.appendChild(el('p', 'notice', 'لم نجد هذه الحكاية. ارجع إلى قائمة الحكايات.'));
  }

  // حكاية من الموقع، أو حلقة نزلت بعد التثبيت ومحفوظة في الأبلكيشن
  function loadStory() {
    // لو فيه نسخة منزّلة من الحكاية دي، هي اللي تتقدّم على المدمجة
    var fromEpisodes = (window.HamEpisodes && window.HamEpisodes.manifestUrl)
      ? window.HamEpisodes.story(id).catch(function () { return null; })
      : Promise.resolve(null);
    return fromEpisodes.then(function (ep) {
      if (ep) {
        return {
          title: ep.title,
          subtitle: ep.subtitle,
          narrator: ep.narrator,
          stations: ep.stations || [],
          cover: ep.cover,
          media: { audio: { src: ep.audio, duration: ep.duration } }
        };
      }
      return null;
    }).then(function (ep) {
      if (ep) return ep;
      return fetch('story-' + id + '.json', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('story ' + id + ' ' + res.status);
        return res.json();
      })
      .catch(function () { throw new Error('not found'); });
    });
  }

  loadStory()
    .then(function (story) {
      document.title = 'حم — ' + story.title;
      if (headTitle) headTitle.textContent = story.title;
      renderHead(story);
      renderPlayerHead(story);
      var items = renderStations(story);

      if (window.HimPlayer) {
        var host = document.createElement('div');
        playerBox.appendChild(host);
        player = window.HimPlayer.create(host, {
          audioSrc: media(story.media.audio.src),
          coverSrc: media(story.cover),
          duration: story.media.audio.duration,
          stations: story.stations || []
        });
      }
      if (player) {
        markStation(items, 0);
        // The chip follows the audio file, so a re-recorded mp3 shows its own length.
        player.on('duration', function (e) {
          var d = e && e.duration;
          if (!isFinite(d) || d <= 0) return;
          var nodes = headBox.querySelectorAll('[data-dur]');
          for (var i = 0; i < nodes.length; i++) nodes[i].textContent = fmtDur(d);
        });
        player.on('time', function (e) {
          var t = e && typeof e.time === 'number' ? e.time : 0;
          var idx = -1;
          (story.stations || []).forEach(function (station, i) {
            if (station.t <= t + 0.05) idx = i;
          });
          markStation(items, idx);
        });
      }
    })
    .catch(fail);

  var shareBtn = document.getElementById('shareBtn');
  if (shareBtn) {
    shareBtn.addEventListener('click', function () {
      var data = { title: document.title, url: window.location.href };
      if (navigator.share) {
        navigator.share(data).catch(function () {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(window.location.href).then(function () {
          shareBtn.setAttribute('aria-label', 'تم نسخ الرابط');
        }).catch(function () {});
      }
    });
  }
})();
