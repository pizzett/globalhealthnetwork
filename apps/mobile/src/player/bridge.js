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

  // ---- fetch() for local files -------------------------------------------
  // The course is opened from file://. iOS and Android web views refuse
  // fetch() of file:// URLs, though XMLHttpRequest works. Adapt's connection
  // check fetches connection.txt, so without this it decides the "LMS" is gone
  // and shows "The course is not connected to the Learning Management System".
  // Local requests go through XMLHttpRequest instead; anything else is
  // passed to the real fetch.
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input);
    var resolved;
    try { resolved = new URL(url, location.href); } catch (e) { resolved = null; }
    if (!resolved || resolved.protocol !== 'file:') {
      return realFetch ? realFetch(input, init) : Promise.reject(new TypeError('fetch unavailable'));
    }
    // The app is the LMS, so it is always connected.
    if (/\/connection\.txt$/.test(resolved.pathname)) {
      return Promise.resolve(new Response('', { status: 200 }));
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
