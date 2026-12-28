/**
 * chatbot.js - Lukas AI public + agent workbench experience
 * Shared state (window.aiChat) drives both hero chat and floating widget.
 */
import {
  SafetyShield,
  hasExplicitUiActionIntent,
  findSiteLinkIntent,
  collectDomSiteLinks,
  PendingNavigationManager,
  PendingActionCoordinator,
  extractProfileSiteLinks,
  InPageActionDispatcher,
  GhostPilotOverlay,
  PageContextSensor,
  resolveDeicticReference,
  verifyAnswerAgainstLiveDom,
  TurnTakingController,
  registerFrameMindWebMcpTools,
  collectDomInteractiveTargets,
  findInteractiveTargetIntent,
} from '../../vendor/framemind-solution/dist/index.js';
import { createLukasEngine, LUKAS_PROFILE, snapshot } from '../config/lukas.mjs';
import { isForeignQuestion, isReadyLocalAnswer } from './lukas-answer-language.mjs';
import {
  buildLukasKnowledgeGraph,
  synthesizeLukasDialogue,
  handleLukasConversationalTurn,
  createLukasDiscourseContext,
} from './lukas-nlg-engine.mjs';
import { extractPcmFromBytes } from '../lib/tts-guard.mjs';
import { cleanTextForSpeech } from '../lib/speech-text.mjs';
import { prepareExplicitLead } from '../lib/contact-lead.mjs';
import { createAgentTracker, OWN_ANALYTICS_ENDPOINT } from '../lib/agent-analytics.mjs';

;(function chatbotIIFE() {
  'use strict';

  var chatbotAnalytics = createAgentTracker({ endpoint: OWN_ANALYTICS_ENDPOINT });
  var chatbotTrack = chatbotAnalytics.track;

  var lukasEngine = null;
  function chatbotGetLukasEngine() {
    if (!lukasEngine) {
      lukasEngine = createLukasEngine();
    }
    return lukasEngine;
  }

  var lukasNlgGraph = null;
  function chatbotGetLukasNlgGraph() {
    if (!lukasNlgGraph) {
      lukasNlgGraph = buildLukasKnowledgeGraph(snapshot);
    }
    return lukasNlgGraph;
  }
  var lukasDiscourseContext = createLukasDiscourseContext();
  var pendingNavManager = new PendingNavigationManager();
  var actionCoordinator = new PendingActionCoordinator();
  var actionDispatcher = new InPageActionDispatcher();
  var ghostOverlay = typeof document !== 'undefined'
    ? new GhostPilotOverlay({
        locale: chatbotLanguage() === 'en' ? 'en' : 'cs',
        onUndo: function() {
          actionDispatcher.undoLastActionAsync().then(function() {
            chatbotSyncUndoBanner();
          });
        },
        onTakeover: function() {
          chatbotCancelActions();
        },
      })
    : null;
  var pageContextSensor = typeof document !== 'undefined' ? new PageContextSensor() : null;
  if (pageContextSensor) pageContextSensor.start();
  var turnTaking = new TurnTakingController(actionCoordinator, function() {
    if (typeof chatbotStopSpeech === 'function') chatbotStopSpeech();
  });
  if (typeof window !== 'undefined') {
    try {
      registerFrameMindWebMcpTools({
        engine: chatbotGetLukasEngine(),
        dispatcher: actionDispatcher,
        prefix: 'lukas_ai',
      });
    } catch (e) {}
  }
  var chatbotTurn = 0;
  var chatbotRequest = null;
  var chatbotVoiceSession = null;
  var chatbotSpeechController = null;
  var chatbotCueSentenceIdx = 0;

  var CHATBOT_API_URL = '/.netlify/functions/chat';
  var CHATBOT_TTS_API_URL = '/.netlify/functions/tts';
  // Experiment: streaming TTS (SSE chunky → gapless scheduling). Fallback na one-shot výše.
  var CHATBOT_TTS_STREAM_ENABLED = true;
  var CHATBOT_TTS_STREAM_URL = '/.netlify/functions/tts-stream';
  var CHATBOT_DEFAULT_MODE = 'talk';
  var CHATBOT_ALLOWED_MODES = { talk: true, think: true, build: true };
  var CHATBOT_SESSION_ID_KEY = 'lukas_ai_session_id';
  var CHATBOT_VISITOR_ID_KEY = 'lukas_ai_visitor_id';
  var CHATBOT_MEMORY_CONSENT_KEY = 'lukas_ai_memory_consent';
  var CHATBOT_MEMORY_PROMPT_KEY = 'lukas_ai_memory_prompted';
  var CHATBOT_CAN_NATIVE_SPEAK = false;
  var CHATBOT_CAN_SERVER_TTS = !!((window.AudioContext || window.webkitAudioContext) && window.fetch);
  var CHATBOT_CAN_SPEAK = !!CHATBOT_CAN_SERVER_TTS;
  var CHATBOT_TTS_SAMPLE_RATE = 24000;
  var CHATBOT_TTS_FIRST_STRONG_MIN = 18;
  var CHATBOT_TTS_FIRST_SOFT_MIN = 52;
  var CHATBOT_TTS_FIRST_HARD_MAX = 160;
  var CHATBOT_TTS_NEXT_STRONG_MIN = 48;
  var CHATBOT_TTS_NEXT_SOFT_MIN = 140;
  var CHATBOT_TTS_NEXT_HARD_MAX = 300;
  var CHATBOT_FAST_NATIVE_VOICE_KEY = 'lukas_ai_fast_native_voice';

  function chatbotText(path, fallback) {
    return typeof window.ldGetText === 'function' ? window.ldGetText(path, fallback) : fallback;
  }

  function chatbotNormalizeMode(mode) {
    return CHATBOT_ALLOWED_MODES[mode] ? mode : CHATBOT_DEFAULT_MODE;
  }

  function chatbotLanguage() {
    return typeof window.ldGetLanguage === 'function' ? window.ldGetLanguage() : 'cs';
  }

  function chatbotLocale() {
    var isEn = chatbotLanguage() === 'en';
    return {
      welcome: isEn
        ? 'Hi, I am Lukas AI – AI Hybrid Agent. I can chat with you, think through your request and immediately prepare a mini output. You can write in English or Czech and you can also talk to me by voice.'
        : 'Ahoj, jsem Lukáš AI – AI Hybridní Agent. Umím si s tebou povídat, promyslet zadání a rovnou připravit mini výstup. Můžeš psát česky i anglicky a můžeš se mnou i mluvit hlasem.',
      modeMeta: {
        talk: {
          label: 'Talk',
          badge: isEn ? 'AI Hybrid Agent' : 'AI Hybridní Agent',
          helper: isEn
            ? 'Talk to me like a digital version of Lukas. English when needed, Czech by default.'
            : 'Povídej si se mnou jako s digitální verzí Lukáše. Česky defaultně, anglicky podle potřeby.',
          replies: isEn
            ? [
                { text: 'What do you do?', value: 'What exactly do you do and how do you help people?' },
                { text: 'Reply by voice', value: 'Please reply by voice while I keep typing.' },
                { text: 'Show portfolio', value: 'Show me the portfolio and tell me what stands out most.' },
                { text: 'Photography', value: 'What photography services do you offer?' },
                { text: 'Fotograf AI', value: 'Explain Fotograf AI to me in simple terms.' }
              ]
            : [
                { text: 'Co přesně děláš?', value: 'Co přesně děláš a s čím lidem pomáháš?' },
                { text: 'Odpovídej hlasem', value: 'Odpovídej mi prosím hlasem, ale já budu dál psát.' },
                { text: 'Speak English', value: 'Please continue in English and tell me what you do.' },
                { text: 'Ukaž portfolio', value: 'Ukaž mi portfolio a co je na něm nejzajímavější.' },
                { text: 'Fotograf AI', value: 'Vysvětli mi lidsky, co je Fotograf AI.' }
              ]
        },
        think: {
          label: 'Think',
          badge: isEn ? 'Agent reasoning' : 'Agentní úvaha',
          helper: isEn
            ? 'I will help choose a practical direction for photography, portfolio or collaboration.'
            : 'Pomůžu vybrat praktický směr pro focení, portfolio nebo spolupráci.',
          replies: isEn
            ? [
                { text: 'Latest gallery', value: 'Show me the latest photo gallery.' },
                { text: 'Photo shoot choice', value: 'Help me choose the right type of photo shoot.' },
                { text: 'Collaboration', value: 'What is the best next step if I want to work with Lukas?' }
              ]
            : [
                { text: 'Nejnovější galerie', value: 'Ukaž mi nejnovější fotogalerii.' },
                { text: 'Výběr focení', value: 'Pomoz mi vybrat vhodný typ focení.' },
                { text: 'Spolupráce', value: 'Jaký je nejlepší další krok, když chci spolupracovat s Lukášem?' }
              ]
        },
        build: {
          label: 'Brief',
          badge: isEn ? 'Inquiry brief' : 'Poptávkový brief',
          helper: isEn
            ? 'I prepare a short non-technical brief for a shoot, portfolio or collaboration.'
            : 'Připravím krátký netechnický brief pro focení, portfolio nebo spolupráci.',
          replies: isEn
            ? [
                { text: 'Shoot brief', value: 'Create a short inquiry brief for a photo shoot.' },
                { text: 'Portfolio note', value: 'Prepare a short note about what I liked in the portfolio.' },
                { text: 'Contact message', value: 'Draft a short message for contacting Lukas about collaboration.' }
              ]
            : [
                { text: 'Brief focení', value: 'Vytvoř krátký poptávkový brief pro focení.' },
                { text: 'Poznámka k portfoliu', value: 'Připrav krátkou poznámku k tomu, co mě zaujalo v portfoliu.' },
                { text: 'Zpráva Lukášovi', value: 'Navrhni krátkou zprávu Lukášovi kvůli spolupráci.' }
              ]
        }
      },
      workbench: {
        buildSteps: isEn ? ['Understand the goal', 'Prepare a mini output', 'Suggest the next step'] : ['Pochopím cíl', 'Připravím mini výstup', 'Navrhnu další krok'],
        thinkSteps: isEn ? ['Understand context', 'Choose the best direction', 'Show recommendation'] : ['Pochopím kontext', 'Vyberu nejlepší směr', 'Ukážu doporučení'],
        talkSteps: isEn ? ['Start the conversation', 'Choose a useful direction', 'Move things forward'] : ['Navážu konverzaci', 'Vyberu užitečný směr', 'Posunu to dál']
      },
      helperNoteHtml: isEn
        ? 'Click <strong class="text-white/85 font-semibold">Talk by voice</strong> for a live voice call or enable <strong class="text-white/85 font-semibold">voice replies</strong> when you want to type and hear answers aloud. The hybrid agent works in <strong class="text-white/85 font-semibold">CZ / EN</strong>.'
        : 'Klikni na <strong class="text-white/85 font-semibold">Mluvit hlasem</strong> pro voice call nebo zapni <strong class="text-white/85 font-semibold">hlasové odpovědi</strong>, když chceš psát a slyšet odpovědi nahlas. Hybridní agent funguje v <strong class="text-white/85 font-semibold">CZ / EN</strong>.',
      voiceOutputUnsupported: isEn ? 'Voice replies unavailable' : 'Hlasové odpovědi nejsou dostupné',
      voiceOutputOn: isEn ? 'Voice replies: on' : 'Hlasové odpovědi: zapnuto',
      voiceOutputOff: isEn ? 'Voice replies: off' : 'Hlasové odpovědi: vypnuto',
      voiceShortOn: isEn ? 'Voice on' : 'Hlas zap',
      voiceShortOff: isEn ? 'Voice off' : 'Hlas vyp',
      voiceEnabledMessage: isEn ? 'Voice replies are enabled. Keep typing and I will answer aloud as well.' : 'Hlasové odpovědi jsou zapnuté. Klidně piš, budu odpovídat i nahlas.',
      voiceDisabledMessage: isEn ? 'Voice replies are disabled. I will answer only in text now.' : 'Hlasové odpovědi jsou vypnuté. Budu už jen psát.',
      voiceGeminiUnavailable: isEn ? 'Gemini TTS voice is not available right now, so I will keep replying in text.' : 'Gemini TTS hlas teď není dostupný, takže zatím odpovím textem.',
      publicAssistantBadge: isEn ? 'AI Hybrid Agent' : 'AI Hybridní Agent',
      widgetAssistantBadge: isEn ? 'AI Hybrid Agent' : 'AI Hybridní Agent',
      defaultAssistantMessage: isEn ? 'I will think it through with you and suggest the next step.' : 'Promyslím to s tebou a navrhnu další krok.',
      tour: {
        launch: isEn ? 'Live demo' : 'Živá ukázka',
        pickTitle: isEn ? 'Pick your field — the agent tailors the demo live' : 'Vyber obor — agent ukázku přizpůsobí naživo',
        pickHint: isEn ? 'Watch it talk and drive the page hands-free.' : 'Sleduj, jak mluví a sám ovládá stránku.',
        fields: isEn
          ? [
              { label: 'E-shop', value: 'online e-shop' },
              { label: 'Services', value: 'company providing services' },
              { label: 'Restaurant', value: 'restaurant / café' },
              { label: 'General demo', value: '' }
            ]
          : [
              { label: 'E-shop', value: 'e-shop' },
              { label: 'Služby', value: 'firma poskytující služby' },
              { label: 'Restaurace', value: 'restaurace / kavárna' },
              { label: 'Obecná ukázka', value: '' }
            ],
        loading: isEn ? 'Preparing your live demo…' : 'Připravuju živou ukázku…',
        badge: isEn ? 'LIVE DEMO' : 'ŽIVÁ UKÁZKA',
        stop: isEn ? 'Stop' : 'Zastavit',
        skip: isEn ? 'Skip' : 'Přeskočit',
        cancel: isEn ? 'Cancel' : 'Zrušit'
      }
    };
  }

  var CHATBOT_MODE_META = {
    talk: {
      label: 'Talk',
      badge: 'Public presence',
      helper: 'Povídej si se mnou jako s digitální verzí Lukáše. Česky defaultně, anglicky podle potřeby.',
      replies: [
        { text: 'Co přesně děláš?', value: 'Co přesně děláš a s čím lidem pomáháš?' },
        { text: 'Odpovídej hlasem', value: 'Odpovídej mi prosím hlasem, ale já budu dál psát.' },
        { text: 'Speak English', value: 'Please continue in English and tell me what you do.' },
        { text: 'Ukaž portfolio', value: 'Ukaž mi portfolio a co je na něm nejzajímavější.' },
        { text: 'Fotograf AI', value: 'Vysvětli mi lidsky, co je Fotograf AI.' }
      ]
    },
    think: {
      label: 'Think',
      badge: 'Agent reasoning',
      helper: 'Pomůžu vybrat praktický směr pro focení, portfolio nebo spolupráci.',
      replies: [
        { text: 'Nejnovější galerie', value: 'Ukaž mi nejnovější fotogalerii.' },
        { text: 'Výběr focení', value: 'Pomoz mi vybrat vhodný typ focení.' },
        { text: 'Spolupráce', value: 'Jaký je nejlepší další krok, když chci spolupracovat s Lukášem?' }
      ]
    },
    build: {
      label: 'Brief',
      badge: 'Poptávkový brief',
      helper: 'Připravím krátký netechnický brief pro focení, portfolio nebo spolupráci.',
      replies: [
        { text: 'Brief focení', value: 'Vytvoř krátký poptávkový brief pro focení.' },
        { text: 'Poznámka k portfoliu', value: 'Připrav krátkou poznámku k tomu, co mě zaujalo v portfoliu.' },
        { text: 'Zpráva Lukášovi', value: 'Navrhni krátkou zprávu Lukášovi kvůli spolupráci.' }
      ]
    }
  };

  var CHATBOT_WELCOME = 'Ahoj, jsem Lukáš AI – AI Hybridní Agent. Umím si s tebou povídat, promyslet zadání a rovnou připravit mini výstup. Můžeš psát česky i anglicky a můžeš se mnou i mluvit hlasem.';

  function chatbotWelcomeMessage() {
    return chatbotLocale().welcome;
  }

  function chatbotDefaultWorkbench(mode) {
    var locale = chatbotLocale();
    var meta = chatbotModeMeta(mode);
    var isEn = chatbotLanguage() === 'en';
    return {
      summary: meta.helper,
      intent: mode + '-mode',
      steps: mode === 'build'
        ? locale.workbench.buildSteps
        : mode === 'think'
          ? locale.workbench.thinkSteps
          : locale.workbench.talkSteps,
      artifactTitle: mode === 'build'
        ? (isEn ? 'What I can prepare' : 'Co můžu připravit')
        : (isEn ? 'What this mode can do' : 'Co tenhle režim umí'),
      artifactBody: mode === 'build'
        ? (isEn ? 'I can prepare a short non-technical brief, contact message or portfolio note.' : 'Můžu připravit krátký netechnický brief, zprávu ke kontaktu nebo poznámku k portfoliu.')
        : mode === 'think'
          ? (isEn ? 'I can help choose a sensible next step around photography, portfolio or collaboration.' : 'Můžu pomoct vybrat rozumný další krok kolem focení, portfolia nebo spolupráce.')
          : (isEn ? 'I can talk about Lukas, the projects, the portfolio and switch into an agent workflow when it makes sense.' : 'Můžu mluvit o Lukášovi, projektech, portfoliu a při správné chvíli se přepnout do agentního režimu.'),
      ctaLabel: mode === 'build' ? (isEn ? 'Prepare a brief' : 'Připravit brief') : (isEn ? 'Show latest gallery' : 'Ukázat nejnovější galerii'),
      ctaValue: mode === 'build'
        ? (isEn ? 'Create a short non-technical collaboration brief.' : 'Vytvoř krátký netechnický brief ke spolupráci.')
        : (isEn ? 'Show me the latest photo gallery.' : 'Ukaž mi nejnovější fotogalerii.')
    };
  }

  function chatbotNormalizeWorkbench(workbench, mode, message) {
    var fallback = chatbotDefaultWorkbench(mode);
    var data = workbench && typeof workbench === 'object' ? workbench : {};

    return {
      summary: typeof data.summary === 'string' && data.summary.trim() ? data.summary.trim() : fallback.summary,
      intent: typeof data.intent === 'string' && data.intent.trim() ? data.intent.trim() : fallback.intent,
      steps: Array.isArray(data.steps) && data.steps.length
        ? data.steps.filter(function(step) { return typeof step === 'string' && step.trim(); }).slice(0, 4)
        : fallback.steps,
      artifactTitle: typeof data.artifactTitle === 'string' && data.artifactTitle.trim() ? data.artifactTitle.trim() : fallback.artifactTitle,
      artifactBody: typeof data.artifactBody === 'string' && data.artifactBody.trim() ? data.artifactBody.trim() : (message || fallback.artifactBody),
      ctaLabel: typeof data.ctaLabel === 'string' && data.ctaLabel.trim() ? data.ctaLabel.trim() : fallback.ctaLabel,
      ctaValue: typeof data.ctaValue === 'string' && data.ctaValue.trim() ? data.ctaValue.trim() : fallback.ctaValue
    };
  }

  function chatbotNormalizeReplies(replies, mode) {
    if (!Array.isArray(replies) || !replies.length) {
      return chatbotModeMeta(mode).replies;
    }

    var normalized = replies
      .map(function(reply) {
        return {
          text: typeof reply.text === 'string' ? reply.text.trim().slice(0, 32) : '',
          value: typeof reply.value === 'string' ? reply.value.trim().slice(0, 180) : ''
        };
      })
      .filter(function(reply) { return reply.text && reply.value; })
      .slice(0, 3);

    return normalized.length ? normalized : chatbotModeMeta(mode).replies;
  }

  var chatbotState = {
    messages: [],
    isWidgetOpen: false,
    isHeroVisible: true,
    isProcessing: false,
    mode: CHATBOT_DEFAULT_MODE,
    workbench: chatbotDefaultWorkbench(CHATBOT_DEFAULT_MODE),
    voiceOutputEnabled: false,
    voiceOutputErrorShown: false,
    preferredSpeechLang: 'cs-CZ',
    sessionId: null,
    visitorId: null,
    memoryConsent: false
  };

  var chatbotDOM = {
    chatBtn: null,
    chatWindow: null,
    chatInput: null,
    sendBtn: null,
    closeChat: null,
    clearChat: null,
    messages: null,
    quickReplies: null,
    unreadBadge: null,
    widgetModeBadge: null,
    heroInput: null,
    heroSend: null,
    heroMessages: null,
    heroQuickReplies: null,
    heroSpeechToggle: null,
    widgetSpeechToggle: null,
    modeButtons: [],
    heroModeBadge: null,
    workbenchSummary: null,
    workbenchIntent: null,
    workbenchSteps: null,
    workbenchArtifactTitle: null,
    workbenchArtifactBody: null,
    workbenchCta: null
  };

  var chatbotUnreadCount = 0;
  var chatbotPlaybackCtx = null;
  var chatbotPlaybackSource = null;
  var chatbotNativeSpeech = window.speechSynthesis || null;
  var chatbotSpeechRequestId = 0;
  var chatbotAudioQueue = [];
  // Streaming TTS stav: sdílený kurzor pro gapless plánování + běžící zdroje + řetěz vět
  var chatbotStreamCursor = 0;
  var chatbotStreamSources = [];
  var chatbotStreamChain = Promise.resolve();
  var chatbotAudioPlaying = false;
  var chatbotStreamAbortCtrl = null;
  var chatbotWarmedUp = false;
  var chatbotTtsWarmedUp = false;

  function chatbotScrollToBottom(container) {
    if (!container) return;
    if (container.dataset.chatbotScrollPending === 'true') return;
    container.dataset.chatbotScrollPending = 'true';
    window.requestAnimationFrame(function() {
      container.dataset.chatbotScrollPending = 'false';
      container.scrollTop = container.scrollHeight;
    });
  }

  function chatbotEscapeHTML(str) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }

  function chatbotModeMeta(mode) {
    var meta = chatbotLocale().modeMeta;
    return meta[mode] || meta.talk;
  }

  function chatbotDetectVoiceOutputCommand(text) {
    if (!text) return null;
    var normalized = String(text)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

    var wantsOn = (
      /(^|\b)(zapni|zapnout|zapnete|aktivuj|aktivovat|povol|povolit|mluv|odpovidej)(\b|$)/.test(normalized) &&
      /(hlas|hlasovy|hlasove|nahlas|voice|speech)/.test(normalized)
    ) || /odpovidej mi prosim hlasem/.test(normalized);

    var wantsOff = (
      /(^|\b)(vypni|vypnout|vypnete|zrus|zrusit|stopni|zastav)(\b|$)/.test(normalized) &&
      /(hlas|hlasovy|hlasove|nahlas|voice|speech)/.test(normalized)
    );

    if (wantsOn) return 'on';
    if (wantsOff) return 'off';
    return null;
  }

  function chatbotActivateVoice() {
    if (chatbotVoiceSession) return true;
    if (!CHATBOT_CAN_SPEAK || !window.confirm(chatbotLanguage() === 'en'
      ? 'Enable AI voice for this page? Google Gemini will receive the text of spoken replies. You can turn voice off at any time.'
      : 'Zapnout AI hlas na této stránce? Google Gemini dostane text předčítaných odpovědí. Hlas můžete kdykoli vypnout.')) return false;
    chatbotVoiceSession = {};
    return true;
  }

  async function chatbotVoiceToken() {
    var session = chatbotVoiceSession;
    if (!session) throw new DOMException('Voice disabled', 'AbortError');
    if (!session.receipt || session.receipt.expiresAt < Date.now() + 5000) {
      if (!session.pending) {
        session.pending = fetch('/.netlify/functions/voice-consent', {
          method: 'POST', cache: 'no-store', redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ activated: true })
        }).then(function(res) {
          if (!res.ok) throw new Error('Voice unavailable');
          return res.json();
        }).finally(function() { session.pending = null; });
      }
      try {
        session.receipt = await session.pending;
      } catch {
        if (session === chatbotVoiceSession) {
          chatbotVoiceSession = null;
          if (chatbotState.voiceOutputEnabled) {
            chatbotSetVoiceOutput(false, { silent: true });
            chatbotShowVoiceOutputErrorOnce();
          }
        }
        throw new DOMException('Voice unavailable', 'AbortError');
      }
    }
    if (session !== chatbotVoiceSession) throw new DOMException('Voice disabled', 'AbortError');
    if (!session.receipt.token || !(session.receipt.expiresAt > Date.now())) throw new Error('Voice unavailable');
    return session.receipt.token;
  }

  async function chatbotFetchSpeech(url, text, options) {
    if (!SafetyShield.isSafeForProvider(text)) throw new DOMException('Private text', 'AbortError');
    var requestId = chatbotSpeechRequestId;
    var token = await chatbotVoiceToken();
    if (requestId !== chatbotSpeechRequestId) throw new DOMException('Speech stopped', 'AbortError');
    if (!options.signal) {
      if (!chatbotSpeechController) chatbotSpeechController = new AbortController();
      options.signal = chatbotSpeechController.signal;
    }
    options.headers['x-framemind-voice-consent'] = token;
    options.redirect = 'error';
    options.cache = 'no-store';
    return fetch(url, options);
  }

  function chatbotMakeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
  }

  function chatbotStorageGet(store, key) {
    try { return store.getItem(key); } catch (err) { return null; }
  }

  function chatbotStorageSet(store, key, value) {
    try { store.setItem(key, value); return true; } catch (err) { return false; }
  }

  function chatbotStorageRemove(store, key) {
    try { store.removeItem(key); } catch (err) { /* noop */ }
  }

  function chatbotGetSessionId() {
    if (chatbotState.sessionId) return chatbotState.sessionId;
    var existing = chatbotStorageGet(window.sessionStorage, CHATBOT_SESSION_ID_KEY);
    chatbotState.sessionId = existing || chatbotMakeId();
    chatbotStorageSet(window.sessionStorage, CHATBOT_SESSION_ID_KEY, chatbotState.sessionId);
    return chatbotState.sessionId;
  }

  function chatbotReadMemoryConsent() {
    return chatbotStorageGet(window.localStorage, CHATBOT_MEMORY_CONSENT_KEY) === 'yes';
  }

  function chatbotMemoryPromptAnswered() {
    return chatbotStorageGet(window.localStorage, CHATBOT_MEMORY_PROMPT_KEY) === 'yes';
  }

  function chatbotGetVisitorId(createIfMissing) {
    var existing = chatbotStorageGet(window.localStorage, CHATBOT_VISITOR_ID_KEY);
    if (existing || !createIfMissing) return existing || '';
    var next = chatbotMakeId();
    chatbotStorageSet(window.localStorage, CHATBOT_VISITOR_ID_KEY, next);
    return next;
  }

  function chatbotSetMemoryConsent(enabled) {
    chatbotState.memoryConsent = !!enabled;
    chatbotStorageSet(window.localStorage, CHATBOT_MEMORY_PROMPT_KEY, 'yes');
    chatbotStorageSet(window.localStorage, CHATBOT_MEMORY_CONSENT_KEY, enabled ? 'yes' : 'no');
    if (enabled) {
      chatbotState.visitorId = chatbotGetVisitorId(true);
    }
  }

  function chatbotGetTurnstileToken() {
    if (!window.lukasTurnstile || typeof window.lukasTurnstile.getToken !== 'function') {
      return Promise.resolve(null);
    }
    return window.lukasTurnstile.getToken().catch(function () { return null; });
  }

  function chatbotMemoryPayload() {
    if (!chatbotState.memoryConsent || !chatbotReadMemoryConsent()) return {};
    return {
      session_id: chatbotGetSessionId(),
      visitor_id: chatbotGetVisitorId(true),
      memory_consent: true
    };
  }

  function chatbotGuessSpeechLang(text) {
    if (!text) return chatbotState.preferredSpeechLang || 'cs-CZ';
    if (/[áčďéěíňóřšťúůýž]/i.test(text) || /\b(jsem|můžu|můžeš|ahoj|fotka|fotky|spolupráce|portfolio|chci|prosím|mluv|hlasem)\b/i.test(text)) {
      return 'cs-CZ';
    }
    if (/\b(hello|please|what|how|services|portfolio|pricing|agent|english|voice|speak|project)\b/i.test(text)) {
      return 'en-US';
    }
    return chatbotState.preferredSpeechLang || 'cs-CZ';
  }

  function chatbotBase64ToArrayBuffer(base64) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function chatbotInt16ToFloat32(int16Array) {
    var float32 = new Float32Array(int16Array.length);
    for (var i = 0; i < int16Array.length; i++) {
      float32[i] = int16Array[i] / 0x8000;
    }
    return float32;
  }

  function chatbotStopSpeech() {
    chatbotSpeechRequestId++;
    if (chatbotSpeechController) chatbotSpeechController.abort();
    chatbotSpeechController = null;
    chatbotAudioQueue = [];
    chatbotAudioPlaying = false;
    if (chatbotNativeSpeech) {
      try {
        chatbotNativeSpeech.cancel();
      } catch (err) {
        // ignore native speech cancel failures
      }
    }
    if (chatbotPlaybackSource) {
      try {
        chatbotPlaybackSource.stop(0);
      } catch (err) {
        // ignore stop errors for already-ended sources
      }
      try {
        chatbotPlaybackSource.disconnect();
      } catch (err) {
        // ignore disconnect errors
      }
      chatbotPlaybackSource = null;
    }
    chatbotStreamCursor = 0;
    if (chatbotStreamSources.length) {
      chatbotStreamSources.forEach(function (s) {
        try { s.stop(0); } catch (err) {}
        try { s.disconnect(); } catch (err) {}
      });
      chatbotStreamSources = [];
    }
    if (chatbotStreamAbortCtrl) {
      try { chatbotStreamAbortCtrl.abort(); } catch (err) {}
      chatbotStreamAbortCtrl = null;
    }
    chatbotStreamChain = Promise.resolve();
    pendingNavManager.cancel();
    actionCoordinator.cancel();
    chatbotCueSentenceIdx = 0;
  }

  function chatbotFindNativeVoice(lang) {
    if (!chatbotNativeSpeech || !chatbotNativeSpeech.getVoices) return null;
    var voices = chatbotNativeSpeech.getVoices() || [];
    if (!voices.length) return null;
    var requestedLang = String(lang || 'cs-CZ').toLowerCase();
    var langPrefix = requestedLang.slice(0, 2);
    var preferredNames = [
      'jakub', 'google cestina', 'microsoft czech', 'czech',
      'aria', 'guy', 'jenny', 'google us english', 'microsoft english'
    ];
    var bestVoice = null;
    var bestScore = -1;
    for (var i = 0; i < voices.length; i++) {
      var voice = voices[i];
      var voiceLang = String(voice.lang || '').toLowerCase();
      var voiceName = String(voice.name || '').toLowerCase();
      var score = 0;
      if (voiceLang === requestedLang) score += 80;
      if (voiceLang.slice(0, 2) === langPrefix) score += 45;
      if (voice.localService) score += 8;
      if (/natural|online|neural|enhanced|google|microsoft|apple/.test(voiceName)) score += 16;
      for (var j = 0; j < preferredNames.length; j++) {
        if (voiceName.indexOf(preferredNames[j]) !== -1) score += 22;
      }
      if (score > bestScore) {
        bestScore = score;
        bestVoice = voice;
      }
    }
    return bestScore > 0 ? bestVoice : null;
  }

  function chatbotSpeakNativeText(text, lang, requestId, interrupt) {
    return false;
  }

  function chatbotUseNativeSpeechFirst() {
    return false;
  }

  function chatbotEnsurePlaybackContext() {
    if (!CHATBOT_CAN_SERVER_TTS) return null;
    if (!chatbotPlaybackCtx || chatbotPlaybackCtx.state === 'closed') {
      var AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      chatbotPlaybackCtx = new AudioContextCtor({ sampleRate: CHATBOT_TTS_SAMPLE_RATE });
    }
    if (chatbotPlaybackCtx.state === 'suspended') {
      return chatbotPlaybackCtx.resume().then(function() {
        return chatbotPlaybackCtx;
      });
    }
    return Promise.resolve(chatbotPlaybackCtx);
  }

  function chatbotWarmPlaybackContext() {
    if (!CHATBOT_CAN_SERVER_TTS) return;
    try {
      var ctxPromise = chatbotEnsurePlaybackContext();
      if (ctxPromise && ctxPromise.catch) ctxPromise.catch(function() {});
    } catch (err) {
      // Browser can still block audio context creation outside a user gesture.
    }
  }

  function chatbotPrewarmTts() {
    if (!CHATBOT_CAN_SERVER_TTS || chatbotTtsWarmedUp) return;
    chatbotTtsWarmedUp = true;
    try {
      fetch(CHATBOT_TTS_API_URL, { method: 'GET', cache: 'no-store' }).catch(function() {
        chatbotTtsWarmedUp = false;
      });
    } catch (err) {
      chatbotTtsWarmedUp = false;
    }
  }

  function chatbotPrepareSpeechOutput() {
    chatbotWarmPlaybackContext();
    chatbotPrewarmTts();
  }

  function chatbotRequestSpeechAudio(text, lang) {
    return chatbotFetchSpeech(CHATBOT_TTS_API_URL, text, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: text,
        lang: lang
      })
    })
    .then(function(res) {
      if (!res.ok) {
        return res.json().catch(function() { return {}; }).then(function(data) {
          throw new Error(data.error || 'TTS request failed (' + res.status + ')');
        });
      }
      return res.json();
    });
  }

  function chatbotSpeakAudioPayload(speech) {
    if (!speech || !speech.audio) return;
    chatbotStopSpeech();
    chatbotState.preferredSpeechLang = speech.lang || chatbotState.preferredSpeechLang || 'cs-CZ';
    var requestId = chatbotSpeechRequestId;
    chatbotPlaySpeechAudio(speech.audio, speech.sampleRate || CHATBOT_TTS_SAMPLE_RATE, requestId)
      .catch(function(err) {
        console.error('Chatbot inline TTS playback error:', err);
      });
  }

  function chatbotDecodeAudioBuffer(audioCtx, arrayBuf, sampleRate) {
    return new Promise(function(resolve) {
      if (!audioCtx || !arrayBuf) {
        resolve(null);
        return;
      }
      try {
        var copy = arrayBuf.slice(0);
        audioCtx.decodeAudioData(copy, function(decoded) {
          resolve(decoded);
        }, function() {
          try {
            var rawBytes = new Uint8Array(arrayBuf);
            var extracted = extractPcmFromBytes(rawBytes, sampleRate || CHATBOT_TTS_SAMPLE_RATE);
            var pcmBytes = extracted.pcmBytes;
            var actualRate = extracted.sampleRate || sampleRate || CHATBOT_TTS_SAMPLE_RATE;
            var int16 = new Int16Array(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength / 2);
            var float32 = chatbotInt16ToFloat32(int16);
            var audioBuffer = audioCtx.createBuffer(1, float32.length, actualRate);
            audioBuffer.getChannelData(0).set(float32);
            resolve(audioBuffer);
          } catch (pcmErr) {
            resolve(null);
          }
        });
      } catch (err) {
        try {
          var int16 = new Int16Array(arrayBuf);
          var float32 = chatbotInt16ToFloat32(int16);
          var audioBuffer = audioCtx.createBuffer(1, float32.length, sampleRate || CHATBOT_TTS_SAMPLE_RATE);
          audioBuffer.getChannelData(0).set(float32);
          resolve(audioBuffer);
        } catch (pcmErr2) {
          resolve(null);
        }
      }
    });
  }

  function chatbotPlaySpeechAudio(base64Audio, sampleRate, requestId) {
    // Jednorázové přehrání (podporuje Azure Speech MP3 i PCM).
    return chatbotEnsurePlaybackContext().then(function(audioCtx) {
      if (!audioCtx || requestId !== chatbotSpeechRequestId) return;

      var arrayBuf = chatbotBase64ToArrayBuffer(base64Audio);
      return chatbotDecodeAudioBuffer(audioCtx, arrayBuf, sampleRate).then(function(audioBuffer) {
        if (!audioBuffer || requestId !== chatbotSpeechRequestId) return;
        var source = audioCtx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(audioCtx.destination);
        source.onended = function() {
          if (chatbotPlaybackSource === source) {
            chatbotPlaybackSource = null;
          }
        };

        chatbotPlaybackSource = source;
        if (requestId === chatbotSpeechRequestId) {
          source.start(0);
        }
      });
    });
  }

  function chatbotPlayQueuedBuffer(base64Audio, sampleRate, requestId) {
    return chatbotEnsurePlaybackContext().then(function(audioCtx) {
      if (!audioCtx || requestId !== chatbotSpeechRequestId) return;
      return new Promise(function(resolve) {
        try {
          var arrayBuf = chatbotBase64ToArrayBuffer(base64Audio);
          chatbotDecodeAudioBuffer(audioCtx, arrayBuf, sampleRate).then(function(audioBuffer) {
            if (!audioBuffer || requestId !== chatbotSpeechRequestId) {
              resolve();
              return;
            }
            var source = audioCtx.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(audioCtx.destination);
            source.onended = function() {
              if (chatbotPlaybackSource === source) chatbotPlaybackSource = null;
              resolve();
            };
            chatbotPlaybackSource = source;
            if (requestId === chatbotSpeechRequestId) {
              source.start(0);
            } else {
              resolve();
            }
          }).catch(function(err) {
            console.error('Queued playback error:', err);
            resolve();
          });
        } catch (err) {
          console.error('Queued playback error:', err);
          resolve();
        }
      });
    });
  }

  function chatbotDrainAudioQueue() {
    if (chatbotAudioPlaying) return;
    var next = chatbotAudioQueue[0];
    if (!next) return;
    if (!next.ready) return; // čekáme než dorazí TTS
    chatbotAudioQueue.shift();
    if (next.requestId !== chatbotSpeechRequestId || !next.audio) {
      chatbotDrainAudioQueue();
      return;
    }
    chatbotAudioPlaying = true;
    actionCoordinator.notifyCuePoint(chatbotCueSentenceIdx++);
    chatbotPlayQueuedBuffer(next.audio, next.sampleRate, next.requestId)
      .catch(function(err) { console.error('Queue play error:', err); })
      .then(function() {
        if (next.requestId !== chatbotSpeechRequestId) return;
        chatbotAudioPlaying = false;
        chatbotDrainAudioQueue();
        if (chatbotAudioQueue.length === 0 && !chatbotAudioPlaying) {
          actionCoordinator.notifySpeakEnd();
          pendingNavManager.flush();
        }
      });
  }

  function chatbotQueueSentenceSpeech(text, lang, requestId) {
    if (!CHATBOT_CAN_SPEAK || !text) return;
    if (chatbotUseNativeSpeechFirst() && chatbotSpeakNativeText(text, lang, requestId, false)) {
      return;
    }
    if (!CHATBOT_CAN_SERVER_TTS) return;
    if (CHATBOT_TTS_STREAM_ENABLED) { chatbotStreamEnqueueSentence(text, lang, requestId); return; }
    // Placeholder, ať se pořadí vět zachová i kdyby druhý request dorazil dřív
    var slot = { audio: null, sampleRate: CHATBOT_TTS_SAMPLE_RATE, requestId: requestId, ready: false };
    chatbotAudioQueue.push(slot);

    chatbotRequestSpeechAudio(text, lang)
      .then(function(data) {
        if (requestId !== chatbotSpeechRequestId) return;
        if (data && data.audio) {
          slot.audio = data.audio;
          slot.sampleRate = data.sampleRate || CHATBOT_TTS_SAMPLE_RATE;
        }
        slot.ready = true;
        chatbotDrainAudioQueue();
      })
      .catch(function(err) {
        if (requestId !== chatbotSpeechRequestId || err.name === 'AbortError') return;
        chatbotShowVoiceOutputErrorOnce();
        slot.ready = true;
        slot.audio = null;
        chatbotDrainAudioQueue();
      });
  }

  // ===== Streaming TTS (experiment) =====
  // Naplánuje Float32 blok na sdílený kurzor → gapless navázání chunků i vět.
  function chatbotStreamScheduleFloat32(ctx, f32, requestId) {
    if (!ctx || !f32 || !f32.length || requestId !== chatbotSpeechRequestId) return;
    var buf = ctx.createBuffer(1, f32.length, CHATBOT_TTS_SAMPLE_RATE);
    buf.getChannelData(0).set(f32);
    var src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    var startAt = Math.max(chatbotStreamCursor, ctx.currentTime + 0.03);
    try { src.start(startAt); } catch (err) { return; }
    chatbotStreamCursor = startAt + buf.duration;
    chatbotStreamSources.push(src);
    src.onended = function () {
      var i = chatbotStreamSources.indexOf(src);
      if (i >= 0) chatbotStreamSources.splice(i, 1);
      if (chatbotStreamSources.length === 0) {
        actionCoordinator.notifySpeakEnd();
        pendingNavManager.flush();
      }
    };
  }

  // Když stream selže nebo vrátí málo dat, dojde k one-shot syntéze (/tts).
  function chatbotStreamFallbackOneShot(text, lang, requestId, ctx) {
    return chatbotRequestSpeechAudio(text, lang).then(function (data) {
      if (!data || !data.audio || requestId !== chatbotSpeechRequestId) return;
      var ab = chatbotBase64ToArrayBuffer(data.audio);
      return chatbotDecodeAudioBuffer(ctx, ab, data.sampleRate).then(function(audioBuffer) {
        if (!audioBuffer || requestId !== chatbotSpeechRequestId) return;
        var f32 = audioBuffer.getChannelData(0);
        chatbotStreamScheduleFloat32(ctx, f32, requestId);
      });
    }).catch(function (err) {
      if (requestId === chatbotSpeechRequestId && err.name !== 'AbortError') chatbotShowVoiceOutputErrorOnce();
    });
  }

  // Streamuje jednu větu: PCM16 chunky z tts-stream → gapless do AudioContextu.
  function chatbotStreamOneSentence(text, lang, requestId) {
    return chatbotEnsurePlaybackContext().then(function (ctx) {
      if (!ctx || requestId !== chatbotSpeechRequestId) return;
      if (chatbotStreamCursor < ctx.currentTime) chatbotStreamCursor = ctx.currentTime + 0.05;

      if (chatbotStreamAbortCtrl) {
        try { chatbotStreamAbortCtrl.abort(); } catch (e) {}
      }
      chatbotStreamAbortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var signal = chatbotStreamAbortCtrl ? chatbotStreamAbortCtrl.signal : undefined;

      return chatbotFetchSpeech(CHATBOT_TTS_STREAM_URL, text, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text, lang: lang }),
        signal: signal
      }).then(function (res) {
        if (!res.ok || !res.body || typeof res.body.getReader !== 'function') {
          throw new Error('tts-stream http ' + res.status);
        }
        var reader = res.body.getReader();
        var leftover = null;
        var total = 0;
        var isFirstChunk = true;
        function pump() {
          return reader.read().then(function (r) {
            if (requestId !== chatbotSpeechRequestId) { try { reader.cancel(); } catch (e) {} return; }
            if (r.done) return;
            var value = r.value;
            if (value && value.length) {
              total += value.length;
              var bytes = value;
              if (leftover) {
                var merged = new Uint8Array(leftover.length + bytes.length);
                merged.set(leftover, 0);
                merged.set(bytes, leftover.length);
                bytes = merged;
                leftover = null;
              }
              if (isFirstChunk) {
                isFirstChunk = false;
                var extracted = extractPcmFromBytes(bytes, CHATBOT_TTS_SAMPLE_RATE);
                bytes = extracted.pcmBytes;
              }
              var usable = bytes.length - (bytes.length % 2);
              if (usable < bytes.length) leftover = bytes.slice(usable);
              if (usable > 0) {
                var ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + usable);
                var int16 = new Int16Array(ab);
                var f32 = chatbotInt16ToFloat32(int16);
                chatbotStreamScheduleFloat32(ctx, f32, requestId);
              }
            }
            return pump();
          });
        }
        return pump().then(function () {
          // Skoro žádné audio (model vrátil text místo zvuku) → fallback one-shot
          if (total < 1600 && requestId === chatbotSpeechRequestId) {
            return chatbotStreamFallbackOneShot(text, lang, requestId, ctx);
          }
        });
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return;
        console.warn('TTS stream → fallback:', err && err.message);
        if (requestId === chatbotSpeechRequestId) return chatbotStreamFallbackOneShot(text, lang, requestId, ctx);
      });
    });
  }

  // Zachová pořadí vět: další věta se streamuje až po dokončení té předchozí.
  function chatbotStreamEnqueueSentence(text, lang, requestId) {
    chatbotStreamChain = chatbotStreamChain.then(function () {
      if (requestId !== chatbotSpeechRequestId) return;
      return chatbotStreamOneSentence(text, lang, requestId);
    }).catch(function () {});
  }

  function chatbotShowVoiceOutputErrorOnce() {
    if (chatbotState.voiceOutputErrorShown) return;
    chatbotState.voiceOutputErrorShown = true;
    var message = chatbotLocale().voiceGeminiUnavailable;
    chatbotState.messages.push({ role: 'assistant', content: message });
    chatbotRenderBubble(chatbotDOM.heroMessages, 'assistant', message);
    chatbotRenderBubble(chatbotDOM.messages, 'assistant', message);
  }

  function chatbotUpdateSpeechToggleButtons() {
    var locale = chatbotLocale();
    var enabled = chatbotState.voiceOutputEnabled;
    var unsupported = !CHATBOT_CAN_SPEAK;
    var heroLabel = unsupported ? locale.voiceOutputUnsupported : (enabled ? locale.voiceOutputOn : locale.voiceOutputOff);
    var widgetLabel = unsupported ? 'Voice N/A' : (enabled ? locale.voiceShortOn : locale.voiceShortOff);

    [chatbotDOM.heroSpeechToggle, chatbotDOM.widgetSpeechToggle].forEach(function(button, index) {
      if (!button) return;
      button.disabled = unsupported;
      button.setAttribute('data-speech-output', enabled ? 'on' : 'off');
      button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      button.textContent = index === 0 ? heroLabel : widgetLabel;
    });

    var tourBtn = document.getElementById('hero-tour-btn');
    if (tourBtn && locale.tour) {
      var tourLabel = tourBtn.querySelector('.agent-tour-launch-label');
      if (tourLabel) tourLabel.textContent = locale.tour.launch;
    }
  }

  function chatbotSetVoiceOutput(enabled, options) {
    if (!CHATBOT_CAN_SPEAK) {
      chatbotState.voiceOutputEnabled = false;
      chatbotUpdateSpeechToggleButtons();
      return;
    }

    if (enabled && !chatbotActivateVoice()) return;
    if (!enabled) chatbotVoiceSession = null;
    else chatbotState.voiceOutputErrorShown = false;
    chatbotState.voiceOutputEnabled = !!enabled;
    chatbotUpdateSpeechToggleButtons();

    if (chatbotState.voiceOutputEnabled) {
      chatbotPrepareSpeechOutput();
    }

    if (!chatbotState.voiceOutputEnabled) {
      chatbotStopSpeech();
    }

    if (!options || !options.silent) {
      var locale = chatbotLocale();
      var confirmMessage = chatbotState.voiceOutputEnabled
        ? locale.voiceEnabledMessage
        : locale.voiceDisabledMessage;

      chatbotState.messages.push({ role: 'assistant', content: confirmMessage });
      chatbotRenderBubble(chatbotDOM.heroMessages, 'assistant', confirmMessage);
      chatbotRenderBubble(chatbotDOM.messages, 'assistant', confirmMessage);
      if (chatbotState.voiceOutputEnabled) {
        chatbotSpeakText(confirmMessage, confirmMessage);
      }
    }
  }

  function chatbotToggleVoiceOutput() {
    chatbotSetVoiceOutput(!chatbotState.voiceOutputEnabled);
  }

  function chatbotResolveVoiceDirective(action) {
    var actions = Array.isArray(action) ? action : (action ? [action] : []);
    for (var i = 0; i < actions.length; i++) {
      if (actions[i] && actions[i].type === 'voice_output') {
        return actions[i].target === 'off' ? 'off' : 'on';
      }
    }
    return null;
  }

  function chatbotSpeakText(text, langHint) {
    if (!CHATBOT_CAN_SPEAK || !chatbotState.voiceOutputEnabled || !text) return;
    if (window.aiVoice && window.aiVoice.state && window.aiVoice.state.status === 'active') return;

    if (!SafetyShield.isSafeForProvider(text)) return;
    var cleanText = cleanTextForSpeech(text);
    if (!cleanText) return;

    var lang = chatbotGuessSpeechLang(langHint || cleanText);
    chatbotState.preferredSpeechLang = lang;
    chatbotStopSpeech();

    var requestId = chatbotSpeechRequestId;
    chatbotQueueSentenceSpeech(cleanText, lang, requestId);
  }

  function chatbotSpeakStreamingSentence(sentence, langHint, requestId) {
    if (!CHATBOT_CAN_SPEAK || !chatbotState.voiceOutputEnabled || !sentence) return;
    if (window.aiVoice && window.aiVoice.state && window.aiVoice.state.status === 'active') return;
    if (!SafetyShield.isSafeForProvider(sentence)) return;
    var clean = cleanTextForSpeech(sentence);
    if (!clean || clean.length < 3) return;
    var lang = chatbotGuessSpeechLang(langHint || clean);
    chatbotState.preferredSpeechLang = lang;
    chatbotQueueSentenceSpeech(clean, lang, requestId);
  }

  function chatbotFindSpeechWordCut(text, min, max) {
    var limit = Math.min(text.length, max);
    var cut = limit;
    for (var i = limit - 1; i >= min; i--) {
      if (/\s/.test(text.charAt(i))) {
        cut = i + 1;
        break;
      }
    }
    return cut;
  }

  function chatbotExtractSpeechChunk(remainder, firstChunk) {
    var raw = String(remainder || '');
    var leading = raw.match(/^\s*/);
    var offset = leading ? leading[0].length : 0;
    var text = raw.slice(offset);
    if (!text) return null;

    var strongMin = firstChunk ? CHATBOT_TTS_FIRST_STRONG_MIN : CHATBOT_TTS_NEXT_STRONG_MIN;
    var softMin = firstChunk ? CHATBOT_TTS_FIRST_SOFT_MIN : CHATBOT_TTS_NEXT_SOFT_MIN;
    var hardMax = firstChunk ? CHATBOT_TTS_FIRST_HARD_MAX : CHATBOT_TTS_NEXT_HARD_MAX;
    var strongRe = new RegExp('^([\\s\\S]{' + strongMin + ',}?[.!?])(?=\\s|$)');
    var softRe = new RegExp('^([\\s\\S]{' + softMin + ',}?[,:;])(?=\\s|$)');
    var match = text.match(strongRe) || text.match(softRe);

    if (match && match[1]) {
      return {
        text: match[1].trim(),
        advance: offset + match[0].length
      };
    }

    if (text.length >= hardMax) {
      var cut = chatbotFindSpeechWordCut(text, Math.floor(hardMax * 0.55), hardMax);
      return {
        text: text.slice(0, cut).trim(),
        advance: offset + cut
      };
    }

    return null;
  }

  function chatbotSetMode(mode, syncReplies) {
    mode = chatbotNormalizeMode(mode);
    chatbotState.mode = mode;

    chatbotDOM.modeButtons.forEach(function(btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-agent-mode') === mode);
    });

    var meta = chatbotModeMeta(mode);
    var locale = chatbotLocale();
    if (chatbotDOM.heroModeBadge) chatbotDOM.heroModeBadge.textContent = locale.publicAssistantBadge;
    if (chatbotDOM.widgetModeBadge) chatbotDOM.widgetModeBadge.textContent = locale.widgetAssistantBadge;

    if (syncReplies !== false) {
      chatbotRenderQuickReplies(chatbotDOM.heroQuickReplies, meta.replies);
      chatbotRenderQuickReplies(chatbotDOM.quickReplies, meta.replies);
    }

    if (!chatbotState.messages.length) {
      chatbotRenderWorkbench(chatbotDefaultWorkbench(mode));
    }
  }

  function chatbotRenderWorkbench(workbench) {
    chatbotState.workbench = chatbotNormalizeWorkbench(workbench, chatbotState.mode, '');

    if (chatbotDOM.workbenchSummary) chatbotDOM.workbenchSummary.textContent = chatbotState.workbench.summary;
    if (chatbotDOM.workbenchIntent) chatbotDOM.workbenchIntent.textContent = chatbotState.workbench.intent;
    if (chatbotDOM.workbenchArtifactTitle) chatbotDOM.workbenchArtifactTitle.textContent = chatbotState.workbench.artifactTitle;
    if (chatbotDOM.workbenchArtifactBody) chatbotDOM.workbenchArtifactBody.textContent = chatbotState.workbench.artifactBody;

    if (chatbotDOM.workbenchSteps) {
      chatbotDOM.workbenchSteps.innerHTML = '';
      chatbotState.workbench.steps.forEach(function(step) {
        var li = document.createElement('li');
        li.className = 'agent-step-item';
        li.textContent = step;
        chatbotDOM.workbenchSteps.appendChild(li);
      });
    }

    if (chatbotDOM.workbenchCta) {
      chatbotDOM.workbenchCta.textContent = chatbotState.workbench.ctaLabel;
      chatbotDOM.workbenchCta.setAttribute('data-value', chatbotState.workbench.ctaValue);
    }
  }

  function chatbotRenderBubble(container, role, text) {
    if (!container) return;

    var time = new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
    var div = document.createElement('div');
    var isUser = role === 'user';

    div.className = 'chat-message mb-4 flex gap-2' + (isUser ? ' flex-row-reverse' : '');
    div.innerHTML =
      '<div class="message-avatar ' + (isUser ? 'bg-gradient-to-r from-blue-600 to-purple-600' : 'glass') + '">' + (isUser ? '\u{1F464}' : '\u{1F916}') + '</div>' +
      '<div class="flex flex-col ' + (isUser ? 'items-end' : 'items-start') + ' max-w-xs">' +
        '<div class="p-3 rounded-xl ' + (isUser ? 'bg-gradient-to-r from-blue-600 to-purple-600' : 'glass') + '">' + chatbotEscapeHTML(text) + '</div>' +
        '<div class="message-time">' + time + '</div>' +
      '</div>';

    container.appendChild(div);
    chatbotScrollToBottom(container);
  }

  function chatbotCreateAssistantStreamBubble(container) {
    if (!container) return null;
    var time = new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
    var wrap = document.createElement('div');
    wrap.className = 'chat-message mb-4 flex gap-2';

    var avatar = document.createElement('div');
    avatar.className = 'message-avatar glass';
    avatar.textContent = '\u{1F916}';

    var col = document.createElement('div');
    col.className = 'flex flex-col items-start max-w-xs';

    var bubble = document.createElement('div');
    bubble.className = 'p-3 rounded-xl glass chatbot-streaming-bubble chatbot-stream-pending';
    bubble.innerHTML = '<span class="typing-indicator-inline" aria-live="polite"><span></span><span></span><span></span></span>';

    var timeEl = document.createElement('div');
    timeEl.className = 'message-time';
    timeEl.textContent = time;

    col.appendChild(bubble);
    col.appendChild(timeEl);
    wrap.appendChild(avatar);
    wrap.appendChild(col);
    container.appendChild(wrap);
    chatbotScrollToBottom(container);
    return bubble;
  }

  function chatbotCreateStreamingBubbles() {
    var heroBubble = chatbotCreateAssistantStreamBubble(chatbotDOM.heroMessages);
    var widgetBubble = chatbotCreateAssistantStreamBubble(chatbotDOM.messages);
    var firstAppend = true;
    var queue = '';
    var displayed = '';
    var typing = false;

    function clearPending() {
      if (heroBubble) {
        heroBubble.classList.remove('chatbot-stream-pending');
        heroBubble.textContent = '';
      }
      if (widgetBubble) {
        widgetBubble.classList.remove('chatbot-stream-pending');
        widgetBubble.textContent = '';
      }
    }

    function paint() {
      if (heroBubble) heroBubble.textContent = displayed;
      if (widgetBubble) widgetBubble.textContent = displayed;
      chatbotScrollToBottom(chatbotDOM.heroMessages);
      chatbotScrollToBottom(chatbotDOM.messages);
    }

    function tick() {
      if (!queue.length) { typing = false; return; }
      typing = true;
      // Pomalý start (prvních 18 znaků), pak adaptive batching podle délky fronty
      var batch, delay;
      if (displayed.length < 18) {
        batch = 1;
        delay = 38;
      } else if (queue.length > 200) {
        batch = 3; delay = 10;
      } else if (queue.length > 80) {
        batch = 2; delay = 16;
      } else {
        batch = 1; delay = 26;
      }
      displayed += queue.slice(0, batch);
      queue = queue.slice(batch);
      paint();
      setTimeout(tick, delay);
    }

    return {
      attachTrace: function(trace) {
        if (!trace) return;
        function renderTrace(bubbleEl) {
          if (!bubbleEl || !bubbleEl.parentNode) return;
          var details = document.createElement('details');
          details.style.cssText = 'margin-top:6px;font-size:10px;opacity:0.8;font-family:monospace;';
          var summary = document.createElement('summary');
          summary.style.cssText = 'cursor:pointer;user-select:none;';
          summary.textContent = (typeof currentLang !== 'undefined' && currentLang === 'en') ? 'How agent decided' : 'Jak agent rozhodl';
          var body = document.createElement('div');
          body.style.cssText = 'margin-top:4px;padding:6px 8px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:rgba(0,0,0,0.22);line-height:1.4;';
          var lines = [
            String(trace.resolutionPath || 'local') + ' \u00b7 ' + String(trace.latencyMs != null ? trace.latencyMs : 0) + ' ms' + (trace.language ? ' \u00b7 ' + String(trace.language).toUpperCase() : '') + (trace.register && trace.register !== 'neutral' ? ' \u00b7 ' + String(trace.register) : ''),
            ((typeof currentLang !== 'undefined' && currentLang === 'en') ? 'Cloud tokens: ' : 'Cloud tokeny: ') + String(trace.cloudTokensUsed != null ? trace.cloudTokensUsed : 0) + ' \u00b7 PII: 0'
          ];
          if (trace.source && trace.source.contentHash) {
            lines.push('SHA-256: ' + String(trace.source.contentHash).slice(0, 12));
          }
          body.textContent = lines.join(' | ');
          details.appendChild(summary);
          details.appendChild(body);
          bubbleEl.parentNode.insertBefore(details, bubbleEl.nextSibling);
        }
        renderTrace(heroBubble);
        renderTrace(widgetBubble);
      },
      append: function(text) {
        if (firstAppend) { clearPending(); firstAppend = false; }
        if (!text) return;
        queue += text;
        if (!typing) tick();
      },
      replace: function(text) {
        if (firstAppend) { clearPending(); firstAppend = false; }
        text = text || '';
        var current = displayed + queue;
        if (text === current) return;
        if (text.indexOf(displayed) === 0) {
          // Server nás dohnal, jen doplň zbytek do fronty a nech typewriter dotypovat
          queue = text.slice(displayed.length);
          if (!typing) tick();
        } else {
          // Úplně jiný text → zruš typing a nastav ihned
          queue = '';
          typing = false;
          displayed = text;
          paint();
        }
      }
    };
  }

  function chatbotShowTyping(container) {
    if (!container) return;
    var existing = container.querySelector('.chatbot-typing');
    if (existing) return;

    var div = document.createElement('div');
    div.className = 'chat-message mb-4 flex gap-2 chatbot-typing';
    div.innerHTML =
      '<div class="message-avatar glass">\u{1F916}</div>' +
      '<div class="glass rounded-xl typing-indicator" aria-live="polite" aria-label="' + chatbotEscapeHTML(chatbotText('chatbot.typing', 'Hybridní agent píše...')) + '">' +
        '<span></span><span></span><span></span>' +
      '</div>';

    container.appendChild(div);
    chatbotScrollToBottom(container);
  }

  function chatbotHideTyping(container) {
    if (!container) return;
    var typing = container.querySelector('.chatbot-typing');
    if (typing) typing.remove();
  }

  function chatbotRenderQuickReplies(container, replies) {
    if (!container) return;
    container.innerHTML = '';

    if (!replies || !replies.length) {
      container.classList.add('hidden');
      return;
    }

    container.classList.remove('hidden');

    replies.forEach(function(reply) {
      var btn = document.createElement('button');
      btn.className = 'quick-reply-btn glass px-4 py-2 rounded-full text-sm mr-2 mb-2';
      btn.setAttribute('data-value', reply.value);
      btn.setAttribute('aria-label', chatbotText('chatbot.quickReplyLabel', 'Rychla odpoved') + ': ' + reply.text);
      btn.textContent = reply.text;
      btn.addEventListener('click', function() {
        chatbotHandleSend(reply.value);
      });
      container.appendChild(btn);
    });
  }

  function chatbotRemoveMemoryControls() {
    document.querySelectorAll('.chatbot-memory-card').forEach(function(el) {
      el.remove();
    });
  }

  function chatbotRenderMemoryMessage(text) {
    chatbotRenderBubble(chatbotDOM.heroMessages, 'assistant', text);
    chatbotRenderBubble(chatbotDOM.messages, 'assistant', text);
  }

  async function chatbotDeleteMemoryProfile() {
    var visitorId = chatbotGetVisitorId(false);
    chatbotSetMemoryConsent(false);
    chatbotState.visitorId = null;
    chatbotStorageRemove(window.sessionStorage, CHATBOT_SESSION_ID_KEY);
    chatbotState.sessionId = null;
    chatbotRemoveMemoryControls();
    if (visitorId) {
      try {
        var res = await fetch('/.netlify/functions/visitor-memory', {
          method: 'POST', cache: 'no-store', redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', visitor_id: visitorId, _company_website: '' })
        });
        if (!res.ok || (await res.json()).deleted !== true) throw new Error('Deletion not confirmed');
        chatbotStorageRemove(window.localStorage, CHATBOT_VISITOR_ID_KEY);
      } catch {
        chatbotRenderMemoryMessage(chatbotLanguage() === 'en'
          ? 'Memory is off. Deletion could not be confirmed. Please retry.'
          : 'Paměť je vypnutá. Smazání se nepodařilo potvrdit. Zkuste to znovu.');
        chatbotMaybeRenderMemoryControls();
        return;
      }
    }
    chatbotRenderMemoryMessage(chatbotLanguage() === 'en'
      ? 'Memory is off. The profile has been deleted.'
      : 'Paměť je vypnutá. Profil byl smazán.');
  }

  function chatbotHandleMemoryChoice(enabled) {
    chatbotSetMemoryConsent(enabled);
    chatbotRemoveMemoryControls();
    chatbotRenderMemoryMessage(enabled
      ? (chatbotLanguage() === 'en'
        ? 'Memory is on for the topic and chat mode.'
        : 'Paměť je zapnutá pro téma a režim chatu.')
      : (chatbotLanguage() === 'en'
        ? 'No problem. I will not save a visitor memory profile.'
        : 'V pohodě. Profil paměti ukládat nebudu.'));
    if (enabled) chatbotMaybeRenderMemoryControls();
  }

  function chatbotRenderMemoryCard(container) {
    if (!container) return;
    var old = container.querySelector('.chatbot-memory-card');
    if (old) old.remove();

    var isEn = chatbotLanguage() === 'en';
    var retryDelete = !chatbotState.memoryConsent && !!chatbotGetVisitorId(false);
    if (!retryDelete && !chatbotState.memoryConsent && chatbotMemoryPromptAnswered()) return;

    var card = document.createElement('div');
    card.className = 'chatbot-memory-card glass rounded-xl p-3 mb-4 text-sm';
    card.style.cssText = 'display:flex;flex-direction:column;gap:10px;border:1px solid rgba(255,255,255,0.14);';

    var text = document.createElement('div');
    text.className = 'text-white/80';
    text.textContent = retryDelete
      ? (isEn ? 'Memory is off. Retry deleting your profile.' : 'Paměť je vypnutá. Zopakujte smazání profilu.')
      : chatbotState.memoryConsent
        ? (isEn ? 'Memory is on for the topic and chat mode.' : 'Paměť je zapnutá pro téma a režim chatu.')
        : (isEn ? 'Save the topic and chat mode for up to 180 days? Google Gemini may use them to answer future questions. You can delete your profile anytime.'
          : 'Uložit téma a režim chatu až na 180 dní? Google Gemini je může použít pro další odpovědi. Profil můžete kdykoli smazat.');
    card.appendChild(text);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';

    if (chatbotState.memoryConsent || retryDelete) {
      var deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'quick-reply-btn glass px-3 py-2 rounded-full text-xs';
      deleteBtn.textContent = isEn ? 'Delete profile' : 'Smazat profil';
      deleteBtn.addEventListener('click', chatbotDeleteMemoryProfile);
      actions.appendChild(deleteBtn);
    } else {
      var yesBtn = document.createElement('button');
      yesBtn.type = 'button';
      yesBtn.className = 'quick-reply-btn glass px-3 py-2 rounded-full text-xs';
      yesBtn.textContent = isEn ? 'Remember me' : 'Pamatovat si mě';
      yesBtn.addEventListener('click', function() { chatbotHandleMemoryChoice(true); });

      var noBtn = document.createElement('button');
      noBtn.type = 'button';
      noBtn.className = 'quick-reply-btn glass px-3 py-2 rounded-full text-xs';
      noBtn.textContent = isEn ? 'Not now' : 'Ne teď';
      noBtn.addEventListener('click', function() { chatbotHandleMemoryChoice(false); });
      actions.appendChild(yesBtn);
      actions.appendChild(noBtn);
    }

    card.appendChild(actions);
    container.appendChild(card);
    chatbotScrollToBottom(container);
  }

  function chatbotMaybeRenderMemoryControls() {
    chatbotRenderMemoryCard(chatbotDOM.heroMessages);
    chatbotRenderMemoryCard(chatbotDOM.messages);
  }

  function chatbotNormalizeGalleryCategory(category) {
    var value = String(category || '').toLowerCase();
    if (value === 'all' || value === 'vse' || value === 'vše') return 'all';
    if (value === 'ai') return 'ai';
    return 'foto';
  }

  var CHATBOT_PROJECT_LINKS = {
    'sport-12': '/galerie/prerov-vs-velka-bystrice/'
  };

  function chatbotApplyPortfolioFilter(category) {
    var filter = chatbotNormalizeGalleryCategory(category);
    var buttons = document.querySelectorAll('.filter-btn, [data-filter]');
    buttons.forEach(function(btn) {
      var isActive = btn.getAttribute('data-filter') === filter;
      btn.classList.toggle('active', isActive);
      if (isActive && typeof btn.click === 'function') {
        btn.click();
      }
    });

    document.querySelectorAll('.portfolio-item').forEach(function(item) {
      var itemCategory = item.getAttribute('data-category') || '';
      item.style.display = (filter === 'all' || itemCategory === filter) ? 'block' : 'none';
    });

    var portfolio = document.getElementById('portfolio');
    if (portfolio) portfolio.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var grid = document.getElementById('portfolioGrid') || document.getElementById('portfolio-grid') || portfolio;
    if (grid) {
      grid.classList.add('ai-highlight');
      setTimeout(function() { grid.classList.remove('ai-highlight'); }, 2400);
    }
  }

  function chatbotOpenPortfolioProject(projectId) {
    var safeId = String(projectId || '').replace(/[^a-z0-9_-]/gi, '');
    if (!safeId) return;

    var portfolio = document.getElementById('portfolio');
    if (portfolio) portfolio.scrollIntoView({ behavior: 'smooth', block: 'start' });

    var card = document.querySelector('[data-project-id="' + safeId + '"]');
    if (card) {
      card.classList.add('ai-highlight');
      setTimeout(function() { card.classList.remove('ai-highlight'); }, 2400);

      var directLink = card.getAttribute('href') || card.getAttribute('data-project-link');
      if (directLink) {
        setTimeout(function() { window.location.href = directLink; }, 650);
        return;
      }

      if (typeof card.click === 'function') {
        setTimeout(function() { card.click(); }, 650);
        return;
      }
    }

    if (CHATBOT_PROJECT_LINKS[safeId]) {
      setTimeout(function() { window.location.href = CHATBOT_PROJECT_LINKS[safeId]; }, 650);
    }
  }

  var CHATBOT_SECTION_TARGETS = {
    'portfolio': {
      selectors: ['#portfolio'],
      highlight: 'portfolio-grid',
      block: 'start'
    },
    'skills': {
      selectors: ['#skills'],
      highlight: 'skills-grid',
      block: 'start'
    },
    'o-mne': {
      selectors: ['#o-mne'],
      highlight: '#o-mne',
      block: 'start'
    },
    'spoluprace': {
      selectors: ['#spoluprace'],
      highlight: '#spoluprace',
      block: 'start'
    },
    'kontakt': {
      selectors: ['#kontakt'],
      highlight: 'contact-form',
      block: 'start'
    },
    'hybridni-agent': {
      selectors: ['#hybridni-agent'],
      highlight: '#hybridni-agent',
      block: 'start'
    },
    'contact-form': {
      selectors: ['#contactForm', '#contact-form', 'form[name="contact"]'],
      highlight: 'contact-form',
      block: 'center'
    },
    'pricing': {
      selectors: ['#pricing', '[data-section="pricing"]', '#spoluprace'],
      highlight: 'pricing',
      block: 'start'
    }
  };

  var CHATBOT_SECTION_ALIASES = {
    'portfolio': 'portfolio',
    'portfolia': 'portfolio',
    'portfoliu': 'portfolio',
    'portfoliem': 'portfolio',
    'galerie': 'portfolio',
    'fotogalerie': 'portfolio',
    'fotky': 'portfolio',
    'fotografie': 'portfolio',
    'portfolio-grid': 'portfolio',
    'portfoliogrid': 'portfolio',
    'skills': 'skills',
    'dovednosti': 'skills',
    'dovednostech': 'skills',
    'schopnosti': 'skills',
    'schopnostech': 'skills',
    'skills-grid': 'skills',
    'skillsgrid': 'skills',
    'o-mne': 'o-mne',
    'omne': 'o-mne',
    'about': 'o-mne',
    'lukas': 'o-mne',
    'spoluprace': 'spoluprace',
    'spolupraci': 'spoluprace',
    'sluzby': 'spoluprace',
    'sluzbach': 'spoluprace',
    'sluzbami': 'spoluprace',
    'sluzeb': 'spoluprace',
    'kontakt': 'kontakt',
    'kontaktu': 'kontakt',
    'contact': 'kontakt',
    'formular': 'contact-form',
    'formulare': 'contact-form',
    'contactform': 'contact-form',
    'contact-form': 'contact-form',
    'cenik': 'pricing',
    'ceny': 'pricing',
    'pricing': 'pricing',
    'agent': 'hybridni-agent',
    'chat': 'hybridni-agent',
    'chatbot': 'hybridni-agent',
    'ai': 'hybridni-agent',
    'lukas-ai': 'hybridni-agent',
    'lukasai': 'hybridni-agent',
    'hybridni-agent': 'hybridni-agent',
    'hybridniagent': 'hybridni-agent'
  };

  var CHATBOT_HIGHLIGHT_TARGETS = {
    'pricing': '#pricing, [data-section="pricing"], #spoluprace',
    'portfolio-grid': '#portfolioGrid, #portfolio-grid, #portfolio',
    'portfolio': '#portfolioGrid, #portfolio-grid, #portfolio',
    'contact-form': '#contactForm, #contact-form, form[name="contact"]',
    'kontakt': '#contactForm, #contact-form, form[name="contact"], #kontakt',
    'skills-grid': '#skills-grid, #skills',
    'skills': '#skills-grid, #skills',
    'showreel': '#showreel',
    'spoluprace': '#spoluprace',
    'o-mne': '#o-mne',
    'hybridni-agent': '#hybridni-agent'
  };

  // ===== Site Adapter (FrameMind) =====
  // Jediné místo, kde žijí site-specifická fakta tohoto webu.
  // Engine (resolver/runAction) sahá výhradně sem — nikdy ne na selektory napřímo.
  // Drop na jiný web = přepojit hodnoty tady, engine se nemění.
  var CHATBOT_SITE_MANIFEST = {
    sectionTargets: CHATBOT_SECTION_TARGETS,
    sectionAliases: CHATBOT_SECTION_ALIASES,
    highlightTargets: CHATBOT_HIGHLIGHT_TARGETS,
    projectLinks: CHATBOT_PROJECT_LINKS,
    serviceCardSelector: function (service) {
      return '[data-service="' + String(service || '').replace(/"/g, '') + '"]';
    },
    contactStatusId: 'contactStatus',
    portfolioStatsId: 'portfolio-stats',
    availabilityId: 'availability',
    latestProjectId: 'sport-15'
  };

  function chatbotNormalizeTargetKey(value) {
    return String(value || '')
      .replace(/^#/, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function chatbotResolveSectionKey(target) {
    var key = chatbotNormalizeTargetKey(target);
    if (!key) return '';
    if (CHATBOT_SECTION_TARGETS[key]) return key;
    if (CHATBOT_SECTION_ALIASES[key]) return CHATBOT_SECTION_ALIASES[key];
    var compact = key.replace(/-/g, '');
    if (CHATBOT_SECTION_ALIASES[compact]) return CHATBOT_SECTION_ALIASES[compact];
    return key;
  }

  function chatbotFindBySelectors(selectors) {
    if (!Array.isArray(selectors)) return null;
    for (var i = 0; i < selectors.length; i += 1) {
      try {
        var el = document.querySelector(selectors[i]);
        if (el) return el;
      } catch (e) {}
    }
    return null;
  }

  function chatbotScrollElement(el, block) {
    if (!el) return false;
    var behavior = 'smooth';
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        behavior = 'auto';
      }
    } catch (e) {}
    var options = { behavior: behavior, block: block || 'start', inline: 'nearest' };
    try {
      el.scrollIntoView(options);
    } catch (e) {
      el.scrollIntoView(true);
    }
    setTimeout(function() {
      try { el.scrollIntoView(options); } catch (e) {}
    }, 450);
    return true;
  }

  function chatbotResolveHighlightSelector(target) {
    var raw = String(target || '').trim();
    if (!raw) return '';
    var key = chatbotNormalizeTargetKey(raw);
    return CHATBOT_HIGHLIGHT_TARGETS[raw] || CHATBOT_HIGHLIGHT_TARGETS[key] || raw;
  }

  function chatbotHighlightSelector(target) {
    var selector = chatbotResolveHighlightSelector(target);
    if (!selector) return false;
    var el = null;
    try { el = document.querySelector(selector); } catch (e) {}
    if (!el && selector.indexOf(',') === -1) {
      el = document.getElementById(selector.replace(/^#/, ''));
    }
    if (!el) return false;
    actionDispatcher.unfoldAncestors(el);
    el.classList.add('ai-highlight');
    setTimeout(function() { el.classList.remove('ai-highlight'); }, 3000);
    // Prvek mimo obrazovku by se zvýraznil, aniž by to návštěvník viděl.
    var rect = el.getBoundingClientRect();
    if (rect.bottom <= 80 || rect.top >= window.innerHeight - 80) chatbotScrollElement(el, 'center');
    return true;
  }

  function chatbotScrollToSection(target, options) {
    var settings = options || {};
    var raw = String(target || '').trim();
    var key = chatbotResolveSectionKey(raw);
    var config = CHATBOT_SECTION_TARGETS[key];
    var el = config ? chatbotFindBySelectors(config.selectors) : null;

    if (!el && raw) {
      var id = raw.replace(/^#/, '');
      el = document.getElementById(id) || document.getElementById(chatbotNormalizeTargetKey(raw));
    }
    if (!el) return false;

    chatbotScrollElement(el, settings.block || (config && config.block) || 'start');

    var highlight = settings.highlightSelector || (config && config.highlight) || (el.id && '#' + el.id);
    if (settings.highlight !== false && highlight) {
      setTimeout(function() { chatbotHighlightSelector(highlight); }, 480);
    }
    return true;
  }

  function chatbotExecuteAction(action) {
    if (!action || !action.type) return;

    switch (action.type) {
      case 'scroll':
        chatbotScrollToSection(action.target);
        break;
      case 'navigate':
        if (CHATBOT_TOOL_HANDLERS.navigate) {
          CHATBOT_TOOL_HANDLERS.navigate({ path: action.target || (action.args && action.args.path) });
        }
        break;
      case 'filter':
        chatbotApplyPortfolioFilter(action.target);
        break;
      case 'highlight':
        chatbotHighlightSelector(action.target);
        break;
      case 'project':
        chatbotOpenPortfolioProject(action.target);
        break;
    }
  }

  // ===== Engine: resolver (čistý, bez side-efektů) =====
  // Z tool+args vrátí cílový DOM prvek pomocí Site Adapteru. Nic nemění.
  // Slouží pilíři 1 (ghost kurzor) — kam má kurzor najet a co rozsvítit.
  function chatbotManifestSectionEl(sectionKey) {
    var key = chatbotResolveSectionKey(sectionKey);
    var config = CHATBOT_SITE_MANIFEST.sectionTargets[key];
    return config ? chatbotFindBySelectors(config.selectors) : null;
  }

  function chatbotQuerySafe(selector) {
    if (!selector) return null;
    try { return document.querySelector(selector); } catch (e) { return null; }
  }

  function chatbotResolveTarget(tool, args) {
    args = args || {};
    var M = CHATBOT_SITE_MANIFEST;
    switch (tool) {
      case 'scroll_to':
        return chatbotManifestSectionEl(args.section);
      case 'navigate':
        if (args && args.path && args.path.startsWith('#')) {
          return chatbotManifestSectionEl(args.path.slice(1));
        }
        return null;
      case 'highlight_element':
        return chatbotQuerySafe(chatbotResolveHighlightSelector(args.target || args.selector));
      case 'inspect_item':
        return chatbotQuerySafe(chatbotResolveHighlightSelector(args.target || args.selector));
      case 'highlight_range': {
        var dm = actionDispatcher.findDeicticTextMatch(args.query || args.text || args.target || '');
        return dm ? dm.subElement : null;
      }
      case 'compare_elements':
        return actionDispatcher.findTargetElement(args.first || (args.targets || '').split('|')[0] || '');
      case 'click_element':
      case 'switch_tab':
      case 'open_accordion':
      case 'fill_field':
        return actionDispatcher.findTargetElement(args.selector || args.target || args.id || '');
      case 'filter_gallery':
        return chatbotManifestSectionEl('portfolio');
      case 'show_pricing':
      case 'compare_services':
        return chatbotQuerySafe(M.highlightTargets.pricing);
      case 'show_project_detail':
        return chatbotQuerySafe('[data-project-id="' + String(args.project_id || '').replace(/[^a-z0-9_-]/gi, '') + '"]')
          || chatbotManifestSectionEl('portfolio');
      case 'open_lightbox':
        return chatbotQuerySafe('[data-image-id="' + String(args.image_id || '').replace(/"/g, '') + '"]');
      case 'compare_before_after':
        return chatbotQuerySafe('[data-before-after="' + String(args.image_id || '').replace(/"/g, '') + '"]');
      case 'play_showreel':
        return chatbotQuerySafe(M.highlightTargets.showreel);
      case 'show_portfolio_stats':
        return document.getElementById(M.portfolioStatsId) || chatbotManifestSectionEl('portfolio');
      case 'check_availability':
        return document.getElementById(M.availabilityId) || chatbotManifestSectionEl('kontakt');
      default:
        return null;
    }
  }

  function chatbotTargetsContactForm(args) {
    var target = actionDispatcher.findTargetElement(args.selector || args.target || args.id || '');
    var form = chatbotFindContactForm();
    return !target || !!(form && form.contains(target)) ||
      !!target.closest('.chatbot-memory-card, #voice-call-btn, [data-speech-output], #hero-tour-btn');
  }

  // Cíl se bere z toho, co je právě na stránce. Sekce napsaná v konfiguraci platí,
  // jen když návštěvník nejmenoval jinou, která tu opravdu je.
  function chatbotLiveActions(text, actions) {
    var sections = collectDomInteractiveTargets(document).filter(function(t) { return t.kind === 'section'; });
    var live = findInteractiveTargetIntent(text, sections);
    if (!live) return actions;
    return actions.map(function(action) {
      return action.tool === 'scroll_to' ? Object.assign({}, action, { args: { section: live.id } }) : action;
    });
  }

  function chatbotFindLiveControl(text) {
    if (!/(?:^|\s)(?:rozbal|prepn|klikn|expand|switch|click)/.test(chatbotNormalizeTargetKey(text).replace(/-/g, ' '))) return null;
    return findInteractiveTargetIntent(text, collectDomInteractiveTargets(document).filter(function(t) {
      return t.kind === 'accordion' || t.kind === 'tab';
    }));
  }

  function chatbotClickTarget(args, expected) {
    if (chatbotTargetsContactForm(args)) return false;
    return actionDispatcher.clickElementAsync(args.selector || args.target || args.id || '', { expected: expected })
      .then(function(ok) {
        if (ok) chatbotSyncUndoBanner();
        return ok;
      });
  }

  var CHATBOT_TOOL_HANDLERS = {
    scroll_to: function(args) {
      chatbotScrollToSection(args.section);
    },
    navigate: function(args) {
      if (typeof args.path !== 'string' || !args.path.trim()) return false;
      var targetPath = args.path.trim();
      var destination = new URL(targetPath, window.location.href);
      if (destination.origin !== window.location.origin || !/^https?:$/.test(destination.protocol)) return false;
      if (targetPath.startsWith('#')) {
        chatbotScrollToSection(targetPath.slice(1));
      } else {
        var wantsVoice = chatbotState.voiceOutputEnabled && !(window.aiVoice && window.aiVoice.state && window.aiVoice.state.status === 'active');
        if (wantsVoice && (chatbotAudioPlaying || chatbotStreamSources.length > 0)) {
          pendingNavManager.schedule({ tool: 'navigate', args: args }, function() {
            window.location.href = destination.href;
          }, function() { return chatbotAudioPlaying || chatbotStreamSources.length > 0; });
        } else {
          window.location.href = targetPath;
        }
      }
    },
    highlight_element: function(args) {
      chatbotHighlightSelector(args.target || args.selector);
    },
    inspect_item: function(args) {
      chatbotHighlightSelector(args.target || args.selector);
    },
    click_element: function(args) { return chatbotClickTarget(args, 'click_element'); },
    switch_tab: function(args) { return chatbotClickTarget(args, 'switch_tab'); },
    open_accordion: function(args) { return chatbotClickTarget(args, 'open_accordion'); },
    fill_field: function(args) {
      if (typeof args.value !== 'string' || chatbotTargetsContactForm(args)) return false;
      var ok = actionDispatcher.fillField(args.selector || args.target || args.id || '', args.value);
      if (ok) chatbotSyncUndoBanner();
      return ok;
    },
    highlight_range: function(args) {
      actionDispatcher.highlightTextRange(args.query || args.text || args.target || '');
    },
    compare_elements: function(args) {
      var raw = args.targets || [args.first, args.second].filter(Boolean).join('|');
      var parts = String(raw).split('|').map(function(s) { return s.trim(); }).filter(Boolean);
      if (parts.length >= 2) {
        var handle = actionDispatcher.compareElements(parts);
        if (handle.items.length < 2) {
          handle.clear();
          return false;
        }
        var steps = handle.items.slice(1).map(function(_item, idx) {
          return {
            sentenceIndex: idx + 1,
            action: { id: 'compare-focus-' + (idx + 1), tool: 'compare_focus', args: { index: String(idx + 1) } }
          };
        });
        actionCoordinator.scheduleSequence(
          steps,
          function(stepAction) {
            var focusIdx = Number(stepAction.args && stepAction.args.index || 0);
            actionDispatcher.activateComparativeFocus(focusIdx);
          },
          function() { return Boolean(chatbotAudioPlaying || chatbotAudioQueue.length > 0 || chatbotStreamSources.length > 0); },
          4500
        );
      }
    },
    toggle_theme: function(args) {
      var mode = args && args.mode;
      var root = document.documentElement;
      if (mode === 'toggle' && typeof window.ldToggleTheme === 'function') {
        window.ldToggleTheme();
        return;
      }
      if ((mode === 'light' || mode === 'dark') && typeof window.ldApplyTheme === 'function') {
        window.ldApplyTheme(mode);
        return;
      }
      var useLight = mode === 'light' || (mode !== 'dark' && !root.classList.contains('theme-light'));
      root.classList.toggle('theme-light', useLight);
      try { localStorage.setItem('ld_theme', useLight ? 'light' : 'dark'); } catch (e) {}
      var icon = useLight ? '🌙' : '☀️';
      var desktop = document.getElementById('themeToggle');
      var mobile = document.getElementById('themeToggleMobile');
      if (desktop) desktop.textContent = icon;
      if (mobile) mobile.textContent = icon;
    },
    open_lightbox: function(args) {
      var img = document.querySelector('[data-image-id="' + (args.image_id || '').replace(/"/g,'') + '"], #' + (args.image_id || '').replace(/[^a-z0-9_-]/gi,''));
      if (img && typeof img.click === 'function') img.click();
    },
    play_showreel: function() {
      var video = document.getElementById('showreel') || document.querySelector('video[data-showreel]');
      if (video && typeof video.play === 'function') {
        chatbotScrollElement(video, 'center');
        video.play().catch(function() {});
      }
    },
    filter_gallery: function(args) {
      chatbotApplyPortfolioFilter(args.category);
    },
    show_project_detail: function(args) {
      chatbotOpenPortfolioProject(args.project_id);
    },
    compare_before_after: function(args) {
      var slider = document.querySelector('[data-before-after="' + (args.image_id || '').replace(/"/g,'') + '"]');
      if (slider) slider.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    show_portfolio_stats: function() {
      var stats = document.getElementById('portfolio-stats');
      if (stats) {
        chatbotScrollElement(stats, 'center');
      } else {
        chatbotScrollToSection('portfolio');
      }
    },
    recommend_service: function() {},
    generate_quote_estimate: function() {},
    create_project_brief: function() {},
    show_pricing: function(args) {
      chatbotScrollToSection('pricing');
      if (args && args.service) {
        var card = document.querySelector('[data-service="' + args.service + '"]');
        if (card) {
          card.classList.add('ai-highlight');
          setTimeout(function() { card.classList.remove('ai-highlight'); }, 3000);
        }
      }
    },
    compare_services: function(args) {
      chatbotScrollToSection('pricing', { highlight: false });
      [args.service_a, args.service_b].forEach(function(svc) {
        if (!svc) return;
        var card = document.querySelector('[data-service="' + svc + '"]');
        if (card) {
          card.classList.add('ai-highlight');
          setTimeout(function() { card.classList.remove('ai-highlight'); }, 3500);
        }
      });
    },
    check_availability: function() {
      var avail = document.getElementById('availability') || document.getElementById('kontakt');
      if (avail) {
        chatbotScrollElement(avail, 'center');
      } else {
        chatbotScrollToSection('kontakt');
      }
    }
  };

  function chatbotExecuteToolCall(action) {
    if (!action || !Object.prototype.hasOwnProperty.call(CHATBOT_TOOL_HANDLERS, action.tool)) return false;
    try {
      var result = CHATBOT_TOOL_HANDLERS[action.tool](action.args || {});
      if (result && typeof result.then === 'function') {
        return result.then(function(ok) { return ok !== false; }, function() { return false; });
      }
      return result !== false;
    } catch (err) { return false; }
  }

  // ===== Engine: ghost kurzor (Pilíř 1) =====
  // Viditelná "ruka agenta" — po akci najede na cíl a ťukne (spotlight pulz).
  // pointer-events:none => nikdy neblokuje klik uživatele (důležité pro pilíř 3).
  var CHATBOT_GHOST_ENABLED = true;
  var CHATBOT_GHOST_SETTLE_MS = 420;   // počkat, než smooth-scroll dorovná cíl
  var CHATBOT_GHOST_HIDE_MS = 2200;    // po nečinnosti kurzor zmizí
  var chatbotGhostEl = null;
  var chatbotGhostStyleInjected = false;
  var chatbotGhostHideTimer = null;

  function chatbotReducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }

  function chatbotGhostEnsureStyle() {
    if (chatbotGhostStyleInjected) return;
    chatbotGhostStyleInjected = true;
    var css =
      '#chatbot-ghost-cursor{position:fixed;left:0;top:0;width:26px;height:26px;margin:-13px 0 0 -13px;' +
      'z-index:2147482000;pointer-events:none;opacity:0;will-change:transform,opacity;' +
      'transition:transform .58s cubic-bezier(.22,.61,.36,1),opacity .25s ease;}' +
      '#chatbot-ghost-cursor .cb-ghost-dot{position:absolute;inset:0;border-radius:50%;' +
      'background:radial-gradient(circle at 50% 50%,#fff 0%,#eafff4 38%,rgba(0,255,140,.9) 60%,rgba(0,255,140,0) 72%);' +
      'box-shadow:0 0 14px 4px rgba(0,255,140,.55),0 0 3px 1px rgba(255,255,255,.9);}' +
      '#chatbot-ghost-cursor .cb-ghost-ring{position:absolute;inset:-6px;border-radius:50%;' +
      'border:2px solid rgba(0,255,140,.75);opacity:0;}' +
      '#chatbot-ghost-cursor.cb-ghost-visible{opacity:1;}' +
      '#chatbot-ghost-cursor.cb-ghost-tap .cb-ghost-ring{animation:cbGhostTap .55s ease-out;}' +
      '@keyframes cbGhostTap{0%{opacity:.9;transform:scale(.5);}100%{opacity:0;transform:scale(2.1);}}' +
      '@media (prefers-reduced-motion: reduce){#chatbot-ghost-cursor{transition:opacity .2s ease;}' +
      '#chatbot-ghost-cursor.cb-ghost-tap .cb-ghost-ring{animation:none;}}' +
      '::highlight(framemind-source),::highlight(fm-source){background-color:rgba(0,255,140,.28);text-decoration:underline solid rgba(0,255,140,.85);text-underline-offset:.2em;}' +
      '.fm-deictic-subelement{position:relative;background-color:rgba(0,255,140,.11);box-shadow:inset 3px 0 0 0 #00ff8c,0 0 0 1px rgba(0,255,140,.35);border-radius:.35rem;}' +
      '.fm-compare-target{position:relative;}.fm-compare-target::after{content:attr(data-fm-compare-badge);position:absolute;top:-11px;right:-11px;z-index:40;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:9999px;background:#00ff8c;color:#041016;font-size:.8rem;font-weight:700;pointer-events:none;}' +
      '.fm-compare-active{outline:2px solid rgba(0,255,140,.92);outline-offset:6px;}.fm-compare-standby{outline:1.5px dashed rgba(0,255,140,.55);outline-offset:4px;opacity:.88;}' +
      '#fm-foveal-callout{padding:.35rem .75rem;border-radius:9999px;border:1px solid rgba(0,255,140,.55);background:rgba(10,16,24,.96);color:#f8fafc;font-size:.76rem;font-weight:600;white-space:nowrap;}';
    var style = document.createElement('style');
    style.id = 'chatbot-ghost-style';
    style.textContent = css;
    document.head.appendChild(style);
  }

  function chatbotGhostEnsureEl() {
    if (chatbotGhostEl && document.body.contains(chatbotGhostEl)) return chatbotGhostEl;
    chatbotGhostEnsureStyle();
    var el = document.createElement('div');
    el.id = 'chatbot-ghost-cursor';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<span class="cb-ghost-ring"></span><span class="cb-ghost-dot"></span>';
    document.body.appendChild(el);
    chatbotGhostEl = el;
    return el;
  }

  function chatbotGhostPointAt(target) {
    if (!CHATBOT_GHOST_ENABLED || !target || typeof target.getBoundingClientRect !== 'function') return;
    var rect = target.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    var vw = window.innerWidth || document.documentElement.clientWidth;
    var vh = window.innerHeight || document.documentElement.clientHeight;
    var x = Math.max(24, Math.min(rect.left + rect.width / 2, vw - 24));
    var y = Math.max(24, Math.min(rect.top + rect.height / 2, vh - 24));
    var el = chatbotGhostEnsureEl();
    el.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    el.classList.add('cb-ghost-visible');
    actionDispatcher.homingLockToElement(target, { durationMs: 360, frameIntervalMs: 32, scroll: false, autoUnfold: false, onFrame: function(pt) { el.style.transform = 'translate(' + Math.round(Math.max(24, Math.min(pt.x, vw - 24))) + 'px,' + Math.round(Math.max(24, Math.min(pt.y, vh - 24))) + 'px)'; } });
    // retrigger tap animace
    el.classList.remove('cb-ghost-tap');
    void el.offsetWidth;
    el.classList.add('cb-ghost-tap');
    if (chatbotGhostHideTimer) clearTimeout(chatbotGhostHideTimer);
    chatbotGhostHideTimer = setTimeout(function () {
      if (chatbotGhostEl) chatbotGhostEl.classList.remove('cb-ghost-visible');
    }, CHATBOT_GHOST_HIDE_MS);
  }

  // ===== Engine: interrupt watcher (Pilíř 3, recykluje i Pilíř 2) =====
  // Hlídá REÁLNÝ vstup uživatele během agentova autonomního tahu.
  // Agentův scroll dělá jen 'scroll' event a .click() jen 'click' — ty nehlídáme,
  // takže není potřeba příznak agent-vs-uživatel.
  var CHATBOT_INTERRUPT_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
  var CHATBOT_AGENT_UI_SELECTOR = '#chatbot-tour-hud, .chatbot-tour-overlay, #chatbot-ghost-cursor';
  var chatbotInterruptHandler = null;

  function chatbotInterruptOnEvent(e) {
    if (!chatbotInterruptHandler) return;
    var node = e && e.target;
    if (node && node.closest && node.closest(CHATBOT_AGENT_UI_SELECTOR)) return; // vlastní UI agenta
    var fn = chatbotInterruptHandler;
    chatbotInterruptDisarm();
    try { fn(e); } catch (err) {}
  }

  function chatbotInterruptArm(onInterrupt) {
    chatbotInterruptHandler = onInterrupt;
    CHATBOT_INTERRUPT_EVENTS.forEach(function (t) {
      window.addEventListener(t, chatbotInterruptOnEvent, { capture: true, passive: true });
    });
  }

  function chatbotInterruptDisarm() {
    chatbotInterruptHandler = null;
    CHATBOT_INTERRUPT_EVENTS.forEach(function (t) {
      window.removeEventListener(t, chatbotInterruptOnEvent, { capture: true });
    });
  }

  // ===== Engine: runAction pipeline =====
  // Jednotný vstup pro každou akci (chat i tour). Fáze: resolve -> execute -> point.
  // Další pilíře (barge-in / převzetí řízení) se doplní do fází zde, ne do handlerů.
  // U kliknutí vrací Promise: výsledek je znám, až když ho stránka ukáže.
  function chatbotRunAction(tool, args) {
    if (typeof tool !== 'string') return false;
    args = args || {};
    // FÁZE resolve — kam akce míří (pro ghost kurzor)
    var target = null;
    try { target = chatbotResolveTarget(tool, args); } catch (e) {}
    var run = chatbotActionRun;
    var result = chatbotExecuteToolCall({ tool: tool, args: args });
    if (result && typeof result.then === 'function') {
      return result.then(function(ok) {
        if (ok && run === chatbotActionRun) chatbotPointAfterAction(target);
        return ok;
      });
    }
    if (!result) return false;
    chatbotPointAfterAction(target);
    return true;
  }

  // FÁZE point — ghost kurzor najede na cíl po dorovnání scrollu (čerstvý rect)
  function chatbotPointAfterAction(target) {
    if (target) {
      chatbotScheduleAction(function () {
        try { chatbotGhostPointAt(target); } catch (e) {}
        // Světelná choreografie jen během tour — cíl kroku svítí, scéna ztmavne
        if (chatbotTourActive && !chatbotTourPaused) {
          try { chatbotStageSpotlightOn(target); } catch (e) {}
        }
      }, CHATBOT_GHOST_SETTLE_MS);
    }
  }

  // ===== Světelná choreografie tour (Agent Stage) =====
  // Spotlight = fixed overlay s radiální maskou na cíl kroku, scéna kolem ztmavne.
  // God rays (stage.js) svítí nad cílem. Cleanup při pauze/konci tour.
  var chatbotStageSpotlightEl = null;
  var chatbotStageRaysEl = null;

  function chatbotStageEnsureSpotlight() {
    if (chatbotStageSpotlightEl) return chatbotStageSpotlightEl;
    var el = document.createElement('div');
    el.id = 'chatbot-stage-spotlight';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    chatbotStageSpotlightEl = el;
    return el;
  }

  function chatbotStageSpotlightOn(target) {
    if (chatbotReducedMotion()) return;
    if (!target || typeof target.getBoundingClientRect !== 'function') return;
    var rect = target.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    var r = Math.max(rect.width, rect.height) / 2 + 70;
    var el = chatbotStageEnsureSpotlight();
    el.style.setProperty('--sp-x', Math.round(cx) + 'px');
    el.style.setProperty('--sp-y', Math.round(cy) + 'px');
    el.style.setProperty('--sp-r', Math.round(r) + 'px');
    el.classList.add('on');

    // God rays canvas nad cílem (jen když je stage.js k dispozici)
    if (window.ldStage) {
      if (!chatbotStageRaysEl) {
        chatbotStageRaysEl = document.createElement('div');
        chatbotStageRaysEl.id = 'chatbot-stage-rays';
        chatbotStageRaysEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(chatbotStageRaysEl);
        window.ldStage.mount(chatbotStageRaysEl, 'god-rays', { forceAnimate: true });
      }
      var size = Math.min(Math.max(rect.width, rect.height) + 160, 560);
      chatbotStageRaysEl.style.width = Math.round(size) + 'px';
      chatbotStageRaysEl.style.height = Math.round(size) + 'px';
      chatbotStageRaysEl.style.left = Math.round(cx - size / 2) + 'px';
      chatbotStageRaysEl.style.top = Math.round(cy - size / 2) + 'px';
      chatbotStageRaysEl.classList.add('on');
    }
  }

  function chatbotStageSpotlightOff() {
    if (chatbotStageSpotlightEl) chatbotStageSpotlightEl.classList.remove('on');
    if (chatbotStageRaysEl) chatbotStageRaysEl.classList.remove('on');
  }

  function chatbotStageSpotlightDispose() {
    chatbotStageSpotlightOff();
    if (chatbotStageRaysEl) {
      if (window.ldStage) { try { window.ldStage.unmount(chatbotStageRaysEl); } catch (e) {} }
      if (chatbotStageRaysEl.parentNode) chatbotStageRaysEl.parentNode.removeChild(chatbotStageRaysEl);
      chatbotStageRaysEl = null;
    }
    if (chatbotStageSpotlightEl) {
      if (chatbotStageSpotlightEl.parentNode) chatbotStageSpotlightEl.parentNode.removeChild(chatbotStageSpotlightEl);
      chatbotStageSpotlightEl = null;
    }
  }

  var chatbotActionTimers = new Set();
  var chatbotActionRun = 0;

  function chatbotCancelActions() {
    chatbotActionRun += 1;
    chatbotActionTimers.forEach(function(timer) { clearTimeout(timer); });
    chatbotActionTimers.clear();
    pendingNavManager.cancel();
    actionCoordinator.cancel();
    if (chatbotGhostEl) chatbotGhostEl.classList.remove('cb-ghost-visible');
    if (chatbotInterruptHandler === chatbotCancelActions) chatbotInterruptDisarm();
  }

  function chatbotScheduleAction(fn, delay) {
    if (!chatbotTourActive) chatbotInterruptArm(chatbotCancelActions);
    var timer = setTimeout(function() {
      chatbotActionTimers.delete(timer);
      fn();
    }, delay);
    chatbotActionTimers.add(timer);
  }

  function chatbotExecuteActions(actions, delay) {
    if (!Array.isArray(actions) || !actions.length) return;
    var index = 0;
    var run = chatbotActionRun;
    function next() {
      var action = actions[index++];
      if (!action) return;
      Promise.resolve(chatbotRunAction(action.tool, action.args)).then(function(ok) {
        if (ok && run === chatbotActionRun && index < actions.length) chatbotScheduleAction(next, 220);
      });
    }
    chatbotScheduleAction(next, delay || 0);
  }

  // ===== Živá ukázka — agent-driven tour =====
  var CHATBOT_TOUR_API_URL = '/.netlify/functions/tour';
  var chatbotTourActive = false;
  var chatbotTourAborted = false;
  var chatbotTourTimer = null;
  var chatbotTourStyleInjected = false;

  var CHATBOT_TOUR_FALLBACK = {
    cs: [
      { say: 'Ráda vám naživo ukážu, co tenhle hybridní agent zvládne.', tool: 'scroll_to', args: { section: 'hybridni-agent' } },
      { say: 'Tohle je hybridní agent — mluví a zároveň sám ovládá celý web.', tool: 'highlight_element', args: { target: 'skills-grid' } },
      { say: 'Takhle bych vašim klientům ukázala portfolio.', tool: 'filter_gallery', args: { category: 'all' } },
      { say: 'A čísla, která budují důvěru.', tool: 'show_portfolio_stats', args: {} },
      { say: 'A takhle nezávazně chytnete poptávku.', tool: 'scroll_to', args: { section: 'kontakt' } },
    ],
    en: [
      { say: 'Let me show you live what this hybrid agent can do.', tool: 'scroll_to', args: { section: 'hybridni-agent' } },
      { say: 'This is the hybrid agent — it talks and drives the whole site itself.', tool: 'highlight_element', args: { target: 'skills-grid' } },
      { say: 'This is how I would show your clients the portfolio.', tool: 'filter_gallery', args: { category: 'all' } },
      { say: 'And the numbers that build trust.', tool: 'show_portfolio_stats', args: {} },
      { say: 'And this is how you capture a lead, no pressure.', tool: 'scroll_to', args: { section: 'kontakt' } },
    ]
  };

  function chatbotTourLang() { return chatbotLanguage() === 'en' ? 'en' : 'cs'; }
  function chatbotTourStrings() { return chatbotLocale().tour; }
  function chatbotTourFallback(lang) { return CHATBOT_TOUR_FALLBACK[lang] || CHATBOT_TOUR_FALLBACK.cs; }

  function chatbotTourEnsureStyle() {
    if (chatbotTourStyleInjected) return;
    chatbotTourStyleInjected = true;
    var css = [
      '.agent-tour-launch{display:inline-flex;align-items:center;gap:.4rem;padding:.35rem .8rem;border-radius:999px;font-size:.8rem;font-weight:700;color:#fff;border:1px solid rgba(255,255,255,.18);background:linear-gradient(90deg,#2563eb,#7c3aed);cursor:pointer;transition:transform .15s ease,box-shadow .15s ease,opacity .15s}',
      '.agent-tour-launch:hover{transform:translateY(-1px);box-shadow:0 6px 18px rgba(124,58,237,.35)}',
      '.agent-tour-launch:disabled{opacity:.5;cursor:default;transform:none;box-shadow:none}',
      '.agent-tour-launch>span:first-child{font-size:.62rem;line-height:1}',
      '.chatbot-tour-overlay{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:rgba(5,6,15,.72);backdrop-filter:blur(6px);padding:1rem}',
      '.chatbot-tour-card{max-width:30rem;width:100%;background:rgba(17,18,32,.96);border:1px solid rgba(255,255,255,.12);border-radius:1.25rem;padding:1.5rem;color:#fff;box-shadow:0 24px 60px rgba(0,0,0,.5)}',
      '.chatbot-tour-card h4{font-size:1.15rem;font-weight:800;margin:0 0 .35rem}',
      '.chatbot-tour-card p{font-size:.85rem;color:rgba(255,255,255,.6);margin:0 0 1rem}',
      '.chatbot-tour-chips{display:flex;flex-wrap:wrap;gap:.5rem;margin-bottom:1rem}',
      '.chatbot-tour-chip{flex:1 1 calc(50% - .5rem);padding:.7rem .6rem;border-radius:.85rem;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.05);color:#fff;font-weight:600;font-size:.9rem;cursor:pointer;transition:background .15s,border-color .15s}',
      '.chatbot-tour-chip:hover{background:linear-gradient(90deg,rgba(37,99,235,.3),rgba(124,58,237,.3));border-color:rgba(124,58,237,.6)}',
      '.chatbot-tour-cancel{display:block;margin:0 auto;background:none;border:none;color:rgba(255,255,255,.5);font-size:.8rem;cursor:pointer;padding:.3rem}',
      '.chatbot-tour-hud{position:fixed;left:50%;bottom:1.1rem;transform:translateX(-50%);z-index:9999;width:min(40rem,calc(100vw - 1.5rem));background:rgba(17,18,32,.97);border:1px solid rgba(124,58,237,.4);border-radius:1.1rem;padding:.85rem 1rem;color:#fff;box-shadow:0 16px 44px rgba(0,0,0,.5);display:flex;flex-direction:column;gap:.55rem;animation:chatbotTourIn .25s ease}',
      '@keyframes chatbotTourIn{from{opacity:0}to{opacity:1}}',
      '.chatbot-tour-hud-top{display:flex;align-items:center;gap:.6rem}',
      '.chatbot-tour-badge{display:inline-flex;align-items:center;gap:.4rem;font-size:.65rem;font-weight:800;letter-spacing:.08em;color:#c4b5fd;white-space:nowrap}',
      '.chatbot-tour-badge .dot{width:.5rem;height:.5rem;border-radius:50%;background:#a855f7;animation:chatbotTourPulse 1s infinite}',
      '@keyframes chatbotTourPulse{0%,100%{opacity:1}50%{opacity:.3}}',
      '.chatbot-tour-dots{display:flex;gap:.3rem;flex:1;flex-wrap:wrap}',
      '.chatbot-tour-dots i{width:.45rem;height:.45rem;border-radius:50%;background:rgba(255,255,255,.2)}',
      '.chatbot-tour-dots i.on{background:linear-gradient(90deg,#2563eb,#7c3aed)}',
      '.chatbot-tour-btn{padding:.3rem .7rem;border-radius:.6rem;font-size:.78rem;font-weight:700;cursor:pointer;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff}',
      '.chatbot-tour-btn.stop{background:rgba(239,68,68,.18);border-color:rgba(239,68,68,.5)}',
      '.chatbot-tour-caption{font-size:.95rem;line-height:1.4;font-weight:500}',
      '#chatbot-stage-spotlight{position:fixed;inset:0;z-index:9996;pointer-events:none;background:rgba(3,6,14,.52);opacity:0;transition:opacity .45s ease;-webkit-mask-image:radial-gradient(circle var(--sp-r,180px) at var(--sp-x,50%) var(--sp-y,50%),transparent 58%,#000 100%);mask-image:radial-gradient(circle var(--sp-r,180px) at var(--sp-x,50%) var(--sp-y,50%),transparent 58%,#000 100%)}',
      '#chatbot-stage-spotlight.on{opacity:1}',
      '#chatbot-stage-rays{position:fixed;z-index:9995;pointer-events:none;opacity:0;transition:opacity .5s ease}',
      '#chatbot-stage-rays.on{opacity:.65}',
      '#chatbot-stage-rays canvas{display:block;width:100%;height:100%}'
    ].join('');
    var style = document.createElement('style');
    style.id = 'chatbot-tour-style';
    style.textContent = css;
    document.head.appendChild(style);
  }

  function chatbotTourClosePicker() {
    var ov = document.getElementById('chatbot-tour-overlay');
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
  }

  function chatbotTourOpenPicker() {
    if (chatbotTourActive) return;
    chatbotTourEnsureStyle();
    chatbotTourClosePicker();
    var t = chatbotTourStrings();
    var ov = document.createElement('div');
    ov.className = 'chatbot-tour-overlay';
    ov.id = 'chatbot-tour-overlay';
    var card = document.createElement('div');
    card.className = 'chatbot-tour-card';
    var h = document.createElement('h4'); h.textContent = t.pickTitle;
    var p = document.createElement('p'); p.textContent = t.pickHint;
    var chips = document.createElement('div'); chips.className = 'chatbot-tour-chips';
    t.fields.forEach(function(f) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'chatbot-tour-chip'; b.textContent = f.label;
      b.addEventListener('click', function() { chatbotTourStart(f.value); });
      chips.appendChild(b);
    });
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'chatbot-tour-cancel'; cancel.textContent = t.cancel;
    cancel.addEventListener('click', chatbotTourClosePicker);
    card.appendChild(h); card.appendChild(p); card.appendChild(chips); card.appendChild(cancel);
    ov.appendChild(card);
    ov.addEventListener('click', function(e) { if (e.target === ov) chatbotTourClosePicker(); });
    document.body.appendChild(ov);
  }

  function chatbotTourRemoveHud() {
    var h = document.getElementById('chatbot-tour-hud');
    if (h && h.parentNode) h.parentNode.removeChild(h);
  }

  function chatbotTourRenderHud() {
    chatbotTourRemoveHud();
    var t = chatbotTourStrings();
    var hud = document.createElement('div'); hud.className = 'chatbot-tour-hud'; hud.id = 'chatbot-tour-hud';
    var top = document.createElement('div'); top.className = 'chatbot-tour-hud-top';
    var badge = document.createElement('span'); badge.className = 'chatbot-tour-badge';
    var dot = document.createElement('span'); dot.className = 'dot';
    var blabel = document.createElement('span'); blabel.textContent = t.badge;
    badge.appendChild(dot); badge.appendChild(blabel);
    var dots = document.createElement('div'); dots.className = 'chatbot-tour-dots'; dots.id = 'chatbot-tour-dots';
    var skip = document.createElement('button'); skip.type = 'button'; skip.className = 'chatbot-tour-btn'; skip.textContent = t.skip;
    skip.addEventListener('click', chatbotTourSkip);
    var stop = document.createElement('button'); stop.type = 'button'; stop.className = 'chatbot-tour-btn stop'; stop.textContent = t.stop;
    stop.addEventListener('click', chatbotTourStop);
    top.appendChild(badge); top.appendChild(dots);
    if (chatbotTourLiveAvailable()) top.appendChild(chatbotTourLiveBtn());
    top.appendChild(skip); top.appendChild(stop);
    var cap = document.createElement('div'); cap.className = 'chatbot-tour-caption'; cap.id = 'chatbot-tour-caption';
    hud.appendChild(top); hud.appendChild(cap);
    document.body.appendChild(hud);
  }

  function chatbotTourUpdateHud(idx, total, caption) {
    var cap = document.getElementById('chatbot-tour-caption');
    if (cap) cap.textContent = caption || '';
    var dots = document.getElementById('chatbot-tour-dots');
    if (dots) {
      dots.innerHTML = '';
      for (var k = 0; k < total; k++) {
        var i = document.createElement('i');
        if (k <= idx) i.className = 'on';
        dots.appendChild(i);
      }
    }
  }

  function chatbotTourSpeak(text, lang) {
    return new Promise(function(resolve) {
      var fallbackDelay = Math.min(6000, 1400 + (text ? text.length : 0) * 45);
      if (!chatbotVoiceSession || !CHATBOT_CAN_SERVER_TTS || !text) { setTimeout(resolve, fallbackDelay); return; }
      var ttsLang = lang === 'en' ? 'en-US' : 'cs-CZ';
      chatbotStopSpeech();
      var rid = chatbotSpeechRequestId;
      chatbotRequestSpeechAudio(text, ttsLang)
        .then(function(data) {
          if (chatbotTourAborted || rid !== chatbotSpeechRequestId) { resolve(); return; }
          if (data && data.audio) {
            chatbotPlayQueuedBuffer(data.audio, data.sampleRate || CHATBOT_TTS_SAMPLE_RATE, rid)
              .then(function() { resolve(); })
              .catch(function() { resolve(); });
          } else {
            setTimeout(resolve, fallbackDelay);
          }
        })
        .catch(function() { setTimeout(resolve, fallbackDelay); });
    });
  }

  // Stav na úrovni modulu kvůli pauze/resume (Pilíř 3 — převzetí řízení)
  var chatbotTourSteps = [];
  var chatbotTourStepLang = 'cs';
  var chatbotTourIndex = 0;
  var chatbotTourPaused = false;

  function chatbotTourRun(steps, lang) {
    chatbotTourSteps = steps;
    chatbotTourStepLang = lang;
    chatbotTourIndex = 0;
    chatbotTourPaused = false;
    chatbotInterruptArm(chatbotTourOnUserTakeover);
    chatbotTourStep();
  }

  function chatbotTourStep() {
    if (chatbotTourAborted) { chatbotTourFinish(); return; }
    if (chatbotTourPaused) return;
    if (chatbotTourIndex >= chatbotTourSteps.length) { chatbotTourFinish(); return; }
    var s = chatbotTourSteps[chatbotTourIndex];
    chatbotTourUpdateHud(chatbotTourIndex, chatbotTourSteps.length, s.say);
    var generation = chatbotTourGeneration;
    chatbotTourSpeak(s.say, chatbotTourStepLang).then(function() {
      if (generation !== chatbotTourGeneration) return;
      if (chatbotTourAborted) { chatbotTourFinish(); return; }
      if (chatbotTourPaused) return; // pauza přišla během řeči — krok se zopakuje po resume
      try { chatbotRunAction(s.tool, s.args || {}); } catch (e) {}
      chatbotTourIndex++;
      chatbotTourTimer = setTimeout(chatbotTourStep, 1100);
    });
  }

  function chatbotTourOnUserTakeover() {
    if (!chatbotTourActive || chatbotTourPaused || chatbotTourAborted) return;
    chatbotTourPause();
  }

  function chatbotTourPause() {
    chatbotTourPaused = true;
    chatbotTourGeneration++;
    chatbotCancelActions();
    if (chatbotTourTimer) { clearTimeout(chatbotTourTimer); chatbotTourTimer = null; }
    chatbotStopSpeech();
    if (chatbotGhostEl) chatbotGhostEl.classList.remove('cb-ghost-visible');
    chatbotStageSpotlightOff();
    chatbotInterruptDisarm();
    chatbotTourRenderPausedHud();
  }

  function chatbotTourResume() {
    if (!chatbotTourActive || !chatbotTourPaused) return;
    chatbotTourPaused = false;
    chatbotTourRenderHud();
    chatbotInterruptArm(chatbotTourOnUserTakeover);
    chatbotTourStep();
  }

  // ===== Pilíř 2 — barge-in přes předání do full-duplex Live hlasu =====
  // Spolehlivá detekce řeči nad skriptovaným TTS = echo. Proto explicitní vstup:
  // tlačítko pozastaví tour a otevře aiVoice (Gemini Live), kde barge-in jede nativně.
  function chatbotTourLiveAvailable() {
    return !!(window.aiVoice && typeof window.aiVoice.start === 'function');
  }

  function chatbotTourLiveBtn() {
    var isEn = chatbotTourLang() === 'en';
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'chatbot-tour-btn live';
    b.textContent = isEn ? '🎤 Talk live' : '🎤 Mluvit';
    b.addEventListener('click', chatbotTourGoLive);
    return b;
  }

  function chatbotTourGoLive() {
    if (chatbotTourActive && !chatbotTourPaused) chatbotTourPause();
    if (!chatbotTourLiveAvailable()) return; // fallback: zůstane pauza
    try { window.aiVoice.start(); } catch (e) {}
  }

  function chatbotTourRenderPausedHud() {
    chatbotTourRemoveHud();
    var t = chatbotTourStrings() || {};
    var isEn = chatbotTourLang() === 'en';
    var txtBadge = t.takeoverBadge || (isEn ? 'You are driving' : 'Řídíš ty');
    var txtResume = t.resume || (isEn ? '▶ Resume tour' : '▶ Pokračovat');
    var txtDone = t.done || (isEn ? 'Done' : 'Hotovo');
    var txtCaption = t.takeover || (isEn
      ? 'You took control — explore freely. I will continue the tour whenever you want.'
      : 'Převzal jsi řízení — klidně si web projdi. Až budeš chtít, pokračuju v ukázce.');
    var hud = document.createElement('div'); hud.className = 'chatbot-tour-hud'; hud.id = 'chatbot-tour-hud';
    var top = document.createElement('div'); top.className = 'chatbot-tour-hud-top';
    var badge = document.createElement('span'); badge.className = 'chatbot-tour-badge';
    var dot = document.createElement('span'); dot.className = 'dot';
    var blabel = document.createElement('span'); blabel.textContent = txtBadge;
    badge.appendChild(dot); badge.appendChild(blabel);
    var resume = document.createElement('button'); resume.type = 'button'; resume.className = 'chatbot-tour-btn'; resume.textContent = txtResume;
    resume.addEventListener('click', chatbotTourResume);
    var stop = document.createElement('button'); stop.type = 'button'; stop.className = 'chatbot-tour-btn stop'; stop.textContent = txtDone;
    stop.addEventListener('click', chatbotTourStop);
    top.appendChild(badge);
    if (chatbotTourLiveAvailable()) top.appendChild(chatbotTourLiveBtn());
    top.appendChild(resume); top.appendChild(stop);
    var cap = document.createElement('div'); cap.className = 'chatbot-tour-caption'; cap.textContent = txtCaption;
    hud.appendChild(top); hud.appendChild(cap);
    document.body.appendChild(hud);
  }

  async function chatbotCanAskProvider(text, signal) {
    if (!SafetyShield.isSafeForProvider(text)) return false;
    try {
      var response = await fetch('/.netlify/functions/data-policy', { cache: 'no-store', redirect: 'error', signal: signal });
      if (!response.ok) return false;
      var policy = await response.json();
      return policy.processingMode === 'managed' && policy.chatFallback && policy.chatFallback.active === true;
    } catch (err) { return false; }
  }

  var chatbotTourGeneration = 0;
  var chatbotTourRequest = null;
  async function chatbotTourFetchSteps(context, lang, signal) {
    if (!await chatbotCanAskProvider(context || 'tour', signal) || signal.aborted) return chatbotTourFallback(lang);
    return fetch(CHATBOT_TOUR_API_URL, {
      signal: signal, redirect: 'error',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: lang, context: context || '' })
    })
      .then(function(r) { return r.json(); })
      .then(function(d) {
        return (d && Array.isArray(d.steps) && d.steps.length >= 3) ? d.steps : chatbotTourFallback(lang);
      })
      .catch(function() { return chatbotTourFallback(lang); });
  }

  function chatbotTourStart(context) {
    if (chatbotTourActive) return;
    chatbotCancelActions();
    chatbotActivateVoice();
    var generation = ++chatbotTourGeneration;
    chatbotTourRequest = new AbortController();
    chatbotTourActive = true;
    chatbotTourAborted = false;
    chatbotTrack('tour_started');
    chatbotTourEnsureStyle();
    chatbotTourClosePicker();
    if (chatbotVoiceSession) try { chatbotWarmPlaybackContext(); chatbotPrewarmTts(); } catch (e) {}
    var lang = chatbotTourLang();
    var btn = document.getElementById('hero-tour-btn');
    if (btn) btn.disabled = true;
    chatbotTourRenderHud();
    chatbotTourUpdateHud(-1, 0, chatbotTourStrings().loading);
    chatbotTourFetchSteps(context, lang, chatbotTourRequest.signal).then(function(steps) {
      if (generation !== chatbotTourGeneration) return;
      if (chatbotTourAborted) { chatbotTourFinish(); return; }
      chatbotTourRun(steps, lang);
    });
  }

  function chatbotTourSkip() {
    if (!chatbotTourActive) return;
    chatbotStopSpeech();
  }

  function chatbotTourStop() {
    chatbotTourAborted = true;
    if (chatbotTourTimer) { clearTimeout(chatbotTourTimer); chatbotTourTimer = null; }
    chatbotStopSpeech();
    chatbotTourFinish();
  }

  function chatbotTourFinish() {
    chatbotTourGeneration++;
    if (chatbotTourRequest) chatbotTourRequest.abort();
    chatbotTourRequest = null;
    if (!chatbotState.voiceOutputEnabled) chatbotVoiceSession = null;
    chatbotCancelActions();
    chatbotTourActive = false;
    chatbotTourPaused = false;
    chatbotInterruptDisarm();
    if (chatbotTourTimer) { clearTimeout(chatbotTourTimer); chatbotTourTimer = null; }
    chatbotStopSpeech();
    chatbotTourRemoveHud();
    chatbotStageSpotlightDispose();
    var btn = document.getElementById('hero-tour-btn');
    if (btn) btn.disabled = false;
  }

  function chatbotHideQuickReplies() {
    if (chatbotDOM.heroQuickReplies) chatbotDOM.heroQuickReplies.classList.add('hidden');
    if (chatbotDOM.quickReplies) chatbotDOM.quickReplies.classList.add('hidden');
  }

  function chatbotUpdateUnreadBadge() {
    if (!chatbotDOM.unreadBadge) return;
    if (chatbotUnreadCount > 0) {
      chatbotDOM.unreadBadge.textContent = chatbotUnreadCount;
      chatbotDOM.unreadBadge.classList.remove('hidden');
    } else {
      chatbotDOM.unreadBadge.classList.add('hidden');
    }
  }

  function chatbotStreamFromAgent(text, mode, bubbles, onSentence, speechRequestId, signal) {
    var payload = {
      mode: chatbotNormalizeMode(mode),
      messages: [{ role: 'user', content: text }],
      _company_website: ''
    };
    return chatbotGetTurnstileToken().then(function(turnstileToken) {
      if (signal.aborted) throw new DOMException('Chat cleared', 'AbortError');
      Object.assign(payload, chatbotMemoryPayload());
      if (turnstileToken) payload.turnstile_token = turnstileToken;
      return fetch(CHATBOT_API_URL, {
        signal: signal, redirect: 'error', cache: 'no-store',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    }).then(function(res) {
      if (res.status === 429) {
        return res.json().catch(function() { return {}; }).then(function(data) {
          var limitErr = new Error('rate_limit');
          limitErr.limitReached = true;
          limitErr.limitData = data || {};
          throw limitErr;
        });
      }
      if (!res.ok || !res.body) {
        return res.json().catch(function() { return {}; }).then(function(data) {
          throw new Error((data && (data.error || data.message)) || 'Chat error ' + res.status);
        });
      }

      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';
      var fullText = '';
      var sentenceCursor = 0;
      var meta = null;
      var firstAudioFired = false;

      function handleLine(line) {
        if (!line) return;
        try {
          var obj = JSON.parse(line);
          if (typeof obj.t === 'string') {
            fullText += obj.t;
            bubbles.append(obj.t);
            if (onSentence) {
              while (true) {
                var remainder = fullText.slice(sentenceCursor);
                var speechChunk = chatbotExtractSpeechChunk(remainder, !firstAudioFired);
                if (!speechChunk) break;
                sentenceCursor += speechChunk.advance;
                if (speechChunk.text && speechChunk.text.length >= 3) {
                  onSentence(speechChunk.text, speechRequestId);
                  firstAudioFired = true;
                }
              }
            }
          } else if (typeof obj.replace === 'string') {
            fullText = obj.replace;
            bubbles.replace(obj.replace);
          } else if (obj.m) {
            meta = obj.m;
          }
        } catch (err) {
          // ignore malformed line
        }
      }

      function pump() {
        return reader.read().then(function(result) {
          if (signal.aborted) return;
          if (result.done) {
            if (buffer.trim()) handleLine(buffer.trim());
            // Flush zbytek věty do TTS (pokud zbylo cokoliv)
            if (onSentence) {
              var tail = fullText.slice(sentenceCursor).trim();
              if (tail.length >= 3) {
                onSentence(tail, speechRequestId);
                sentenceCursor = fullText.length;
              }
            }
            return { text: fullText, meta: meta };
          }
          buffer += decoder.decode(result.value, { stream: true });
          var nl;
          while ((nl = buffer.indexOf('\n')) !== -1) {
            var line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            handleLine(line);
          }
          return pump();
        });
      }

      return pump();
    });
  }

  function chatbotPrewarmChat() {
    if (chatbotWarmedUp) return;
    chatbotWarmedUp = true;
    try {
      fetch(CHATBOT_API_URL, { method: 'GET', cache: 'no-store' }).catch(function() {});
    } catch (err) {
      // ignore
    }
    if (chatbotState.voiceOutputEnabled) {
      chatbotPrewarmTts();
    }
  }

  function chatbotSyncUndoBanner() {
    if (typeof document === 'undefined') return;
    var existing = document.getElementById('chatbot-undo-action-btn');
    var canUndo = actionDispatcher && typeof actionDispatcher.canUndo === 'function' && actionDispatcher.canUndo();
    if (!canUndo) {
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      return;
    }
    if (!existing) {
      existing = document.createElement('button');
      existing.id = 'chatbot-undo-action-btn';
      existing.type = 'button';
      existing.style.cssText = 'position:fixed;bottom:18px;left:18px;z-index:9999;padding:8px 14px;border-radius:999px;border:1px solid rgba(56,189,248,0.45);background:rgba(15,23,42,0.92);color:#e2e8f0;font-size:12px;font-family:monospace;cursor:pointer;backdrop-filter:blur(8px);box-shadow:0 8px 24px rgba(0,0,0,0.35);';
      existing.addEventListener('click', function() {
        actionDispatcher.undoLastActionAsync().then(function(result) {
          if (result.undone) return chatbotSyncUndoBanner();
          existing.textContent = chatbotLanguage() === 'en' ? 'Couldn\u2019t undo, the page has changed' : 'Vr\u00e1tit se to nepoda\u0159ilo, str\u00e1nka se zm\u011bnila';
          setTimeout(chatbotSyncUndoBanner, 2500);
        });
      });
      document.body.appendChild(existing);
    }
    existing.textContent = (typeof currentLang !== 'undefined' && currentLang === 'en') ? 'Undo last action' : 'Vr\u00e1tit posledn\u00ed akci';
  }

  function chatbotDeliverLocalResult(replyText, replyActions, modeAtSend, wantsVoice, speechRequestId, customSuggestions, decisionTrace) {
    var bubbles = chatbotCreateStreamingBubbles();
    if (bubbles) {
      bubbles.replace(replyText);
      if (decisionTrace && typeof bubbles.attachTrace === 'function') bubbles.attachTrace(decisionTrace);
    }

    chatbotState.messages.push({ role: 'assistant', content: replyText });
    chatbotState.isProcessing = false;

    // Update workbench + quick replies from defaults or dynamic suggestions
    var defaultWb = chatbotDefaultWorkbench(modeAtSend);
    defaultWb.artifactBody = replyText.slice(0, 420);
    chatbotSetMode(modeAtSend, false);
    chatbotRenderWorkbench(defaultWb);
    var repliesToRender = (Array.isArray(customSuggestions) && customSuggestions.length > 0)
      ? customSuggestions.map(function(s) { return { text: s, value: s }; })
      : (chatbotModeMeta(modeAtSend).replies || []);
    chatbotRenderQuickReplies(chatbotDOM.heroQuickReplies, repliesToRender);
    chatbotRenderQuickReplies(chatbotDOM.quickReplies, repliesToRender);

    if (wantsVoice && replyText) {
      chatbotPrepareSpeechOutput();
      chatbotSpeakText(replyText, replyText);
    }

    if (!chatbotState.isWidgetOpen) {
      chatbotUnreadCount++;
      chatbotUpdateUnreadBadge();
    }

    chatbotTrack('answer_source', 'local');
    if ((!Array.isArray(replyActions) || replyActions.length === 0) && replyText && replyText.length >= 40) {
      var groundedMatch = actionDispatcher.groundEvidenceInDom(replyText, { durationMs: 4200 });
      if (groundedMatch) {
        if (ghostOverlay) {
          ghostOverlay.setLocale(chatbotLanguage() === 'en' ? 'en' : 'cs');
          ghostOverlay.showSpotlight(groundedMatch.subElement, {
            durationMs: 4200,
            label: chatbotLanguage() === 'en' ? 'Verified source on page' : 'Ověřený zdroj na stránce',
          });
        }
        chatbotTrack('dom_action', 'ground_evidence');
      }
    }
    chatbotExecuteActions(replyActions, 400);
  }

  async function chatbotProceedWithRemoteStream(text, modeAtSend, wantsVoice, speechRequestId, verifiedText) {
    chatbotRequest = new AbortController();
    var signal = chatbotRequest.signal;
    var allowed = await chatbotCanAskProvider(text, signal);
    if (signal.aborted) return;
    if (!allowed) {
      var turn = verifiedText ? { text: verifiedText } : handleLukasConversationalTurn(text, chatbotGetLukasNlgGraph(), {
        discourseContext: lukasDiscourseContext, isFallback: true
      });
      chatbotDeliverLocalResult((turn && turn.text) || chatbotText('chatbot.fallback', 'Na to teď neznám odpověď.'),
        [], modeAtSend, wantsVoice, speechRequestId, turn && turn.suggestions);
      return;
    }
    var streamSpeechStarted = false;

    if (wantsVoice) {
      chatbotPrepareSpeechOutput();
    }

    // Create streaming assistant bubbles immediately (no typing dots - text pops in)
    var bubbles = chatbotCreateStreamingBubbles();

    function onSentence(sentence, reqId) {
      if (!wantsVoice) return;
      streamSpeechStarted = true;
      chatbotSpeakStreamingSentence(sentence, sentence, reqId);
    }

    chatbotStreamFromAgent(text, modeAtSend, bubbles, onSentence, speechRequestId, signal)
      .then(function(result) {
        if (signal.aborted) return;
        var mode = chatbotNormalizeMode((result && result.meta && result.meta.mode) || modeAtSend);
        var message = (result && result.text ? result.text.trim() : '') || chatbotText('chatbot.fallback', 'Teď jsem to nezvládl. Zkus to prosím znovu.');
        var meta = (result && result.meta) || {};

        // If server sent a "replace" chunk, bubble already shows it; otherwise ensure trim
        if (bubbles) bubbles.replace(message);

        chatbotState.messages.push({ role: 'assistant', content: message });
        chatbotState.isProcessing = false;

        // Update workbench + quick replies from defaults (client-side, fast)
        var defaultWb = chatbotDefaultWorkbench(mode);
        defaultWb.artifactBody = message.slice(0, 420);
        chatbotSetMode(mode, false);
        chatbotRenderWorkbench(defaultWb);
        var defaultReplies = chatbotModeMeta(mode).replies || [];
        chatbotRenderQuickReplies(chatbotDOM.heroQuickReplies, defaultReplies);
        chatbotRenderQuickReplies(chatbotDOM.quickReplies, defaultReplies);

        // Handle action
        var action = meta.action || null;
        var voiceDirective = chatbotResolveVoiceDirective(action);
        if (voiceDirective === 'off') {
          chatbotSetVoiceOutput(false, { silent: true });
        }

        if (message && !streamSpeechStarted && wantsVoice && voiceDirective !== 'off') {
          chatbotSpeakText(message, message);
        }

        if (!chatbotState.isWidgetOpen) {
          chatbotUnreadCount++;
          chatbotUpdateUnreadBadge();
        }

        if (action && action.type !== 'voice_output') {
          chatbotScheduleAction(function() { chatbotExecuteAction(action); }, 600);
        }

        if (Array.isArray(meta.actions) && meta.actions.length > 0) {
          chatbotExecuteActions(meta.actions, 600);
        }
      })
      .catch(function(err) {
        if (signal.aborted) return;
        chatbotState.isProcessing = false;

        chatbotTrack('chat_error', err && err.limitReached
          ? 'limit_reached'
          : (navigator.onLine === false ? 'failed_offline' : 'failed_online'));

        if (err && err.limitReached) {
          var limitData = err.limitData || {};
          var fb = limitData.fallback || {};
          var msg = fb.message || 'Zdá se, že jsme si pěkně popovídali. Pokud potřebuješ pokračovat, napiš mi přímo na lukas.drsticka@gmail.com.';
          if (bubbles) bubbles.replace(msg);
          chatbotState.messages.push({ role: 'assistant', content: msg });
          chatbotShowEmailFallback(fb);
          return;
        }

        console.warn('Chat stream unavailable');
        var turnFallback = verifiedText ? { text: verifiedText } : handleLukasConversationalTurn(text, chatbotGetLukasNlgGraph(), {
          discourseContext: lukasDiscourseContext,
          isFallback: true,
        });
        var fallback = (turnFallback && turnFallback.text) || chatbotText('chatbot.fallback', 'Jsem Lukáš AI – AI Hybridní Agent. K tomuto dotazu nemám v ověřeném přehledu přímou odpověď. Můžeš se podívat do portfolia, na ceník nebo mi napsat na lukas.drsticka@gmail.com.');
        if (bubbles) bubbles.replace(fallback);
        chatbotState.messages.push({ role: 'assistant', content: fallback });
        if (turnFallback && turnFallback.suggestions && turnFallback.suggestions.length > 0) {
          var fbReplies = turnFallback.suggestions.map(function(s) { return { text: s, value: s }; });
          chatbotRenderQuickReplies(chatbotDOM.heroQuickReplies, fbReplies);
          chatbotRenderQuickReplies(chatbotDOM.quickReplies, fbReplies);
        }
        if (wantsVoice) {
          chatbotSpeakText(fallback, fallback);
        }
      });
  }

  function chatbotHandleSend(text) {
    if (!text || !text.trim()) return;
    if (chatbotState.isProcessing) return;
    text = text.trim();
    var turnDecision = turnTaking.handleUserUtterance(text);
    if (turnDecision.action === 'ignore-backchannel') {
      if (chatbotDOM.heroInput) chatbotDOM.heroInput.value = '';
      if (chatbotDOM.chatInput) chatbotDOM.chatInput.value = '';
      return;
    }
    if (turnDecision.action === 'resume-previous' && turnDecision.resumeText) {
      var resumeCopy = turnDecision.resumeText;
      if (chatbotDOM.heroInput) chatbotDOM.heroInput.value = '';
      if (chatbotDOM.chatInput) chatbotDOM.chatInput.value = '';
      chatbotRenderBubble(chatbotDOM.heroMessages, 'user', text);
      chatbotRenderBubble(chatbotDOM.messages, 'user', text);
      chatbotDeliverLocalResult(resumeCopy, [], chatbotNormalizeMode(chatbotState.mode), chatbotState.voiceOutputEnabled, chatbotSpeechRequestId);
      return;
    }
    var turnId = ++chatbotTurn;
    if (chatbotTourActive) chatbotTourStop();
    chatbotCancelActions();

    chatbotAnalytics.message(text);

    if (chatbotDOM.heroInput) chatbotDOM.heroInput.value = '';
    if (chatbotDOM.chatInput) chatbotDOM.chatInput.value = '';

    chatbotHideQuickReplies();
    chatbotRenderBubble(chatbotDOM.heroMessages, 'user', text);
    chatbotRenderBubble(chatbotDOM.messages, 'user', text);

    var voiceCommand = chatbotDetectVoiceOutputCommand(text);
    if (voiceCommand) {
      chatbotSetVoiceOutput(voiceCommand === 'on');
      return;
    }

    chatbotState.isProcessing = true;
    chatbotState.messages.push({ role: 'user', content: text });

    // Stop any previous audio, reset speech request id for this turn
    if (chatbotState.voiceOutputEnabled) {
      chatbotStopSpeech();
    }
    var modeAtSend = chatbotNormalizeMode(chatbotState.mode);
    var wantsVoice = chatbotState.voiceOutputEnabled && !(window.aiVoice && window.aiVoice.state && window.aiVoice.state.status === 'active');
    var speechRequestId = chatbotSpeechRequestId;

    var lead = prepareExplicitLead(text, chatbotLanguage());
    if (lead) {
      chatbotPrepareLeadForm(lead);
      chatbotDeliverLocalResult(lead.reply, [], modeAtSend, wantsVoice, speechRequestId);
      return;
    }

    var domLinks = collectDomSiteLinks();
    var profileLinks = extractProfileSiteLinks(LUKAS_PROFILE);
    var knownPaths = new Set();
    var allSiteLinks = [];
    [].concat(profileLinks, domLinks).forEach(function(l) {
      if (l && l.path && !knownPaths.has(l.path)) {
        knownPaths.add(l.path);
        allSiteLinks.push(l);
      }
    });

    var explicitNav = hasExplicitUiActionIntent(text);
    var matchedLink = explicitNav ? findSiteLinkIntent(text, allSiteLinks) : null;
    var availablePaths = allSiteLinks.map(function(l) { return l.path; });

    var control = chatbotFindLiveControl(text);
    if (control) {
      var controlEl = chatbotQuerySafe(control.selector);
      var alreadyOpen = control.kind === 'accordion' && !!controlEl && (controlEl.open === true || controlEl.getAttribute('aria-expanded') === 'true');
      Promise.resolve(alreadyOpen || chatbotClickTarget({ selector: control.selector }, control.tool)).then(function(ok) {
        if (turnId !== chatbotTurn) return;
        var english = chatbotLanguage() === 'en';
        var name = '\u201e' + control.label + '\u201c';
        var done = control.kind === 'tab' ? (english ? 'Switched to ' : 'P\u0159epnul jsem na ')
          : alreadyOpen ? (english ? 'Already open: ' : 'U\u017e je otev\u0159en\u00e9: ') : (english ? 'Expanded ' : 'Rozbalil jsem ');
        chatbotDeliverLocalResult(ok ? done + name + '.' : (english ? 'I couldn\u2019t open ' + name + ' here.' : name + ' se mi tady nepoda\u0159ilo otev\u0159\u00edt.'),
          ok ? [{ tool: 'highlight_element', args: { selector: control.selector } }] : [], modeAtSend, wantsVoice, speechRequestId);
      });
      return;
    }

    var deictic = pageContextSensor
      ? resolveDeicticReference(text, pageContextSensor.snapshot())
      : null;
    var effectiveQuery = (deictic && deictic.resolved) ? deictic.enrichedQuery : text;

    var engine = chatbotGetLukasEngine();
    engine.respond({
      text: effectiveQuery,
      now: new Date(),
      availablePaths: availablePaths,
      history: chatbotState.messages.slice(0, -1).filter(function(m) { return m && m.role === 'user'; }).map(function(m) { return m.content; }),
    }).then(function(localResult) {
      if (turnId !== chatbotTurn) return;
      if (isReadyLocalAnswer(localResult)) {
        var replyText = localResult.text;
        var driftCheck = verifyAnswerAgainstLiveDom(replyText, { locale: chatbotLanguage() === 'en' ? 'en' : 'cs' });
        if (driftCheck && driftCheck.status === 'drifted' && driftCheck.disclaimerText) {
          replyText = replyText + ' ' + driftCheck.disclaimerText;
          chatbotTrack('fact_drift_detected', driftCheck.kind || 'price');
        }
        var replyActions = chatbotLiveActions(text, localResult.actions || []);
        var replySuggestions = localResult.suggestions && localResult.suggestions.length ? localResult.suggestions : undefined;

        if (explicitNav && matchedLink && replyActions.length === 0) {
          replyActions = [{ tool: 'navigate', args: { path: matchedLink.path, label: matchedLink.label } }];
        }

        chatbotDeliverLocalResult(replyText, replyActions, modeAtSend, wantsVoice, speechRequestId, typeof replySuggestions !== 'undefined' ? replySuggestions : undefined, localResult && localResult.reason === 'known' ? localResult.decisionTrace : null);
        return;
      }

      if (explicitNav && matchedLink) {
        var replyText = (chatbotLanguage() === 'en' || isForeignQuestion(localResult) ? 'Opening ' : 'Otevírám ') + matchedLink.label + '.';
        var replyActions = [{ tool: 'navigate', args: { path: matchedLink.path, label: matchedLink.label } }];
        chatbotDeliverLocalResult(replyText, replyActions, modeAtSend, wantsVoice, speechRequestId, typeof replySuggestions !== 'undefined' ? replySuggestions : undefined, localResult && localResult.reason === 'known' ? localResult.decisionTrace : null);
        return;
      }

      // Cizí jazyk: české věty nepatří, odpoví model. Ověřená česká věta jádra zůstane jako záloha.
      if (isForeignQuestion(localResult)) {
        chatbotProceedWithRemoteStream(text, modeAtSend, wantsVoice, speechRequestId,
          localResult.reason === 'known' ? localResult.text : '');
        return;
      }

      // 100% lokální sémantická syntéza NLG s vícekolovým diskurzem (0 Kč, bez nutnosti externího cloudu či placených API)
      var nlgGraph = chatbotGetLukasNlgGraph();
      var turnResult = handleLukasConversationalTurn(text, nlgGraph, {
        discourseContext: lukasDiscourseContext,
      });
      if (turnResult && turnResult.handled) {
        chatbotDeliverLocalResult(turnResult.text, [], modeAtSend, wantsVoice, speechRequestId, turnResult.suggestions);
        return;
      }

      chatbotProceedWithRemoteStream(text, modeAtSend, wantsVoice, speechRequestId);
    }).catch(function() {
      if (turnId !== chatbotTurn) return;
      var nlgGraph = chatbotGetLukasNlgGraph();
      var turnResult = handleLukasConversationalTurn(text, nlgGraph, {
        discourseContext: lukasDiscourseContext,
      });
      if (turnResult && turnResult.handled) {
        chatbotDeliverLocalResult(turnResult.text, [], modeAtSend, wantsVoice, speechRequestId, turnResult.suggestions);
        return;
      }
      chatbotProceedWithRemoteStream(text, modeAtSend, wantsVoice, speechRequestId);
    });
  }

  function chatbotFindContactForm() {
    return document.getElementById('contactForm') || document.querySelector('form[name="contact"], #contact-form');
  }

  function chatbotFindContactField(form, field) {
    if (!form) return null;
    var idMap = {
      name: 'contactName',
      email: 'contactEmail',
      service: 'contactService',
      message: 'contactMessage'
    };
    return document.getElementById(idMap[field]) || form.querySelector('[name="' + field + '"], #contact-' + field);
  }

  function chatbotScrollToForm(form) {
    if (!form) return;
    // Použij browser-native scrollIntoView. Offset zajišťuje CSS `scroll-margin-top`
    // (viz assets/styles.css `#contactForm`). Tohle je deterministic + survives layout shifts.
    try {
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      // Fallback pro starší browsery bez smooth scroll
      form.scrollIntoView(true);
    }
    // Re-scroll po dokončení layout shifts (typewriter, AI suggestions, agent reply bubble)
    chatbotScheduleAction(function() {
      try {
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) { /* noop */ }
    }, 650);
  }

  function chatbotPrepareLeadForm(lead) {
    var form = chatbotFindContactForm();
    if (!form) return;
    var service = chatbotFindContactField(form, 'service');
    var message = chatbotFindContactField(form, 'message');
    // Keep an existing draft and never copy conversation text or contact details.
    if (service && message && !message.value.trim() && Array.from(service.options).some(function(option) {
      return option.value === lead.service;
    })) service.value = lead.service;
    form.dataset.agentLead = 'true';
    chatbotScrollToForm(form);
  }

  function chatbotOpenContactForm() {
    var form = chatbotFindContactForm();
    if (form) chatbotScrollToForm(form);
    else window.location.href = 'mailto:lukas.drsticka@gmail.com';
  }

  function chatbotShowEmailFallback(fallbackData) {
    var existing = document.getElementById('chatbot-email-fallback');
    if (existing) existing.remove();

    var container = document.createElement('div');
    container.id = 'chatbot-email-fallback';
    container.className = 'chatbot-email-fallback';
    container.style.cssText = 'margin:12px 0;padding:14px 16px;border-radius:12px;background:rgba(99,102,241,0.08);border:1px solid rgba(99,102,241,0.25);display:flex;flex-direction:column;gap:10px;';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = chatbotLanguage() === 'en' ? 'Open the contact form' : 'Otevřít kontaktní formulář';
    btn.style.cssText = 'padding:10px 16px;border-radius:8px;border:0;background:#6366f1;color:#fff;font-weight:600;cursor:pointer;align-self:flex-start;';
    btn.addEventListener('click', chatbotOpenContactForm);

    var emailLink = document.createElement('a');
    emailLink.href = 'mailto:' + (fallbackData && fallbackData.email ? fallbackData.email : 'lukas.drsticka@gmail.com');
    emailLink.textContent = '✉ ' + (fallbackData && fallbackData.email ? fallbackData.email : 'lukas.drsticka@gmail.com');
    emailLink.style.cssText = 'color:#6366f1;text-decoration:none;font-weight:500;';

    container.appendChild(btn);
    container.appendChild(emailLink);

    var host = chatbotDOM.heroMessages || chatbotDOM.messages;
    if (host) {
      host.appendChild(container);
      chatbotScrollToBottom(host);
    }
  }

  function chatbotSyncWidgetMessages() {
    if (!chatbotDOM.messages) return;
    chatbotDOM.messages.innerHTML = '';
    chatbotState.messages.forEach(function(message) {
      chatbotRenderBubble(chatbotDOM.messages, message.role, message.content);
    });
  }

  function chatbotClearState() {
    chatbotTurn++;
    if (chatbotRequest) chatbotRequest.abort();
    chatbotRequest = null;
    if (chatbotTourActive) chatbotTourStop();
    if (window.aiVoice && window.aiVoice.end) window.aiVoice.end();
    chatbotSetVoiceOutput(false, { silent: true });
    chatbotCancelActions();
    actionDispatcher.clearComparison();
    actionDispatcher.clearDeicticHighlights();
    actionDispatcher.clearFovealCallout();
    actionDispatcher = new InPageActionDispatcher();
    chatbotSyncUndoBanner();
    lukasEngine = null;
    lukasDiscourseContext.clear();
    chatbotState.sessionId = null;
    chatbotStorageRemove(window.sessionStorage, CHATBOT_SESSION_ID_KEY);
    chatbotState.messages = [];
    var contactForm = chatbotFindContactForm();
    if (contactForm) delete contactForm.dataset.agentLead;
    chatbotState.isProcessing = false;
    chatbotUnreadCount = 0;
    chatbotUpdateUnreadBadge();
    if (chatbotDOM.heroMessages) chatbotDOM.heroMessages.innerHTML = '';
    if (chatbotDOM.messages) chatbotDOM.messages.innerHTML = '';

    chatbotShowWelcome();
    chatbotRenderWorkbench(chatbotDefaultWorkbench(chatbotState.mode));
    chatbotRenderQuickReplies(chatbotDOM.heroQuickReplies, chatbotModeMeta(chatbotState.mode).replies);
    chatbotRenderQuickReplies(chatbotDOM.quickReplies, chatbotModeMeta(chatbotState.mode).replies);
  }

  function chatbotSyncLocaleUI() {
    var locale = chatbotLocale();
    var helperNode = document.getElementById('hero-chat-helper');
    if (helperNode) helperNode.innerHTML = locale.helperNoteHtml;

    chatbotSetMode(chatbotState.mode, false);
    chatbotUpdateSpeechToggleButtons();

    var hasUserMessages = chatbotState.messages.some(function(message) {
      return message.role === 'user';
    });

    if (!hasUserMessages) {
      chatbotState.messages = [];
      if (chatbotDOM.heroMessages) chatbotDOM.heroMessages.innerHTML = '';
      if (chatbotDOM.messages) chatbotDOM.messages.innerHTML = '';
      chatbotShowWelcome();
      chatbotRenderWorkbench(chatbotDefaultWorkbench(chatbotState.mode));
      chatbotRenderQuickReplies(chatbotDOM.heroQuickReplies, chatbotModeMeta(chatbotState.mode).replies);
      chatbotRenderQuickReplies(chatbotDOM.quickReplies, chatbotModeMeta(chatbotState.mode).replies);
    }
  }

  function chatbotShowWelcome() {
    var welcome = chatbotWelcomeMessage();
    chatbotRenderBubble(chatbotDOM.heroMessages, 'assistant', welcome);
    chatbotRenderBubble(chatbotDOM.messages, 'assistant', welcome);
    chatbotMaybeRenderMemoryControls();
  }

  function chatbotOpenWidget() {
    if (!chatbotDOM.chatWindow) return;
    chatbotDOM.chatWindow.classList.remove('hidden');
    chatbotState.isWidgetOpen = true;
    chatbotUnreadCount = 0;
    chatbotUpdateUnreadBadge();
    chatbotSyncWidgetMessages();

    if (!chatbotState.messages.length && chatbotDOM.messages) {
      chatbotRenderBubble(chatbotDOM.messages, 'assistant', chatbotWelcomeMessage());
      chatbotMaybeRenderMemoryControls();
      chatbotRenderQuickReplies(chatbotDOM.quickReplies, chatbotModeMeta(chatbotState.mode).replies);
    }
  }

  function chatbotCloseWidget() {
    if (!chatbotDOM.chatWindow) return;
    chatbotDOM.chatWindow.classList.add('hidden');
    chatbotState.isWidgetOpen = false;
  }

  function chatbotInitHero() {
    chatbotDOM.heroInput = document.getElementById('hero-input');
    chatbotDOM.heroSend = document.getElementById('hero-send');
    chatbotDOM.heroMessages = document.getElementById('hero-messages');
    chatbotDOM.heroQuickReplies = document.getElementById('hero-quick-replies');
    chatbotDOM.heroSpeechToggle = document.getElementById('hero-speech-toggle');
    chatbotDOM.modeButtons = Array.prototype.slice.call(document.querySelectorAll('[data-agent-mode]'));
    chatbotDOM.heroModeBadge = document.getElementById('agent-mode-badge');
    chatbotDOM.workbenchSummary = document.getElementById('agent-summary');
    chatbotDOM.workbenchIntent = document.getElementById('agent-intent');
    chatbotDOM.workbenchSteps = document.getElementById('agent-steps');
    chatbotDOM.workbenchArtifactTitle = document.getElementById('agent-artifact-title');
    chatbotDOM.workbenchArtifactBody = document.getElementById('agent-artifact-body');
    chatbotDOM.workbenchCta = document.getElementById('agent-cta');

    if (!chatbotDOM.heroMessages) return;

    if (chatbotDOM.heroInput) {
      chatbotDOM.heroInput.addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          chatbotHandleSend(chatbotDOM.heroInput.value);
        }
      });
    }

    if (chatbotDOM.heroSend) {
      chatbotDOM.heroSend.addEventListener('click', function() {
        chatbotHandleSend(chatbotDOM.heroInput ? chatbotDOM.heroInput.value : '');
      });
    }

    if (chatbotDOM.heroSpeechToggle) {
      chatbotDOM.heroSpeechToggle.addEventListener('click', chatbotToggleVoiceOutput);
    }

    chatbotDOM.heroTourBtn = document.getElementById('hero-tour-btn');
    if (chatbotDOM.heroTourBtn) {
      chatbotTourEnsureStyle();
      chatbotDOM.heroTourBtn.addEventListener('click', chatbotTourOpenPicker);
    }

    chatbotDOM.modeButtons.forEach(function(btn) {
      btn.addEventListener('click', function() {
        chatbotSetMode(btn.getAttribute('data-agent-mode'));
      });
    });

    if (chatbotDOM.workbenchCta) {
      chatbotDOM.workbenchCta.addEventListener('click', function() {
        chatbotHandleSend(chatbotDOM.workbenchCta.getAttribute('data-value') || '');
      });
    }

    var heroSection = document.getElementById('hybridni-agent');
    if (heroSection) {
      var observer = new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
          chatbotState.isHeroVisible = entry.isIntersecting;
        });
      }, { threshold: 0.1 });
      observer.observe(heroSection);
    }

    chatbotShowWelcome();
    chatbotRenderWorkbench(chatbotDefaultWorkbench(chatbotState.mode));
    chatbotSetMode(chatbotState.mode);
  }

  function chatbotInitWidget() {
    chatbotDOM.chatBtn = document.getElementById('chatBtn');
    chatbotDOM.chatWindow = document.getElementById('chatWindow');
    chatbotDOM.chatInput = document.getElementById('chatInput');
    chatbotDOM.sendBtn = document.getElementById('sendBtn');
    chatbotDOM.closeChat = document.getElementById('closeChat');
    chatbotDOM.clearChat = document.getElementById('clearChat');
    chatbotDOM.messages = document.getElementById('messages');
    chatbotDOM.quickReplies = document.getElementById('quickReplies');
    chatbotDOM.unreadBadge = document.getElementById('unreadBadge');
    chatbotDOM.widgetModeBadge = document.getElementById('chat-mode-badge');
    chatbotDOM.widgetSpeechToggle = document.getElementById('widget-speech-toggle');

    if (!chatbotDOM.chatBtn) return;

    chatbotDOM.chatBtn.addEventListener('click', function() {
      if (chatbotState.isWidgetOpen) chatbotCloseWidget();
      else chatbotOpenWidget();
    });

    if (chatbotDOM.closeChat) {
      chatbotDOM.closeChat.addEventListener('click', chatbotCloseWidget);
    }

    if (chatbotDOM.clearChat) {
      chatbotDOM.clearChat.addEventListener('click', chatbotClearState);
    }

    if (chatbotDOM.widgetSpeechToggle) {
      chatbotDOM.widgetSpeechToggle.addEventListener('click', chatbotToggleVoiceOutput);
    }

    if (chatbotDOM.sendBtn) {
      chatbotDOM.sendBtn.addEventListener('click', function() {
        chatbotHandleSend(chatbotDOM.chatInput ? chatbotDOM.chatInput.value : '');
      });
    }

    if (chatbotDOM.chatInput) {
      chatbotDOM.chatInput.addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          chatbotHandleSend(chatbotDOM.chatInput.value);
        }
      });
    }

    if (chatbotDOM.messages) {
      chatbotRenderBubble(chatbotDOM.messages, 'assistant', chatbotWelcomeMessage());
      chatbotMaybeRenderMemoryControls();
    }
    chatbotRenderQuickReplies(chatbotDOM.quickReplies, chatbotModeMeta(chatbotState.mode).replies);
    chatbotSetMode(chatbotState.mode, false);
    chatbotUpdateSpeechToggleButtons();
    chatbotUpdateUnreadBadge();
  }

  window.addEventListener('beforeunload', function() {
    chatbotStopSpeech();
    if (chatbotPlaybackCtx && chatbotPlaybackCtx.state !== 'closed') {
      chatbotPlaybackCtx.close().catch(function() {});
    }
  });

  function chatbotSetupPrewarm() {
    // Keep-warm: prefetchni chat funkci jakmile je uživatel blízko sekce hybridního agenta,
    // nebo jakmile poprvé klikne do vstupu. Zabíjí Netlify cold start.
    var heroSection = document.getElementById('hybridni-agent');
    if (heroSection && 'IntersectionObserver' in window) {
      var io = new IntersectionObserver(function(entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            chatbotPrewarmChat();
            io.disconnect();
            break;
          }
        }
      }, { rootMargin: '400px 0px' });
      io.observe(heroSection);
    } else {
      // Fallback: prewarm po 2s
      setTimeout(chatbotPrewarmChat, 2000);
    }
    // První focus do inputu také prewarmne
    ['hero-input', 'chatInput'].forEach(function(id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('focus', chatbotPrewarmChat, { once: true });
    });
  }

  function chatbotInit() {
    chatbotState.memoryConsent = chatbotReadMemoryConsent();
    chatbotState.visitorId = chatbotState.memoryConsent ? chatbotGetVisitorId(true) : chatbotGetVisitorId(false);
    chatbotStorageRemove(window.localStorage, 'lukas_ai_voice_output');
    chatbotInitHero();
    chatbotInitWidget();
    chatbotSyncLocaleUI();
    chatbotSetupPrewarm();
    try {
      var handoff = actionDispatcher.consumeCrossPageAction(window.location.pathname);
      if (handoff && handoff.action && handoff.action.tool) {
        chatbotScheduleAction(function() {
          chatbotRunAction(handoff.action.tool, handoff.action.args || {});
        }, 420);
      }
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', chatbotInit);
  } else {
    chatbotInit();
  }

  window.aiChat = {
    state: chatbotState,
    send: chatbotHandleSend,
    clear: chatbotClearState,
    openWidget: chatbotOpenWidget,
    closeWidget: chatbotCloseWidget,
    setMode: chatbotSetMode,
    setVoiceOutput: chatbotSetVoiceOutput,
    ensureVoice: chatbotVoiceToken,
    // Pro hlasový hovor (voice.js): mikrofon nahrává, až agent domluví.
    isSpeaking: function () {
      return chatbotAudioPlaying
        || chatbotAudioQueue.length > 0
        || chatbotStreamSources.length > 0
        || !!chatbotPlaybackSource
        || !!(window.speechSynthesis && window.speechSynthesis.speaking);
    },
    stopSpeech: chatbotStopSpeech,
    tourStart: chatbotTourStart,
    reinit: chatbotInit
  };

  window.addEventListener('ld:languagechange', chatbotSyncLocaleUI);
})();
