import assert from 'node:assert/strict';
import test from 'node:test';

import { InPageActionDispatcher, collectDomInteractiveTargets } from '../dist/index.js';
import { isUnsafeAutonomousClick } from '../dist/ClickSafety.js';

// Minimální duck-typed DOM: pojistka nesmí záviset na konkrétní implementaci DOM.
function el(tagName, attrs = {}, textContent = '', parentElement = null) {
  const node = {
    tagName: tagName.toUpperCase(),
    id: attrs.id || '',
    textContent,
    parentElement,
    clicked: 0,
    getAttribute: (k) => (k in attrs ? String(attrs[k]) : null),
    hasAttribute: (k) => k in attrs,
    click() { node.clicked += 1; },
    scrollIntoView() {},
    classList: { add() {}, remove() {}, contains: () => false },
  };
  return node;
}

test('ClickSafety: odesílací, souhlasová a platební tlačítka GhostPilot neklikne', () => {
  const form = el('form');
  const unsafe = [
    el('button', { 'data-fm-action': 'nabor', type: 'submit' }, 'Odeslat přihlášku'),
    el('button', { 'data-fm-action': 'cookies', type: 'button' }, 'Souhlasím'),
    el('button', { role: 'tab', type: 'button' }, 'Zaplatit'),
    el('button', { role: 'switch' }, 'Marketing'),
    el('button', { id: 'send', type: 'submit' }, 'Pokračovat'),
    el('button', { id: 'plain' }, 'Další', form), // bez type ve formuláři = submit
    el('input', { type: 'submit', value: 'Odeslat' }),
    el('input', { type: 'checkbox', id: 'gdpr' }),
    el('button', { id: 'cookie-accept', type: 'button' }, 'Přijmout vše'),
    el('button', { id: 'x1', type: 'button' }, 'Souhlasím'),
    el('button', { id: 'pay', type: 'button' }, 'Zaplatit'),
    el('button', { id: 'cart', type: 'button' }, 'Přidat do košíku'),
    el('button', { id: 'del', type: 'button' }, 'Smazat účet'),
    el('button', { id: 'nl', type: 'button' }, 'Odebírat novinky'),
    el('button', { id: 'login', type: 'button' }, 'Přihlásit se'),
    el('a', { href: 'tel:+420123456789' }, 'Zavolat'),
    el('a', { href: 'mailto:a@b.cz' }, 'Napsat e-mail'),
    el('a', { href: '/soubor.pdf', download: '' }, 'Stáhnout'),
    el('button', { id: 'b', type: 'button', 'aria-label': 'Accept cookies' }, ''),
  ];
  for (const node of unsafe) {
    assert.equal(isUnsafeAutonomousClick(node), true, `${node.tagName} ${node.textContent || node.getAttribute('aria-label') || node.getAttribute('type')}`);
  }
});

test('ClickSafety: záložky, akordeony, běžná tlačítka a výslovně povolené akce projdou', () => {
  const form = el('form');
  const safe = [
    el('button', { id: 'tab-a', role: 'tab' }, 'Muži A'),
    el('button', { 'data-filter': 'u15' }, 'U15'),
    el('summary', {}, 'Jak zrušit členství?'),
    el('details', { id: 'faq' }),
    el('button', { id: 'more', type: 'button' }, 'Zobrazit další zápasy'),
    el('button', { id: 'toggle', type: 'button', 'aria-expanded': 'false' }, 'Menu'),
    el('button', { type: 'button' }, 'Další', form), // type=button ve formuláři neodesílá
    el('a', { href: '/tym/57-muzi-a' }, 'Muži A'),
    el('button', { 'data-fm-action': 'nabor', type: 'button' }, 'Zobrazit podrobnosti'),
  ];
  for (const node of safe) {
    assert.equal(isUnsafeAutonomousClick(node), false, `${node.tagName} ${node.textContent}`);
  }
});

test('ClickSafety: clickElement nebezpečný prvek neklikne a vrátí false', () => {
  const dispatcher = new InPageActionDispatcher();
  const submit = el('button', { id: 'send', type: 'submit' }, 'Odeslat');
  const tab = el('button', { id: 'tab', role: 'tab' }, 'Program');
  const scope = { document: { getElementById: () => null, querySelector: () => null } };

  assert.equal(dispatcher.clickElement(submit, { highlight: false }, scope), false);
  assert.equal(submit.clicked, 0);
  assert.equal(dispatcher.clickElement(tab, { highlight: false }, scope), true);
  assert.equal(tab.clicked, 1);

  const chained = dispatcher.dispatchAction({ id: 'a1', tool: 'click_element', args: { selector: submit } }, scope);
  assert.equal(chained, false);
  assert.equal(submit.clicked, 0);
});

test('ClickSafety: DOM Action Graph nenabízí odesílací tlačítka jako cíle', () => {
  const submit = el('button', { id: 'send-form', type: 'submit' }, 'Odeslat formulář');
  const consent = el('button', { id: 'consent', type: 'button' }, 'Souhlasím s podmínkami');
  const more = el('button', { id: 'show-more', type: 'button' }, 'Zobrazit další');
  const doc = {
    querySelectorAll: (sel) => (sel === '[data-fm-action], button[id]' ? [submit, consent, more] : []),
  };
  const targets = collectDomInteractiveTargets(doc);
  assert.deepEqual(targets.map((t) => t.selector), ['#show-more']);
});
