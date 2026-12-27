# FrameMind Solution 5.0.1

FrameMind Solution is a provider-independent orchestration, knowledge and privacy layer. It is not a foundation model or LLM.

Version 5.0.1 hardens `LiveDomKnowledgeSync` price extraction so adjacent DOM elements are never concatenated into false amounts and unrelated containers sharing a single generic word do not trigger false drift warnings.

Version 5.0.0 introduces Live Fact Drift Guard, extended WebMCP tools, B2B ROI telemetry aggregation, and automated readiness audits:
- **Live Fact Drift Guard (`LiveDomKnowledgeSync`)**: Extracts verified price, time, and contact anchors from the live DOM (`extractFactAnchors`), verifies composed answers against live page facts (`verifyAnswerAgainstLiveDom`), and flags drift between cached snapshots and the live page (`auditSnapshotAgainstDom`).
- **Extended WebMCP Bridge (`WebMcpBridge`)**: Exposes `${prefix}_list_targets` and `${prefix}_plan_options` when `dispatcher` or `goalCatalog` are supplied, enabling structured browser-agent interoperability under existing `DataPolicy` gates.
- **B2B ROI Metrics (`AgentMetrics`)**: Extends the bounded PII-free metric vocabulary with `fact_drift_detected`, `mission_completed`, `goal_planned`, `dom_action:undo`, and `dom_action:self_healed`, plus `summarizeRoiMetrics()` for local zero-token coverage and automation ROI summaries.
- **Fleet Readiness Report (`scripts/readiness-report.mjs`)**: Generates `output/readiness-report.md` and `.json` (`npm run report:readiness`) auditing core sync status and deployment parity across consumer repositories.

Version 4.3.0 introduces local viewport/selection awareness, safe cross-page missions, and self-healing DOM target resolution:
- **Local Viewport & Selection Sensor (`PageContextSensor`)**: PII-free local observer of visible headings, active tabs/sections, and bounded user text selection, resolving Czech/English deictic references (`resolveDeicticReference`) such as *"tady to"* or *"tato cena"* without sending page dumps to external APIs.
- **Cross-Page Mission Recipe (`InPageActionDispatcher.scheduleCrossPageMission`)**: Queues up to 3 allowlisted visual steps (`highlight_element`, `compare_elements`, `switch_tab`, `open_accordion`) across page transitions via `sessionStorage` with a 15 s TTL and strict origin checks (no form writes or PII).
- **Self-Healing A11y DOM Graph (`SiteNavigation`, `InPageActionDispatcher.findTargetWithHealing`)**: Indexes accessible roles, landmarks, text hashes, and safe writable inputs (`ElementFingerprint`, `canWriteField`) so GhostPilot automatically recovers targets when CSS selectors or DOM wrappers change.

Version 4.2.0 unifies GhostPilot 4.0 orchestration, isolated Shadow-DOM visual guidance, and interactive goal planning:
- **Unified Agent Runtime (`AgentRuntime`, `createAgentRuntime`)**: Single orchestration layer coordinating local engine, action dispatcher, overlay HUD, and context sensor.
- **Shadow-DOM GhostPilot 4.0 Overlay (`GhostPilotOverlay`)**: Zero-dependency isolated HUD with Spotlight Curtain, minimum-jerk homing cursor with spectral trail, and Live Mission Bar offering one-click **Undo** and **Takeover** controls.
- **Interactive Goal Planning (`GoalWorkflowEngine`)**: Adds `isGoalPlanningQuery`, `buildCardPayload`, and `reviseCard` with live constraint chip updates and strict `excludedFeatures` filtering.

Version 4.1.0 makes GhostPilot reliable on real pages (verified on a real DOM with React 18, `tests-dom/`):
- **Waits for the page (`clickElementAsync`, `dispatchActionAsync`, `runActionChain`)**: React, Vue and animated controls update their state after the click event. The asynchronous methods wait up to 800 ms for the observable state before reporting failure. The synchronous `clickElement` still checks immediately and is only suitable for pages that update synchronously.
- **Undo that really undoes (`undoLastActionAsync`)**: tabs return to the previously selected tab and ARIA accordions close again, unless the visitor changed them in the meantime. `canUndo()` is true only when the last action can be reverted.
- **Finds controls without an `id`**: `<details>`, `aria-expanded` buttons and tabs get a selector computed from the live page structure. The agent's own UI is skipped.
- **More field types**: `select` (by value or unambiguous label), `date` (ISO or Czech format), `time` and `number`. A value the field does not accept leaves it unchanged. Passwords, payment data, files and checkboxes stay blocked.
- **Evidence highlighting**: "4 990 Kč" no longer matches inside "14 990 Kč", an amount shown at several places is not used as evidence on its own, and list items or cards are not merged into one sentence.
- **Comparison** succeeds only when two different elements were found.
- Evidence is searched inside one paragraph or heading first, so a general sentence no longer marks the start of a long block.
- An amount in CZK is read as a budget only when the visitor states a budget ("do 20 000 Kč", "mám rozpočet…"), not when they quote a price.

Version 4.0.0 hardens autonomous GhostPilot actions, speech privacy boundaries, and Czech turn-taking:
- **Hardened GhostPilot Action Verification (`ClickSafety`, `InPageActionDispatcher`, `ActionTransactionLog`)**: Blocks submit, payment, consent and credential controls before click execution; halts dependent action chains when an earlier step fails; verifies post-action DOM outcomes; and releases undo state immediately when chat is cleared.
- **Improved Czech Turn-Taking & Speech Privacy (`TurnTakingController`, `CzechConversationEngine`, `SpeechPrivacyGuard`, `FrameMindVoiceAdapter`)**: Refines Czech barge-in and thought-pause detection, aligns spoken prosody formatting, tightens speech privacy screening before TTS egress, and enforces explicit signed voice activation in host deployments (`FRAMEMIND_VOICE_CONSENT_SECRET`).
- **Expanded Privacy Release Verification (`docs/PRIVACY-CHECKLIST.md`)**: Adds concrete verification items for strict-mode network isolation, managed-mode history minimization, host action-chain safety, chat reset cleanup, and multilingual EU AI Act Article 50 disclosure.

Version 3.8.0 elevates conversational quality, adaptive interruption handling, multilingual understanding, and opt-in browser/WebRTC adapters:
- **Adaptive Turn-Taking & Barge-In (`TurnTakingController`, `classifyBargeIn`, `evaluateEndOfUtterance`)**: Distinguishes casual backchannels (*jo, jasně, aha, mm-hmm, yeah*) from true interruptions and resume requests (*pokračuj*); holds listening windows on dangling connectors or ellipses ("thought pauses"); preserves unspoken sentences for seamless resume; and cancels pending DOM actions on interrupt.
- **Natural Czech Conversation (`CzechConversationEngine`)**: Detects conversational register (`formal` / `informal` / `concise` / `neutral`), composes natural post-interrupt transitions (`composeNaturalCzechReply`), and formats spoken Czech prosody for TTS (`formatCzechSpeechProsody`) without altering visual chat bubble text.
- **Zero-Cost Multilingual Bridge (`MultilingualBridge`)**: Deterministic local language detection (< 0.5 ms) for 9 languages (`cs`, `sk`, `en`, `de`, `pl`, `uk`, `fr`, `es`, `it`), cross-lingual query expansion (`expandCrossLingualQuery`) into the local `IntentEngine`, `responsesByLang` support, and enriched `DecisionTrace` (`language`, `locale`, `register`, `translationMode`, `interrupted`).
- **Opt-In Browser WebGPU & LiveKit WebRTC Adapters (`BrowserWebGpuSemanticAdapter`, `LiveKitRealtimeVoiceAdapter`)**: Zero-mandatory-dependency adapters for 50+ language local browser embeddings (WebGPU with automatic WASM fallback and cached intent embeddings) and full-duplex WebRTC/LiveKit voice rooms gated fail-closed by `RealtimeVoiceSessionGuard`.

Version 3.5.0 introduces GhostPilot 3.0 reversible transactions, deterministic multi-step goal workflows, and audit-ready decision traces:
- **GhostPilot 3.0 (`ActionTransactionLog`, `setFormFieldValueSafe`, `verifyDomActionOutcome`, `querySelectorDeep`)**: Post-action DOM verification after clicks, accordions, and field writes; native prototype value setters for React/Vue/Next controlled inputs; bounded PII-free transaction stack with `undoLastAction()` / `undoAllActions()`; and open Shadow DOM traversal.
- **Deterministic Multi-Step Goal Planner (`GoalWorkflowEngine`)**: Local zero-token constraint extraction (budget, category, required/excluded features), structured workflow steps, explainable exclusion reasons, and live `reviseConstraint()` recalculation with exact `added`/`removed` deltas.
- **Enterprise Decision Trace (`DecisionTrace`)**: Every `FrameMindResponse` carries a PII-free `decisionTrace` with resolution path (`local-deterministic`, `ngram-semantic`, `safety-shield`, `managed-provider`, `deferred`), measured `latencyMs`, `cloudTokensUsed`, and verified source SHA-256 hash.
- **Progressive WebMCP & Realtime Voice Contracts (`WebMcpBridge`, `RealtimeVoiceSessionGuard`)**: Optional WebMCP tool discovery/registration and fail-closed `DataPolicy` gating for full-duplex WebRTC/WebSocket voice adapters with barge-in cancellation.

Version 3.1.0 extends `AgentMetrics` with bounded, PII-free ROI metrics (`answer_source`: `local`/`llm`/`fallback`, and `dom_action`: executed UI action codes) so deployments can measure local zero-token resolution share and page-control engagement without storing visitor text.

Version 3.0.0 introduces shared contracts for confirmed leads and aggregate agent metrics, with a self-hosted delivery service in `services/delivery`. Viktorka sends confirmed club contacts and its weekly digest through Stalwart. FrameMind.cz uses the service for confirmed enquiries and analytics. Lukáš AI uses it for weekly statistics and handles contact submissions through Netlify Forms. [Production delivery and verification](docs/OWN-DELIVERY-CHECKPOINT-20261115.md)

Version 2.8.0 introduces Deictic Visual Grounding, Causal DOM Unfolding, and Minimum-Jerk Homing Kinematics in `InPageActionDispatcher`:
- **Three-Tier Deictic Sub-Node Highlighting (`buildDeicticTextMap`, `findDeicticTextMatch`, `highlightTextRange`, `groundEvidenceInDom`)**: Maps Czech diacritic-folded text back to exact DOM `Text` node offsets, applying simultaneous Tier 1 `CSS.highlights` (`::highlight(framemind-source)`), Tier 2 sub-element focus (`fm-deictic-subelement`), and Tier 3 container pulse (`fm-highlight-pulse`).
- **Causal Ancestor Unfolder (`unfoldAncestors`)**: Automatically detects and unfolds closed `<details>` accordions, collapsed `[aria-expanded="false"]` controllers, and hidden `[role="tabpanel"]` tabs in top-down order before highlighting or clicking inside them.
- **Minimum-Jerk Kinematic & Closed-Loop Homing Cursor (`minimumJerkProgress`, `computeMinimumJerkTrajectoryPoint`, `homingLockToElement`)**: Implements Flash & Hogan (1985) 5th-order minimum-jerk polynomial trajectory ($10\tau^3 - 15\tau^4 + 6\tau^5$) with biological perpendicular Bézier arc and closed-loop `getBoundingClientRect()` visual servoing that waits for scroll velocity to settle before locking and clicking.
- **Synchronized Comparative Multi-Highlight (`compareElements`, `activateComparativeFocus`, `clearComparison`)**: Simultaneous multi-target comparison with circled numeral badges (`①`, `②`, etc.) and voice cue-point focus shifting between compared elements.
- **Foveal Callout Badge (`showFovealCallout`, `clearFovealCallout`)**: Floating contextual status pill (`#fm-foveal-callout`) anchored to the target's `BoundingClientRect` with automatic viewport-top collision flip (`top` vs `bottom`).

Version 2.7.0 introduces GhostPilot 2.0 and the DOM Action Graph for deterministic, zero-token UI control:
- **Autonomous DOM Interactions (`InPageActionDispatcher`)**: Direct, safe execution of UI interactions including `click_element`, `switch_tab`, `open_accordion`, `fill_field`, and `inspect_item`. Interacts with existing tabs (ARIA `tab`, `tabpanel`), accordions (`details`, `aria-expanded`), and form inputs without modifying page markup.
- **Action Chains & InterruptWatcher (`InPageActionDispatcher`)**: Sequential execution of complex interaction workflows (`runActionChain`) backed by `InterruptWatcher`, which immediately aborts pending autonomous actions upon manual user intervention (click, scroll, keydown, touch).
- **Cross-Page Action Handoff (`scheduleCrossPageAction`, `consumeCrossPageAction`)**: Safely preserves and executes queued interactive actions across page transitions via `sessionStorage` with TTL and origin safeguards.
- **Voice-Action Sentence Synchronization (`PendingActionCoordinator`)**: Multi-cue sequence coordination linking action triggers (`notifyCuePoint`) to precise sentence boundaries in TTS voice playback with failsafe fallback timers.
- **DOM Action Graph Discovery (`SiteNavigation`)**: Dynamic real-time collection of interactive targets (`collectDomInteractiveTargets`, `findInteractiveTargetIntent`) with fuzzy Czech matching, intent keyword recognition, and stopword-aware scoring.

Version 2.6.0 adds an answer gate (`AnswerGate`, on by default, `answerGate.enabled: false`
restores the earlier behaviour). The core answers on its own only with direct lexical evidence
for the intent that answers. It passes the message to the host's model (`reason: 'unknown'`,
`deferred`, `suggestedIntent`) when:
- the intent was only deduced from record content (`deduced`). The `KnowledgeReasoner` intent
  deduction from 2.5.0 is a suggestion, never an answer;
- a semantic (similarity) choice leaves any content word of the message outside the intent's
  vocabulary (`uncovered`). The vocabulary is the intent's keywords, examples, patterns and
  facet keywords; slots, named record values, numbers and tenant `neutralTerms` do not count;
- a lexical, facet or slot match carries at least three content words outside the vocabulary
  and more of them than covered ones (`uncovered`);
- the message is a negated wish ("Nechci sídlo", "historii a ne sídlo", `negation`), while contrastive repairs toward another known intent ("Nechci automatizaci, ale ceník webů", "Myslel jsem články a ne sídlo") resolve locally to the positive target;
- the message is an open-ended opinion or advisory question ("Co si myslíš o…", "Má podle tebe smysl…", `uncovered`), so static templates are never forced on open-ended questions;
- the composed answer would repeat the previous reply word for word or re-emit the same static record template on a follow-up turn without a new facet or slot (`repeat`).
A deferred turn never sets the active intent, live or in stateless `history` replay. Natural conversational bridges ("Super, díky, a…", "Aha rozumím, a…") are stripped before follow-up resolution (`stripConversationalBridge`), and follow-up turns over multi-sentence records extract only the targeted 1–2 sentences (`deduceFacet`) without requiring pre-programmed facet keywords.

Version 2.5.0 added `KnowledgeReasoner` (fact signatures, query focus, budget conclusions).

Version 2.1.0 elevates local conversational intelligence across five layers without external API dependencies:
- **Slot-Pivot & Mention-Pivot Ellipsis (`FrameMindEngine`)**: Short follow-ups that only supply a new slot or named entity consumed by the active rule ("A béčko?", "A 2016?", "A s Olomoucí?", "A web?") pivot the active intent locally, including during stateless `history` replay.
- **Colloquial Czech Synonyms & 1-Edit Typo Tolerance (`text.ts`, `IntentEngine`, `SemanticIntents`)**: Secondary fallback pass expands colloquial Czech expressions (`expandCzechSynonyms`) and tolerates single-character substitutions or adjacent transpositions on words >= 6 characters (`isWithinOneEdit`).
- **Multi-Facet & Compound Multi-Intent Composition (`ResponseFacets`, `FrameMindEngine`)**: Combines multiple supplementary facets (`resolveRuleFacet`, e.g. `voice+existing_web`) without duplicating `{{record.content}}`, and resolves two-clause factual compound questions in a single turn (`secondaryIntent`).
- **Progressive Disclosure (`FrameMindEngine`, `ResponseFacets`)**: Follow-up facet turns on a record the visitor already saw in the current session omit the redundant `{{record.content}}` overview prefix.
- **Budget Slot Extraction (`IntentEngine`)**: Extracts Czech budget constraints (`budgetKc`, e.g. "do 10 000 Kč", "do 8 tisíc") into `context.slots`.

Version 2.0.0 enables built-in character n-gram semantic intent resolution by default in `withIntentTraining`, makes stateless `replayHistory` asynchronous so semantic and facet follow-ups work across serverless turns, and adds object-array projection (`{{partners.name}}`) in `ResponseComposer`.

Version 1.8.0 lets a `selectBy` entry take its value from the visitor's text
(`mentioned: true`): the record whose `data[dataField]` the text names, in any Czech word
form, with known values read from the store (live records), never from a phrase list. Other
selectors' slots narrow the candidates and each selector may carry its own `template`. Once
the text names a known value, the rule never answers with its default record; a tie or no
candidate leaves the question to the next layer ("Jak jsme hráli se Slavonínem?" no longer
gets the last match against another opponent). Words that name such a value are not
passed to the semantic layer as intent evidence.

Version 1.7.0 adds a built-in, model-free resolver for that layer
(`ngramSemanticIntents`: TF-IDF over character n-grams of normalized, stemmed text).
It runs in-process in browsers and serverless functions without any download.

Version 1.6.0 adds an opt-in semantic decision layer: when lexical detection returns
`unknown`, a host-supplied local embedding model may select an existing intent, whose
rule still composes the answer from verified knowledge. It never generates text and
requires `processing: 'local'`. See [semantic intents](docs/SEMANTIC-INTENTS.md).

Version 1.5.0 adds opt-in standalone social intents and selects slot values by
their last occurrence in the visitor's message. Each consumer defines its own
social phrases, business rules, factual records and action permissions.

Version 1.4.0 adds owner-reviewed, tenant-scoped intent training packs through
`withIntentTraining`. Corrections match a whole normalized message and select an
existing intent. They leave factual sources, freshness checks and permissions in
the normal engine path. See [local training](docs/INTENT-TRAINING.md).

Version 1.2 adds a canonical fail-closed DataPolicy, provider-neutral voice contracts,
SpeechPrivacyGuard, allowlisted telemetry, and a server-only Azure Speech adapter.
Processing mode, retention mode, and voice mode are separate controls.

Version 1.2.1 answers locally only on the message's own lexical evidence: the follow-up
bonus no longer lets the previous topic capture an unrelated question, which now goes to
`unknown` (and to the managed model when enabled). Rules may add `ageRangeTemplate` to
answer an age without a birth year with both grounded candidate records.

Version 1.2.2 adds `history` to `FrameMindRequest`: stateless hosts (serverless handlers
that create the engine per request) pass prior user turns and a fresh dialogue context is
rebuilt from them, so a follow-up such as "A kdy trénujou?" keeps the age said earlier.
Unsafe turns are skipped; a live session context is never overwritten.

Version 1.2.3 reads a child's age written as a word ("je mu osm", "sedm let", "osmiletý")
in an age context only, adds tenant `slotPatterns` (e.g. a club category typed as "u9" →
`category: "U-9"`, linear-time regex subset only) and lets a rule's `selectBy` be an array
tried in order (the first entry drives `ageRangeTemplate`).

Version 1.2.4 lets one rule combine a default `recordId` with `selectBy`: a slot present
in the context picks its record (e.g. "A kolik to stojí?" after automation → the automation
price), otherwise the default record answers. A present slot without a matching record is
never replaced by the default.

Version 1.3.0 adds four opt-in features; a configuration without them behaves as 1.2.4:
- `facets` on a response rule: exactly one matching facet (keywords as whole words, also
  stemmed) replaces the rule's template, so "Kde je školička?" gets only the place. A short
  message without its own intent ("A kde?", max 5 words) is answered by a facet of the
  previous intent's rule. The response carries `facet`.
- `slotDependencies` in the config: when a slot changes value, dependent slots are cleared
  unless the same message sets them (`{ child: ['childAge', 'birthYear'] }`).
- `listConjunction` in the config: array data render as "pondělí a čtvrtek".
- `engine.upsertRecords(records)`: adds or replaces validated records in a running engine
  (live data that arrive after start).

Version 1.0 provides:

- deterministic local intent matching and slot extraction;
- versioned knowledge records with source and freshness checks;
- ephemeral session context without transcript persistence;
- allowlisted actions that never derive URLs from conversation text;
- local-first response composition;
- an explicitly gated optional provider layer;
- a circuit breaker, privacy guard and local-only voice capability checks;
- a disabled learning sink by default.

Version 1.0.2 additionally verifies knowledge hashes against their content, makes action permission request-scoped, rejects unsafe tenant regular expressions, minimizes managed-provider payloads and provides bounded session isolation for shared server deployments.

Version 1.0.3 keeps SHA-256 verification compatible with ES2019 browser bundles and compiles the distributed core to that target.

Version 1.0.4 introduces the universal `SiteNavigation` module: domain-agnostic DOM scanning for links and dropdown menus, explicit UI action intent detection, fuzzy query-to-link/menu matching with Czech stop-word filtering, and `PendingNavigationManager` for coordinating text/voice TTS playback with page transitions.

`strict` mode never calls a provider. `managed` mode requires an enabled adapter and explicit per-request permission. Known local intents are always resolved before any provider is considered.

## Secure deployment

Browser deployments may keep one `FrameMindEngine` instance per visitor. A server that shares an engine between visitors must configure `sessions.requireSessionId: true` and pass an opaque `sessionId` with every request. Session storage is memory-only, bounded by `maxSessions`, and expires after `idleTtlMs`.

Managed-provider requests require both `allowManagedProvider: true` and an explicit `providerText`. FrameMind never silently substitutes the raw local request. Callers should redact `providerText`; no context slots leave the local boundary unless named in `provider.allowedContextSlots`.

Configured intent patterns use a deliberately restricted regular-expression subset. Repetition, lookarounds, backreferences and patterns longer than 200 characters are ignored.

## Build and test

```bash
npm ci
npm test
```

`dist/` is committed so consuming agents can use a Git subtree without registry access or nested dependency installation during a Netlify build.

## Distribution

Consumers import the versioned `dist/index.js` entry from `vendor/framemind-solution`. Club/persona facts, intents, actions and knowledge snapshots belong to the consumer repository, not this core.

Consumer distribution targets and how the core gets there:

| Consumer | Vendoring | Sync |
|---|---|---|
| `viktorie-prerov-agent` | Git subtree | `git subtree pull --prefix=vendor/framemind-solution <core> main --squash` |
| `framemind-hybrid-sport-agent` | Git subtree | same as above, from its own clone |
| `FrameMind web` (framemind.cz) | plain copy (`dist`, `src`, `tests`, package files, README) | `git -C <core> archive <sha> \| tar -x -C vendor/framemind-solution` |
| `Luk-Dr-ti-ka-web-Foto-a-AI` (personal web) | plain copy (same files, plus `tsconfig.json`) | same as above |
| `framemind-hybrid-agent` (business reference template) | plain copy | same as above |

Consumers that run `scripts/verify-compliance.mjs` (Viktorka, framemind.cz) also keep `coreVersion` in `docs/compliance/deployment-profile.json` equal to the vendored version.

In this workspace, `node scripts/sync-agent-core.mjs --apply` copies the enumerated files for this change and verifies SHA-256. `--check` is read-only.
It does not synchronize unrelated core changes or copy client facts/configuration.

## Compliance boundary

This package provides technical privacy and transparency controls. It is not legal certification of GDPR or EU AI Act compliance.
