// One step of a learner working through an Adapt page: taps the next thing a
// learner would (open an accordion item, answer a question, tap Next lesson...).
// Returns what it did, or null when there is nothing left on screen.
//
// Copied from pptx2scorm tests/e2e/course.js (Course.work), where it is tested
// against every layout. Keep the two in step if the layouts change.
export async function learnerStep({ answer, answers, canAnswer, view, onward, match }) {
        const data = await new Promise(res => window.require(['core/js/data'], d => res(d.default || d)));
        const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 &&
          getComputedStyle(el).visibility !== 'hidden' && !el.disabled; };
        const click = el => { el.scrollIntoView({ block: 'center' }); el.click(); return true; };
        const close = [...document.querySelectorAll('.notify__close-btn, .hotgraphic-popup__close')].find(vis);
        if (close) return click(close) && 'close-popup';
        const acc = view && [...document.querySelectorAll('.accordion-item__btn')].find(b => vis(b) && !b.classList.contains('is-visited'));
        if (acc) return click(acc) && 'accordion';
        const pin = view && [...document.querySelectorAll('.hotgraphic__pin')].find(b => vis(b) && !b.classList.contains('is-visited'));
        if (pin) return click(pin) && 'pin';
        // A document to acknowledge: open it (kept in this tab), then tick.
        const doc = view && [...document.querySelectorAll('.acknowledge')].find(el => vis(el) && !el.querySelector('.js-acknowledge-tick').checked);
        if (doc) {
          const tick = doc.querySelector('.js-acknowledge-tick');
          if (!tick.disabled) return click(tick) && 'acknowledge';
          const link = doc.querySelector('.js-acknowledge-open');
          link.removeAttribute('target');
          link.addEventListener('click', e => e.preventDefault(), { once: true });
          return click(link) && 'open-document';
        }
        // Cards to sort: choose the first card left, then the pile it belongs in.
        const sorting = view && [...document.querySelectorAll('.sortpiles')].find(el => vis(el) &&
          !data.findById(el.getAttribute('data-adapt-id')).get('_isComplete'));
        if (sorting) {
          const model = data.findById(sorting.getAttribute('data-adapt-id'));
          const chosen = model.get('_chosen');
          if (chosen === null || chosen === undefined) {
            const card = sorting.querySelector('.js-sortpiles-card');
            return click(card) && 'sort-card';
          }
          return click(sorting.querySelectorAll('.js-sortpiles-pile')[model.get('_items')[chosen]._pile]) && 'sort-pile';
        }
        // A module that hasn't finished: send its "finished" message from inside its frame, as its last step would.
        const mod = view && [...document.querySelectorAll('.htmlmodule')].find(el => vis(el) &&
          !data.findById(el.getAttribute('data-adapt-id')).get('_isComplete'));
        if (mod) {
          const frame = mod.querySelector('.js-module-frame');
          frame.scrollIntoView({ block: 'center' });
          if (frame.contentWindow && frame.contentDocument?.readyState === 'complete') {
            frame.contentWindow.eval("parent.postMessage('pptx2scorm:finished', '*')");
          }
          await new Promise(r => setTimeout(r, 500));
          return 'module';
        }
        // A minimum time still counting down: wait for it.
        if (view && [...document.querySelectorAll('.timer__bar')].some(vis)) {
          await new Promise(r => setTimeout(r, 1000));
          return 'timer-waiting';
        }
        // Tabs: an unopened tab on a computer, or an unopened row on a phone.
        const tab = view && [...document.querySelectorAll('.js-tabs-tab:not(.is-visited), .tabs__item:not(.is-visited) .js-tabs-row')].find(vis);
        if (tab) return click(tab) && 'tab';
        const card = view && [...document.querySelectorAll('.js-flipcards-item:not(.is-visited) .js-flipcards-front')].find(vis);
        if (card) return click(card) && 'flip-card';
        const more = view && [...document.querySelectorAll('.js-reveal-btn')].find(vis);
        if (more) return click(more) && 'reveal';
        // A procedure's walkthrough: on a phone the steps stack and complete when seen; wider, the next arrow.
        const step = view && [...document.querySelectorAll('.narrative')].map(n => {
          const m = data.findById(n.getAttribute('data-adapt-id'));
          return m && !m.get('_isComplete') && [...n.querySelectorAll('.narrative__controls-right')]
            .find(b => vis(b) && !b.classList.contains('is-disabled') && b.getAttribute('aria-disabled') !== 'true');
        }).find(Boolean);
        if (step) return click(step) && 'narrative';
        if (answer !== 'skip' && canAnswer) {
          // Drop-down questions: open each list, then tap the wanted option, as a learner does.
          for (const q of document.querySelectorAll('.matching')) {
            const id = q.getAttribute('data-adapt-id');
            const model = data.findById(id);
            if (!new RegExp(match).test(id)) continue;
            if (!model || model.get('_isCorrect') || (model.get('_isInteractionComplete') && model.get('_attemptsLeft') === 0)) continue;
            const action = q.querySelector('.js-btn-action');
            const state = String(model.get('_buttonState'));
            if (model.get('_isSubmitted') && /reset/i.test(state) && answer === 'wrong') continue;
            if (/reset/i.test(state)) return click(action) && 'mcq-reset';
            if (model.get('_isSubmitted')) continue;
            const options = model.getChildren().models;
            const items = model.get('_items');
            const rightFor = i => options.find(o => o.get('_itemIndex') === i && o.get('_shouldBeSelected'));
            // Wrong: each item takes the next item's right answer where it can, so no two items share an answer.
            const wantedFor = i => {
              if (answer === 'right') return rightFor(i);
              const theirs = rightFor((i + 1) % items.length).get('text');
              const mine = options.filter(o => o.get('_itemIndex') === i);
              return mine.find(o => o.get('text') === theirs && !o.get('_shouldBeSelected')) ||
                mine.find(o => !o.get('_shouldBeSelected'));
            };
            const buttons = [...q.querySelectorAll('.js-dropdown-btn')];
            for (let i = 0; i < items.length; i++) {
              const wanted = wantedFor(i);
              if (wanted.get('_isActive')) continue;
              const li = document.getElementById(`dropdown__item__${id}__${i}__${wanted.get('_index')}`);
              if (li && vis(li)) { li.scrollIntoView({ block: 'center' }); li.click(); return 'match-select'; }
              return click(buttons[i]) && 'match-open';
            }
            if (action && !action.disabled) return click(action) && 'mcq-submit';
          }
          // Fill in the blanks: the first accepted answer in each box, or a wrong word.
          for (const q of document.querySelectorAll('.textinput, .numeric')) {
            const id = q.getAttribute('data-adapt-id');
            const model = data.findById(id);
            if (!new RegExp(match).test(id) || !vis(q)) continue;
            if (!model || model.get('_isCorrect') || (model.get('_isInteractionComplete') && model.get('_attemptsLeft') === 0)) continue;
            const action = q.querySelector('.js-btn-action');
            const state = String(model.get('_buttonState'));
            if (model.get('_isSubmitted') && /reset/i.test(state) && answer === 'wrong') continue;
            if (/reset/i.test(state)) return click(action) && 'textinput-reset';
            if (model.get('_isSubmitted')) continue;
            const boxes = [...q.querySelectorAll('.js-textinput-textbox')];
            const empty = boxes.findIndex(b => !b.value);
            if (empty >= 0) {
              const box = boxes[empty];
              box.scrollIntoView({ block: 'center' });
              const item = model.get('_items')[empty];
              box.value = answer === 'right' ? String(item._min ?? item._answers[0]) : 'not the answer';
              box.dispatchEvent(new Event('change', { bubbles: true }));
              return 'textinput-type';
            }
            if (action && !action.disabled) return click(action) && 'textinput-submit';
          }
          for (const q of document.querySelectorAll('.mcq')) {
            const id = q.getAttribute('data-adapt-id');
            const model = data.findById(id);
            if (!new RegExp(match).test(id)) continue;
            if (!model || model.get('_isCorrect') || (model.get('_isInteractionComplete') && model.get('_attemptsLeft') === 0)) continue;
            const action = q.querySelector('.js-btn-action');
            const state = String(model.get('_buttonState'));
            if (model.get('_isSubmitted') && /reset/i.test(state) && answer === 'wrong') continue;
            if (/reset/i.test(state)) return click(action) && 'mcq-reset';
            if (model.get('_isSubmitted')) continue;
            const inputs = [...q.querySelectorAll('.mcq-item input')];
            const right = answers[id.replace(/_branching_\d+$/, '')];
            // With one choice, the first right option: on a rating every point is right.
            const wanted = answer === 'right'
              ? (model.get('_selectable') === 1 ? right.map((r, i) => i === right.indexOf(true)) : right.map(Boolean))
              : (() => { const n = Math.max(1, right.filter(Boolean).length); let left = n;
                return right.map(r => { if (!r && left > 0) { left--; return true; } return false; }); })();
            const next = inputs.findIndex((input, i) => input.checked !== wanted[i]);
            if (next >= 0) { inputs[next].scrollIntoView({ block: 'center' }); inputs[next].click(); return 'mcq-select'; }
            if (action && !action.disabled) return click(action) && `mcq-submit`;
          }
        }
        // A video: played to its end, muted so no browser objects to it starting from a script.
        const video = view && [...document.querySelectorAll('.media')].find(m => {
          const model = data.findById(m.getAttribute('data-adapt-id'));
          return vis(m) && model && !model.get('_isComplete');
        });
        if (video) {
          const v = video.querySelector('video');
          if (v && v.paused) { video.scrollIntoView({ block: 'center' }); v.muted = true; v.play(); return 'media-play'; }
          return 'media-playing';
        }
        const waiting = b => b.classList.contains('is-locked') || b.classList.contains('is-disabled');
        const trickle = [...document.querySelectorAll('.trickle__btn, .js-trickle-btn, button.btn-text.trickle')]
          .find(b => vis(b) && !waiting(b) && !b.dataset.clicked);
        if (trickle) { trickle.dataset.clicked = '1'; return click(trickle) && 'trickle'; }
        const unseen = view && [...document.querySelectorAll('.component')].find(c => {
          const m = data.findById(c.getAttribute('data-adapt-id'));
          return m && !m.get('_isComplete') && !['mcq', 'matching'].includes(m.get('_component')) && !c.dataset.seen;
        });
        if (unseen) { unseen.dataset.seen = '1'; unseen.scrollIntoView({ block: 'center' }); return 'view'; }
        const next = onward && [...document.querySelectorAll('.js-next-lesson')].find(b => vis(b) && !waiting(b));
        if (next) return click(next) && 'next-lesson';
        return null;
      }
