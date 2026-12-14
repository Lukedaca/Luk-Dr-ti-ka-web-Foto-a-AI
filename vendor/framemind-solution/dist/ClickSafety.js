// Pojistka autonomního klikání GhostPilota (oprava v 2.8.0, 18. 11. 2026).
//
// GhostPilot kliká na hostitelské stránce bez potvrzení uživatele. Rozbalit akordeon,
// přepnout záložku nebo otevřít menu je v pořádku; odeslat formulář, udělit souhlas,
// zaplatit, smazat nebo se přihlásit za návštěvníka NIKDY. Na cizím webu nevíme, co
// tlačítko dělá. Ani označení vlastníkem webu nesmí přebít zákaz.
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
export function canWriteField(el) {
    var _a, _b;
    const tag = (_a = el.tagName) === null || _a === void 0 ? void 0 : _a.toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA')
        return false;
    if (el.isConnected === false || el.disabled || el.readOnly || ((_b = el.matches) === null || _b === void 0 ? void 0 : _b.call(el, ':disabled')))
        return false;
    if (attr(el, 'aria-disabled') === 'true' || attr(el, 'aria-readonly') === 'true')
        return false;
    const type = (attr(el, 'type') || el.type || 'text').toLowerCase();
    if (tag === 'INPUT' && !['text', 'search', 'email', 'tel', 'url'].includes(type))
        return false;
    const hints = ['autocomplete', 'name', 'id', 'aria-label', 'placeholder']
        .map(key => attr(el, key) || '').join(' ');
    return !/(?:password|heslo|one.time|otp|passcode|credit.card|card.number|cc-|cvv|cvc|iban|\bpin\b|rodne.cislo|token)/i.test(fold(hints));
}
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
    var _a, _b;
    if (!el)
        return true;
    const tag = String(el.tagName || '').toUpperCase();
    if (el.isConnected === false || el.disabled || attr(el, 'aria-disabled') === 'true')
        return true;
    if (['LABEL', 'FORM', 'IFRAME'].includes(tag))
        return true;
    const role = (attr(el, 'role') || '').toLowerCase();
    if (['checkbox', 'radio', 'switch', 'menuitemcheckbox', 'menuitemradio'].includes(role))
        return true;
    const control = (_b = (_a = el.parentElement) === null || _a === void 0 ? void 0 : _a.closest) === null || _b === void 0 ? void 0 : _b.call(_a, 'button, input, a, label, [role="button"], [role="checkbox"], [role="switch"], [role="radio"]');
    if (control && control !== el && isUnsafeAutonomousClick(control))
        return true;
    // Rozbalení <details> nic neodesílá (clickElement u nich jen nastaví `open`).
    if (tag === 'DETAILS' || tag === 'SUMMARY')
        return false;
    if (tag === 'INPUT') {
        const type = (attr(el, 'type') || 'text').toLowerCase();
        if (type !== 'button')
            return true;
    }
    if (tag === 'BUTTON') {
        const type = (attr(el, 'type') || '').toLowerCase();
        if (type === 'submit' || type === 'reset')
            return true;
        // <button> bez type uvnitř formuláře je výchozí submit.
        if (type !== 'button' && insideForm(el))
            return true;
    }
    if (tag === 'A') {
        const href = (attr(el, 'href') || '').trim().toLowerCase();
        if (/^[a-z][a-z0-9+.-]*:/i.test(href.replace(/\s/g, '')) && !/^https?:/.test(href))
            return true;
        if (attr(el, 'download') !== null)
            return true;
    }
    return COMMIT_WORDS_RE.test(describe(el));
}
//# sourceMappingURL=ClickSafety.js.map