import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { prepareExplicitLead } from '../src/lib/contact-lead.mjs';

test('informační dotazy, nesouhlas a obyčejné ano nespouštějí lead', () => {
  for (const text of [
    'Jaké vybavení používá Lukáš při focení?',
    'Ve kterém městě Lukáš působí?',
    'What kinds of photography does Lukáš offer, and where is he based?',
    'Kolik stojí portrétní focení?',
    'Kde najdu kontaktní formulář?',
    'Chci vědět, jak funguje poptávka.',
    'Můžeš mi prosím říct, jak probíhá objednávka?',
    'Can you tell me how to book a shoot?',
    'Ano, odešli.',
    'Chci poptávku, ale nic neodesílej.',
    "I don't want to book a shoot.",
  ]) assert.equal(prepareExplicitLead(text), null, text);
});

test('výslovná poptávka otevře formulář bez kopírování kontaktu nebo chatu', () => {
  const cs = prepareExplicitLead('Chci si objednat portrétní focení, jana@example.invalid');
  assert.equal(cs?.service, 'fotografie');
  assert.match(cs.reply, /Nic se neodešle/);
  assert.doesNotMatch(JSON.stringify(cs), /jana@example/);
  assert.equal(prepareExplicitLead('Můžete mi připravit poptávku na nový web?')?.service, 'ai');
  assert.match(prepareExplicitLead('I would like to book a photo shoot.', 'en')?.reply, /Nothing is sent/);
});

test('chat neobsahuje dopravu přepisů ani nástroj k odeslání formuláře', async () => {
  const read = (file) => readFile(new URL(file, import.meta.url), 'utf8');
  const [chat, html, form] = await Promise.all([read('../src/js/chatbot.js'), read('../index.html'), read('../src/js/contact.js')]);
  assert.doesNotMatch(chat, /chatbotSendTranscript|chatbotResetInactivity|chatbotPostAgentForm|chatbotBuildConversationSummary|send_inquiry\s*:/);
  assert.doesNotMatch(html, /name="lukas-ai-agent"/);
  assert.match(form, /if \(!e\.isTrusted \|\| !contactForm\.action\) return;/);
  assert.match(form, /await submitContactLead\(new FormData\(contactForm\)/);
});
