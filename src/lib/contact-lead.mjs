const CONTACT_FIELDS = ['name', 'email', 'service', 'message', 'bot-field'];

function normalized(text) {
  return String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function prepareExplicitLead(text, lang = 'cs') {
  const clean = normalized(text);
  // An informational question, earlier chat history, or a request not to send
  // is never a signal to prepare a lead. The form controls the actual submit.
  if (/\b(?:neposilej|neodesilej|nechci|nepoptavam|nezavazne se ptam|do not|don't|not looking)\b/u.test(clean)) return null;

  if (/\b(?:chci vedet|chci se zeptat|rad bych vedel|rada bych vedela|proc|rekni mi|tell me|i want to know|i'm wondering|how does|how do i)\b/u.test(clean)) return null;
  if (/^(?:muzete mi|muzes mi|prosim|can you|could you|please)\s+(?:prosim\s+)?(?:rict|popsat|objasnit|poradit|vysvetlit|tell|explain)\b/u.test(clean)) return null;

  const start = /^(?:(?:dobry den|ahoj|hi|hello)[,.! ]+)?(?:(?:chtel(?:a)? bych|rad(?:a)? bych|chci|potrebuji|muzete mi|muzes mi|prosim|mam zajem o)\b|(?:priprav|pripravte|otevri|otevrete|posli|odesli|poptavam)\b|(?:i would like to|i'd like to|i want to|i am interested in|i'm interested in|please|can you|could you)\b)/u;
  const goal = /\b(?:poptav\w*|objednav\w*|objednat|rezerv\w*|domluvit|kontaktovat|kontaktni formular|zajem o|book|hire|request a quote|inquiry|contact form|contact lukas|work with you)\b/u;
  if (!start.test(clean) || !goal.test(clean)) return null;

  const service = /\bautomatiz\w*|\bautomation\b/u.test(clean) ? 'automatizace'
    : /\b(?:web\w*|ai|chatbot\w*|agent\w*)\b/u.test(clean) ? 'ai'
    : /\b(?:focen\w*|foto\w*|portret\w*|photograph\w*|shoot)\b/u.test(clean) ? 'fotografie'
    : 'konzultace';
  return {
    service,
    reply: lang === 'en'
      ? 'I’ll open the contact form. Add your message and contact details there. Nothing is sent until you submit the form.'
      : 'Otevřu kontaktní formulář. Zprávu a kontaktní údaje vyplň přímo tam. Nic se neodešle, dokud formulář sám neodešleš.',
  };
}

export async function submitContactLead(formData, { fetch: send, track, agentLead = false }) {
  const params = new URLSearchParams({ 'form-name': 'contact' });
  for (const field of CONTACT_FIELDS) {
    const value = formData.get(field);
    if (typeof value === 'string') params.set(field, value);
  }
  const response = await send('/', {
    method: 'POST',
    body: params.toString(),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json, text/html;q=0.9',
    },
  });
  if (response.ok && agentLead) track?.('lead_sent', 'send_inquiry');
  return response;
}
