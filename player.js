(function () {
  'use strict';

  function fmtTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    var m = Math.floor(seconds / 60);
    var s = Math.floor(seconds % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function createElement(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') el.className = attrs[k];
        else if (k === 'aria-label') el.setAttribute('aria-label', attrs[k]);
        else if (k === 'type') el.type = attrs[k];
        else if (k === 'min') el.min = attrs[k];
        else if (k === 'max') el.max = attrs[k];
        else if (k === 'step') el.step = attrs[k];
        else if (k === 'value') el.value = attrs[k];
        else if (k === 'preload') el.preload = attrs[k];
        else if (k === 'alt') el.alt = attrs[k];
        else if (k === 'src') el.src = attrs[k];
        else el.setAttribute(k, attrs[k]);
      });
    }
    if (children) {
      children.forEach(function (c) {
        if (typeof c === 'string') el.appendChild(document.createTextNode(c));
        else if (c) el.appendChild(c);
      });
    }
    return el;
  }

  function qs(root, selector) {
    return root ? root.querySelector(selector) : null;
  }

  function on(el, event, fn) {
    if (el) el.addEventListener(event, fn);
  }

  function off(el, event, fn) {
    if (el) el.removeEventListener(event, fn);
  }

  function emit(api, event, detail) {
    api._listeners[event] && api._listeners[event].forEach(function (fn) {
      try { fn(detail); } catch (e) {}
    });
  }

  window.HimPlayer = {
    create: function (container, config) {
      if (!container || !config) return null;

      var plr = createElement('div', { 'class': 'plr' });

      var stage = createElement('div', { 'class': 'plr-stage' });
      var art = createElement('img', { 'class': 'plr-art', alt: '', src: config.coverSrc });
      var bars = createElement('div', { 'class': 'plr-bars' });
      for (var i = 0; i < 5; i++) bars.appendChild(createElement('span'));
      stage.appendChild(art);
      stage.appendChild(bars);

      var seek = createElement('input', {
        'class': 'plr-seek',
        type: 'range',
        min: '0',
        max: String(config.duration || 0),
        step: '0.1',
        value: '0',
        'aria-label': 'شريط التقدم'
      });

      var bar = createElement('div', { 'class': 'plr-bar' });
      var playBtn = createElement('button', { 'class': 'plr-play', type: 'button', 'aria-label': 'تشغيل' });
      var ico = createElement('span', { 'class': 'plr-ico' });
      playBtn.appendChild(ico);
      var timeWrap = createElement('span', { 'class': 'plr-time' });
      var now = createElement('span', { 'class': 'plr-now' }, ['0:00']);
      var sep = createElement('span', { 'class': 'plr-sep' }, ['/']);
      var dur = createElement('span', { 'class': 'plr-dur' }, ['0:00']);
      timeWrap.appendChild(now);
      timeWrap.appendChild(sep);
      timeWrap.appendChild(dur);
      var speedBtn = createElement('button', { 'class': 'plr-speed', type: 'button', 'aria-label': 'سرعة التشغيل' }, ['1×']);
      bar.appendChild(playBtn);
      bar.appendChild(timeWrap);
      bar.appendChild(speedBtn);

      plr.appendChild(stage);
      plr.appendChild(seek);
      plr.appendChild(bar);

      container.appendChild(plr);

      var audio = document.createElement('audio');
      audio.className = 'plr-audio';
      audio.preload = 'metadata';
      audio.src = config.audioSrc;
      container.appendChild(audio);

      var stations = config.stations || [];
      var duration = config.duration || 0;
      var roundedDuration = Math.round(duration);

      var api = {
        _listeners: {},
        _pendingSeek: null,
        _speedIndex: 0,
        _speeds: [1, 1.25, 1.5, 0.75],
        _stationIndex: -1,
        _stations: stations,
        _duration: duration,
        _playing: false,
        _metadataReady: false
      };

      function updateStation(time) {
        var idx = -1;
        for (var i = 0; i < api._stations.length; i++) {
          if (api._stations[i].t <= time) idx = i;
          else break;
        }
        if (idx !== api._stationIndex) {
          api._stationIndex = idx;
          plr.setAttribute('data-station', String(idx));
          emit(api, 'time', { time: time });
        }
      }

      function updateTimeDisplay(time) {
        now.textContent = fmtTime(time);
        dur.textContent = fmtTime(roundedDuration);
        seek.value = String(time);
        updateStation(time);
      }

      function setPlaying(playing) {
        api._playing = playing;
        if (playing) {
          plr.classList.add('is-playing');
          playBtn.setAttribute('aria-label', 'إيقاف');
        } else {
          plr.classList.remove('is-playing');
          playBtn.setAttribute('aria-label', 'تشغيل');
        }
        emit(api, playing ? 'play' : 'pause');
      }

      function syncPlaybackRate() {
        var rate = api._speeds[api._speedIndex];
        audio.playbackRate = rate;
        speedBtn.textContent = rate + '×';
      }

      function applyPendingSeek() {
        if (api._pendingSeek !== null && audio.readyState > 0) {
          audio.currentTime = Math.min(api._pendingSeek, api._duration);
          api._pendingSeek = null;
        }
      }

      function handleTimeUpdate() {
        var time = audio.currentTime;
        updateTimeDisplay(time);
        emit(api, 'time', { time: time });
      }

      function handleEnded() {
        setPlaying(false);
        emit(api, 'ended');
      }

      function handleLoadedMetadata() {
        api._metadataReady = true;
        // Trust the file over the number passed in config: a swapped-in mp3 with a
        // new length must drive the seek bar and the total time on its own.
        var real = audio.duration;
        if (isFinite(real) && real > 0) {
          api._duration = real;
          roundedDuration = Math.round(real);
          emit(api, 'duration', { duration: real });
        }
        seek.max = String(api._duration);
        dur.textContent = fmtTime(roundedDuration);
        applyPendingSeek();
      }

      function handleSeekInput(e) {
        var t = parseFloat(e.target.value);
        if (isFinite(t)) {
          updateTimeDisplay(t);
        }
      }

      function handleSeekChange(e) {
        var t = parseFloat(e.target.value);
        if (isFinite(t)) {
          if (audio.readyState > 0) {
            audio.currentTime = Math.min(t, api._duration);
          } else {
            api._pendingSeek = t;
          }
          emit(api, 'time', { time: t });
        }
      }

      function handlePlayClick() {
        if (api._playing) {
          audio.pause();
        } else {
          var p = audio.play();
          if (p && p.catch) p.catch(function () { setPlaying(false); });
        }
      }

      function handleSpeedClick() {
        api._speedIndex = (api._speedIndex + 1) % api._speeds.length;
        syncPlaybackRate();
      }

      function handleArtClick() {
        handlePlayClick();
      }

      on(audio, 'play', function () { setPlaying(true); });
      on(audio, 'pause', function () { setPlaying(false); });
      on(audio, 'timeupdate', handleTimeUpdate);
      on(audio, 'ended', handleEnded);
      on(audio, 'loadedmetadata', handleLoadedMetadata);
      on(seek, 'input', handleSeekInput);
      on(seek, 'change', handleSeekChange);
      on(playBtn, 'click', handlePlayClick);
      on(speedBtn, 'click', handleSpeedClick);
      on(art, 'click', handleArtClick);

      api.play = function () {
        var p = audio.play();
        if (p && p.catch) p.catch(function () { setPlaying(false); });
        return api;
      };

      api.pause = function () {
        audio.pause();
        return api;
      };

      api.toggle = function () {
        if (api._playing) api.pause(); else api.play();
        return api;
      };

      api.seek = function (seconds) {
        var t = Math.max(0, Math.min(seconds, api._duration));
        if (audio.readyState > 0) {
          audio.currentTime = t;
          updateTimeDisplay(t);
          emit(api, 'time', { time: t });
        } else {
          api._pendingSeek = t;
        }
        return api;
      };

      api.time = function () {
        return audio.currentTime || 0;
      };

      api.stationIndex = function () {
        return api._stationIndex;
      };

      api.on = function (event, fn) {
        if (!api._listeners[event]) api._listeners[event] = [];
        api._listeners[event].push(fn);
        return api;
      };

      return api;
    }
  };
})();