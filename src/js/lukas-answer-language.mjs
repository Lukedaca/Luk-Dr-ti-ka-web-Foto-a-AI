// Jádro pozná záměr i v cizím jazyce, ale nepřekládá. Když nemá hotový text v jazyce dotazu,
// vrátí českou větu a ohlásí to v `translationMode`. Používá prohlížeč i netlify/functions/chat.mjs,
// aby obě strany rozhodovaly stejně.

/** Ověřená odpověď, kterou jde rovnou ukázat v jazyce návštěvníka. */
export function isReadyLocalAnswer(result) {
  if (!result || result.reason !== 'known' || !result.text) return false;
  // Odmítnutí nebezpečného dotazu k modelu nepouštíme v žádném jazyce.
  return result.intent === 'safety_refusal' || result.translationMode !== 'needs-verified-translation';
}

/** Dotaz v cizím jazyce, na který hotové české věty nepatří. */
export function isForeignQuestion(result) {
  return result?.translationMode === 'needs-verified-translation';
}
