// Fix: paste a prompt that let you down, see why, get a rewrite, and watch a
// real model run both versions.
import { h, icon } from './dom.js';
import { renderMarkdown } from './markdown.js';

async function post(path, body) {
  let res;
  try {
    res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error("We couldn't reach the server. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error?.message ?? 'Something went wrong on our side. Try again.');
  return data;
}

export function mountFix({ root }) {
  let prompt = '';
  let wanted = '';
  document.title = 'Fix a prompt · Nine to Fluent';

  const bar = () =>
    h('div', { class: 'lesson-bar' }, h('a', { class: 'icon-btn', href: '/', 'aria-label': 'Close Fix' }, icon('close')));

  function show(nodes) {
    root.replaceChildren(bar(), nodes);
    window.scrollTo(0, 0);
    root.querySelector('h1')?.focus({ preventScroll: true });
  }

  function form(errorMessage = '') {
    const promptField = h('textarea', {
      id: 'fix-prompt',
      rows: '6',
      maxlength: '2000',
      placeholder: 'Paste the prompt that let you down',
      'aria-describedby': 'fix-prompt-help',
      oninput: () => (prompt = promptField.value),
    });
    promptField.value = prompt;
    const wantedField = h('textarea', {
      id: 'fix-wanted',
      class: 'is-short',
      rows: '2',
      maxlength: '300',
      placeholder: 'A short email my team will actually read',
      oninput: () => (wanted = wantedField.value),
    });
    wantedField.value = wanted;
    const status = h('p', { class: 'status', role: 'status' });
    const button = h('button', { class: 'btn', type: 'submit' }, 'Fix it');

    show(
      h(
        'form',
        {
          class: 'stage',
          novalidate: true,
          onsubmit: async (event) => {
            event.preventDefault();
            if (!promptField.value.trim()) {
              status.replaceChildren('Paste a prompt first, then fix it.');
              promptField.focus();
              return;
            }
            button.disabled = true;
            promptField.readOnly = wantedField.readOnly = true;
            status.replaceChildren(h('span', { class: 'dot' }), 'Reading your prompt');
            try {
              result(await post('/api/fix', { prompt: promptField.value, wanted: wantedField.value }));
            } catch (error) {
              form(error.message);
            }
          },
        },
        h(
          'div',
          { class: 'stage-head' },
          h('p', { class: 'eyebrow' }, 'Fix'),
          h('h1', { tabindex: '-1' }, "Paste a prompt that didn't work."),
          h('p', null, "We'll say why it fell short, rewrite it, and run both on a real model so you can compare."),
        ),
        errorMessage && h('div', { class: 'card alert', role: 'alert' }, h('p', null, errorMessage)),
        h(
          'div',
          { class: 'field' },
          h('label', { for: 'fix-prompt' }, 'Your prompt'),
          promptField,
          h('p', { class: 'help', id: 'fix-prompt-help' }, "Leave out anything private. We send it to an AI model to run it."),
        ),
        h('div', { class: 'field' }, h('label', { for: 'fix-wanted' }, 'What you wanted back (optional)'), wantedField),
        status,
        h('div', { class: 'actions' }, button),
        h('p', { class: 'help' }, 'Free, no account. 5 fixes a day.'),
      ),
    );
  }

  function outputCard(label, text, fixId, which, win) {
    const body = h('div', { class: 'run-slot' }, h('p', { class: 'status', role: 'status' }, h('span', { class: 'dot' }), 'Running on a real model'));
    const load = async () => {
      try {
        const run = await post('/api/fix/run', { fixId, which });
        body.replaceChildren(renderMarkdown(run.output));
      } catch (error) {
        body.replaceChildren(
          h('p', { class: 'help', role: 'alert' }, error.message),
          h(
            'button',
            {
              class: 'btn is-outline',
              type: 'button',
              onclick: () => {
                body.replaceChildren(h('p', { class: 'status', role: 'status' }, h('span', { class: 'dot' }), 'Running on a real model'));
                load();
              },
            },
            'Run it again',
          ),
        );
      }
    };
    load();
    return h(
      'div',
      { class: `card${win ? ' is-win' : ' is-quiet'}` },
      h('p', { class: 'card-label' }, label),
      h('p', { class: 'mono' }, text),
      h('hr', { class: 'divider' }),
      h('p', { class: 'card-label' }, 'What the AI gave back'),
      body,
    );
  }

  function result(fix) {
    const copy = h(
      'button',
      {
        class: 'btn',
        type: 'button',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(fix.rewrite);
            copy.textContent = 'Copied';
          } catch {
            copy.textContent = 'Select the rewrite above to copy it';
          }
        },
      },
      'Copy the rewrite',
    );
    show(
      h(
        'div',
        { class: 'stage' },
        h(
          'div',
          { class: 'stage-head' },
          h('p', { class: 'eyebrow' }, 'Fix'),
          h('h1', { tabindex: '-1' }, 'Why it fell short'),
          h('ul', { class: 'reasons' }, fix.reasons.map((reason) => h('li', null, reason))),
        ),
        h(
          'div',
          { class: 'compare' },
          outputCard('Your prompt', prompt.trim(), fix.fixId, 'before', false),
          outputCard('The rewrite', fix.rewrite, fix.fixId, 'after', true),
        ),
        h('p', { class: 'help' }, 'Both were run just now, so your prompt may come back a little different from last time.'),
        fix.caveat && h('div', { class: 'card limits' }, h('p', { class: 'card-label' }, 'To be honest'), h('p', null, fix.caveat)),
        h(
          'div',
          { class: 'actions' },
          copy,
          h(
            'button',
            {
              class: 'btn is-ghost',
              type: 'button',
              onclick: () => {
                prompt = wanted = '';
                form();
              },
            },
            'Fix another',
          ),
        ),
        h('p', { class: 'help' }, fix.left === 1 ? '1 free fix left today.' : `${fix.left} free fixes left today.`),
        h(
          'a',
          { class: 'next-link', href: '/lesson/u2-task' },
          h('span', null, h('strong', null, 'Want to write it right first time?'), ' The first lesson takes about 5 minutes.'),
          icon('arrow', 18),
        ),
      ),
    );
  }

  form();
}
