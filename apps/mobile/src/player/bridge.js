// Runs inside the course web view before the course's own scripts.
//
// 1. Provides a SCORM 1.2 API (window.API) so an unmodified pptx2scorm / Adapt
//    course finds an "LMS" without a network. The learner's record never leaves
//    the phone: every change is posted to the app, which saves it to a file.
// 2. Measures how long the course takes to show its first screen and each
//    page change, and posts the timings to the app (Phase 0 performance check).
//
// Plain ES2017, no imports: it is injected as a string (see
// scripts/gen-bridge.mjs) and also loaded directly by tools/player-check.
// The app sets window.__GHLN_SEED__ = { courseId, cmi } before this runs.
(function () {
  'use strict';
  // The app injects this twice (before the page, and again after it loads, in
  // case the first copy didn't run). Only the first copy to run sets things up.
  if (window.__ghlnBridge) return;
  window.__ghlnBridge = window.__ghlnLate ? 'late' : 'early';
  window.__ghlnErrors = [];
  var seed = window.__GHLN_SEED__ || {};
  var data = Object.assign({}, seed.cmi || {});
  var lastError = '0';
  var initialized = false;
  var finished = false;

  function post(message) {
    message.courseId = seed.courseId;
    var text = JSON.stringify(message);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
    else if (typeof window.__ghlnPost === 'function') window.__ghlnPost(text);
  }

  // Save soon after a change, so a killed app or flat battery loses at most
  // the last half second, even if the course never calls LMSCommit.
  var saveTimer = null;
  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(function () {
      saveTimer = null;
      post({ type: 'commit', cmi: data });
    }, 500);
  }
  function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    post({ type: 'commit', cmi: data });
  }

  var CHILDREN = {
    'cmi.core._children': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
    'cmi.core.score._children': 'raw,min,max',
    'cmi.objectives._children': 'id,score,status',
    'cmi.interactions._children': 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency',
    'cmi.student_data._children': 'mastery_score,max_time_allowed,time_limit_action',
    'cmi.student_preference._children': 'audio,language,speed,text'
  };

  function count(prefix) {
    // Highest index n seen in keys like "cmi.interactions.n.id", plus one.
    var max = -1;
    var re = new RegExp('^' + prefix.replace(/\./g, '\\.') + '\\.(\\d+)\\.');
    Object.keys(data).forEach(function (k) {
      var m = re.exec(k);
      if (m) max = Math.max(max, Number(m[1]));
    });
    return String(max + 1);
  }

  function getValue(key) {
    lastError = '0';
    if (CHILDREN[key]) return CHILDREN[key];
    if (key === 'cmi.interactions._count') return count('cmi.interactions');
    if (key === 'cmi.objectives._count') return count('cmi.objectives');
    if (key === 'cmi.core.entry') return data['cmi.suspend_data'] ? 'resume' : 'ab-initio';
    if (key === 'cmi.core.credit') return 'credit';
    if (key === 'cmi.core.lesson_mode') return 'normal';
    if (key === 'cmi.core.lesson_status') return data[key] || 'not attempted';
    // No learner accounts (PRD principle 3): name and id stay blank unless the
    // learner types a name for a certificate, which a later build adds.
    if (key === 'cmi.core.student_name' || key === 'cmi.core.student_id') return data[key] || '';
    return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : '';
  }

  window.API = {
    LMSInitialize: function () {
      initialized = true; finished = false; lastError = '0';
      post({ type: 'initialize' });
      return 'true';
    },
    LMSFinish: function () {
      if (!initialized) { lastError = '301'; return 'false'; }
      finished = true; initialized = false; lastError = '0';
      saveNow();
      post({ type: 'finish' });
      return 'true';
    },
    LMSGetValue: function (key) {
      if (!initialized) { lastError = '301'; return ''; }
      return getValue(String(key));
    },
    LMSSetValue: function (key, value) {
      if (!initialized) { lastError = '301'; return 'false'; }
      key = String(key);
      if (/\._(children|count)$/.test(key)) { lastError = '402'; return 'false'; }
      data[key] = String(value);
      lastError = '0';
      scheduleSave();
      return 'true';
    },
    LMSCommit: function () {
      if (!initialized) { lastError = '301'; return 'false'; }
      lastError = '0';
      saveNow();
      return 'true';
    },
    LMSGetLastError: function () { return lastError; },
    LMSGetErrorString: function (code) {
      return ({ '0': 'No error', '301': 'Not initialized', '402': 'Invalid set value, element is a keyword' })[String(code)] || 'General error';
    },
    LMSGetDiagnostic: function (code) { return window.API.LMSGetErrorString(code); }
  };

  // ---- Local files ---------------------------------------------------------
  // iOS opens the course from file://. Android opens it from the course's own
  // origin (https://<id>.course.invalid/), answered by the app from the
  // course folder only. Either way, "local" means a file of this course.
  var fromFile = location.protocol === 'file:';
  function isLocal(u) {
    return fromFile ? u.protocol === 'file:' : u.origin === location.origin;
  }

  // ---- fetch() for local files -------------------------------------------
  // iOS and Android web views refuse fetch() of file:// URLs, though
  // XMLHttpRequest works. Adapt's connection check fetches connection.txt, so
  // without this it decides the "LMS" is gone and shows "The course is not
  // connected to the Learning Management System". The app is the LMS, so that
  // check always passes. Other file:// requests go through XMLHttpRequest;
  // anything else is passed to the real fetch.
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input);
    var resolved;
    try { resolved = new URL(url, location.href); } catch (e) { resolved = null; }
    // The app is the LMS, so it is always connected.
    if (resolved && isLocal(resolved) && /\/connection\.txt$/.test(resolved.pathname)) {
      return Promise.resolve(new Response('', { status: 200 }));
    }
    if (!resolved || resolved.protocol !== 'file:') {
      return realFetch ? realFetch(input, init) : Promise.reject(new TypeError('fetch unavailable'));
    }
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open((init && init.method) || 'GET', resolved.href);
      xhr.responseType = 'arraybuffer';
      xhr.onload = function () {
        // file:// requests report status 0 on success.
        resolve(new Response(xhr.response, { status: xhr.status === 0 ? 200 : xhr.status }));
      };
      xhr.onerror = function () { reject(new TypeError('Failed to load ' + resolved.href)); };
      xhr.send();
    });
  };

  // ---- Timings -----------------------------------------------------------
  // "Ready" means Adapt has rendered the location and hidden its loading
  // screen, then the browser has painted twice (so the learner can see it).
  function idFromHash() {
    var m = /#\/id\/([^/?]+)/.exec(location.hash);
    return m ? m[1] : null;
  }
  function isShowing(id) {
    // This script runs before the page exists, so there may be no <html> yet.
    var root = document.documentElement;
    if (!root) return false;
    var c = root.className || '';
    if (c.indexOf('is-loading-hidden') === -1) return false;
    if (id) return (' ' + c + ' ').indexOf(' location-id-' + id + ' ') !== -1;
    return /\blocation-(menu|page)\b/.test(c);
  }
  function whenShowing(id, started, type) {
    var limit = started + 60000;
    (function check() {
      if (isShowing(id)) {
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            post({ type: type, ms: Math.round(performance.now() - started), location: id || 'start' });
          });
        });
      } else if (performance.now() < limit) {
        setTimeout(check, 16);
      }
    })();
  }

  // performance.now() counts from when this document started loading.
  whenShowing(idFromHash(), 0, 'firstScreen');
  window.addEventListener('hashchange', function () {
    whenShowing(idFromHash(), performance.now(), 'pageChange');
  });

  window.addEventListener('pagehide', function () {
    if (initialized && !finished) saveNow();
  });

  // ---- New windows and documents -----------------------------------------
  // A phone web view has no tabs, so a link that opens a new window (a PDF to
  // acknowledge, a module "in its own window") would replace the course with
  // no way back. Instead: course web pages open in a full-screen panel over
  // the course with a "Back to course" button, and anything else (PDFs,
  // images, video) goes to the app's document viewer. Web links go to the
  // phone's browser.
  function samePage(u) {
    return isLocal(u) && u.pathname === location.pathname;
  }
  function showPanel(href) {
    var old = document.getElementById('ghln-panel');
    if (old) old.parentNode.removeChild(old);
    var panel = document.createElement('div');
    panel.id = 'ghln-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:#fff;display:flex;flex-direction:column';
    var back = document.createElement('button');
    back.type = 'button';
    back.textContent = '\u2039 Back to course';
    back.style.cssText = 'flex:none;text-align:left;font:16px -apple-system,system-ui,sans-serif;color:#fff;background:#0b4f6c;border:0;padding:14px 16px;min-height:48px';
    var frame = document.createElement('iframe');
    frame.title = 'Opened from the course';
    frame.src = href;
    frame.style.cssText = 'flex:1;border:0;width:100%';
    back.addEventListener('click', function () { panel.parentNode && panel.parentNode.removeChild(panel); });
    panel.appendChild(back);
    panel.appendChild(frame);
    document.body.appendChild(panel);
    back.focus();
    return frame.contentWindow;
  }
  function openOutside(href) {
    post({ type: 'open', url: href });
    // Enough of a window for courses that check or close what they opened.
    return { closed: false, close: function () { this.closed = true; }, focus: function () {}, postMessage: function () {} };
  }
  function openLink(url) {
    var u;
    try { u = new URL(String(url), location.href); } catch (e) { return null; }
    if (isLocal(u) && samePage(u)) { location.hash = u.hash; return window; }
    if (isLocal(u) && /\.html?$/i.test(u.pathname)) return showPanel(u.href);
    return openOutside(u.href);
  }
  window.open = function (url) { return openLink(url || 'about:blank'); };
  // Capture phase, so the course's own click handlers (which may record that
  // the document was opened) still run; only the browser's default is stopped.
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || e.defaultPrevented) return;
    var href = a.getAttribute('href');
    if (!href || href.charAt(0) === '#' || /^javascript:/i.test(href)) return;
    var u;
    try { u = new URL(href, location.href); } catch (err) { return; }
    var newWindow = (a.target && a.target !== '_self') || a.hasAttribute('download');
    if (newWindow || !samePage(u)) {
      e.preventDefault();
      openLink(u.href);
    }
  }, true);

  // Script errors, and (in the capture phase) local files that fail to load.
  function noteError(text) {
    window.__ghlnErrors.push(text);
    if (window.__ghlnErrors.length > 10) window.__ghlnErrors.shift();
    post({ type: 'error', message: text });
  }
  window.addEventListener('error', function (e) {
    var t = e && e.target;
    if (t && t !== window && (t.src || t.href)) noteError('Could not load ' + (t.src || t.href));
    else noteError(String((e && e.message) || e) + (e && e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : ''));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    noteError('Unhandled: ' + String((e && e.reason && (e.reason.message || e.reason)) || 'rejection'));
  });

  post({ type: 'hello', phase: window.__ghlnBridge });
})();
