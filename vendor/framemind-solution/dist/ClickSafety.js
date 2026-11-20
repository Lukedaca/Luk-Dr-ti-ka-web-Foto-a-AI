// Pojistka autonomního klikání GhostPilota (oprava v 2.8.0, 18. 11. 2026).
//
// GhostPilot kliká na hostitelské stránce bez potvrzení uživatele. Rozbalit akordeon,
// přepnout záložku nebo otevřít menu je v pořádku; odeslat formulář, udělit souhlas,
// zaplatit, smazat nebo se přihlásit za návštěvníka NIKDY. Na cizím webu nevíme, co
// tlačítko dělá, proto platí výčet „co nesmí“ a výjimky jen pro prvky, které jsou
// samy od sebe bezpečné (<details>, záložky), nebo které vlastník webu výslovně povolil
// atributem `data-fm-action`.
//
// Duck-typed (tagName/getAttribute/parentElement), aby fungovalo i v testech bez DOM.
const COMMIT_WORDS_RE = new RegExp([
    'odesl', 'odeslat', 'odesli', 'submit', 'send',
    'potvrd', 'confirm',
    'souhlas', 'prijmout', 'prijmi', 'akceptuj', 'accept', 'agree', 'consent', 'cookie',
    'zaplat', 'plat(?:ba|it)', 'pay', 'checkout', 'pokladn',
    'koupit', 'kup(?:te|it)?\\b', 'buy', 'objedn', 'order',
    'kosik', 'cart', 'basket',
    'smaz', 'delete', 'odstran', 'remove', 'zrusit', 'cancel',
    'odhlas', 'logout', 'log out', 'sign out',
    'prihlas', 'login', 'log in', 'sign in', 'registr', 'register', 'sign up', 'signup',
    'odebirat', 'subscribe', 'newsletter',
    'hlasovat', 'vote', 'rezerv', 'reserve', 'book',
].map((w) => `\\b${w}`).join('|'), 'i');
const UNSAFE_INPUT_TYPES = new Set(['submit', 'image', 'reset', 'checkbox', 'radio', 'file']);
function fold(text) {
    return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
function attr(el, name) {
    const value = typeof (el === null || el === void 0 ? void 0 : el.getAttribute) === 'function' ? el.getAttribute(name) : null;
    return value == null ? null : String(value);
}
function insideForm(el) {
    if (el === null || el === void 0 ? void 0 : el.form)
        return true;
    let cur = el === null || el === void 0 ? void 0 : el.parentElement;
    for (let depth = 0; cur && depth < 40; depth++) {
        if (String(cur.tagName || '').toUpperCase() === 'FORM')
            return true;
        cur = cur.parentElement;
    }
    return false;
}
/** Popisky prvku, podle kterých se pozná, co tlačítko udělá. */
function describe(el) {
    return fold([
        el === null || el === void 0 ? void 0 : el.textContent,
        attr(el, 'aria-label'),
        attr(el, 'title'),
        attr(el, 'value'),
        attr(el, 'name'),
        attr(el, 'id'),
        attr(el, 'class'),
    ].filter(Boolean).join(' ').replace(/[-_]+/g, ' '));
}
/**
 * true = GhostPilot na prvek sám kliknout nesmí (odeslání, souhlas, platba, mazání,
 * přihlášení, telefonát, stažení…). Highlight a scroll na něj dál fungují.
 */
export function isUnsafeAutonomousClick(el) {
    if (!el)
        return true;
    const tag = String(el.tagName || '').toUpperCase();
    // Vlastník webu akci výslovně povolil.
    if (attr(el, 'data-fm-action'))
        return false;
    // Rozbalení <details> nic neodesílá (clickElement u nich jen nastaví `open`).
    if (tag === 'DETAILS' || tag === 'SUMMARY')
        return false;
    if (tag === 'INPUT') {
        const type = (attr(el, 'type') || 'text').toLowerCase();
        if (UNSAFE_INPUT_TYPES.has(type))
            return true;
    }
    if (tag === 'BUTTON') {
        const type = (attr(el, 'type') || '').toLowerCase();
        if (type === 'submit' || type === 'reset')
            return true;
        // <button> bez type uvnitř formuláře je výchozí submit.
        if (!type && insideForm(el))
            return true;
    }
    if (tag === 'A') {
        const href = (attr(el, 'href') || '').trim().toLowerCase();
        if (/^(?:tel|mailto|sms|javascript):/.test(href))
            return true;
        if (attr(el, 'download') !== null)
            return true;
    }
    // Záložka jen přepíná zobrazení.
    if ((attr(el, 'role') || '').toLowerCase() === 'tab')
        return false;
    return COMMIT_WORDS_RE.test(describe(el));
}
//# sourceMappingURL=ClickSafety.js.map