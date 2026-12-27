import { normalizeText } from './text.js';

export interface WorkflowOption {
  id: string;
  label: string;
  category: 'agents' | 'sports' | 'websites' | string;
  priceKc: number;
  monthlyKc?: number;
  features: string[];
  selector?: string;
}

export interface GoalConstraints {
  maxBudgetKc?: number;
  category?: string;
  requiredFeatures: string[];
  excludedFeatures: string[];
  wantsPrefill: boolean;
}

export interface ExcludedOption {
  option: WorkflowOption;
  reasons: string[];
}

export interface GoalPlanStep {
  id: string;
  kind: 'filter_options' | 'compare_options' | 'prefill_brief' | 'human_confirm';
  label: string;
  status: 'ready' | 'completed' | 'skipped';
}

export interface GoalPlan {
  constraints: GoalConstraints;
  matched: WorkflowOption[];
  excluded: ExcludedOption[];
  steps: GoalPlanStep[];
  summaryText: string;
  delta?: {
    added: string[];
    removed: string[];
  };
}

export interface GoalCardFeatureToggle {
  id: string;
  label: string;
  active: boolean;
  excluded: boolean;
}

export interface GoalCardBudgetPreset {
  label: string;
  maxBudgetKc: number | null;
  active: boolean;
}

export interface GoalCardAction {
  kind: 'compare' | 'prefill';
  label: string;
  targets?: string[];
  prefillNote?: string;
}

export interface GoalCardPayload {
  kind: 'goal-planner';
  summaryText: string;
  matched: WorkflowOption[];
  excluded: ExcludedOption[];
  constraints: GoalConstraints;
  delta?: {
    added: string[];
    removed: string[];
  };
  featureToggles: GoalCardFeatureToggle[];
  budgetPresets: GoalCardBudgetPreset[];
  actions: GoalCardAction[];
  plan: GoalPlan;
}

export interface GoalCardBuildOptions {
  budgetPresetsKc?: number[];
  locale?: 'cs' | 'en';
}

export interface GoalCardRevisionPatch {
  toggleFeature?: string;
  maxBudgetKc?: number | null;
  revisionQuery?: string;
}

const FEATURE_PATTERNS: ReadonlyArray<{ feature: string; labelCs: string; labelEn: string; pattern: RegExp }> = [
  { feature: 'voice', labelCs: 'Hlasový výstup', labelEn: 'Voice output', pattern: /\b(?:hlas\w*|voice|mluv\w*|audio)\b/ },
  { feature: 'calendar', labelCs: 'Kalendář / rezervace', labelEn: 'Calendar / booking', pattern: /\b(?:kalendar\w*|rezervac\w*|schuzk\w*|booking)\b/ },
  { feature: 'crm', labelCs: 'CRM / automatizace', labelEn: 'CRM / automation', pattern: /\b(?:crm|automatiz\w*|integrac\w*|webhook\w*)\b/ },
  { feature: 'actions', labelCs: 'Ovládání stránky', labelEn: 'Page control', pattern: /\b(?:akc\w*|ovlad\w*|actions|navigac\w*)\b/ },
  { feature: 'live_data', labelCs: 'Živá data', labelEn: 'Live data', pattern: /\b(?:ziv\w*\s+dat\w*|scrape|rozpis\w*|tabulk\w*)\b/ },
];

const PLANNING_CUE_RE = /\b(?:doporuc\w*|vyber\w*|navrhn\w*|porovn\w*|srovn\w*|filtr\w*|kalkul\w*|konfigur\w*|ktery\s+tarif|jaky\s+tarif|jakou\s+variant\w*|kterou\s+variant\w*|co\s+se\s+vejde|co\s+vybrat|recommend\w*|compare|which\s+plan|best\s+plan)\b/;

/**
 * Detects whether a visitor message expresses a multi-constraint planning / recommendation
 * goal that benefits from the deterministic GoalWorkflowEngine planner & Micro-UI card.
 */
export function isGoalPlanningQuery(query: string): boolean {
  const norm = normalizeText(query);
  if (!norm) return false;
  const constraints = extractGoalConstraints(query);
  const hasBudget = typeof constraints.maxBudgetKc === 'number';
  const hasFeatureConstraint = constraints.requiredFeatures.length > 0 || constraints.excludedFeatures.length > 0;
  const hasPlanningCue = PLANNING_CUE_RE.test(norm);

  if (hasBudget && (constraints.category || hasFeatureConstraint || hasPlanningCue || constraints.wantsPrefill)) {
    return true;
  }
  if (hasFeatureConstraint && (hasPlanningCue || constraints.wantsPrefill || constraints.requiredFeatures.length + constraints.excludedFeatures.length >= 2)) {
    return true;
  }
  if (hasPlanningCue && (constraints.category === 'agents' || constraints.category === 'websites' || constraints.category === 'sports')) {
    return true;
  }
  return false;
}

export function extractGoalConstraints(query: string): GoalConstraints {
  const norm = normalizeText(query);
  const constraints: GoalConstraints = {
    requiredFeatures: [],
    excludedFeatures: [],
    wantsPrefill: /\b(?:predvypl\w*|vypl\w*|priprav\w*\s+zadani|poptavk\w*|brief)\b/.test(norm),
  };

  // Budget extraction ("do 6 000 Kč", "do 10 tisíc", "max 8000 kc")
  const thousandMatch = norm.match(/\b(?:do|max(?:imalne)?|limit|rozpocet)\s*(\d{1,3})\s*(?:tisic\w*|tis\.?|k)\b/);
  const exactMatch = norm.match(/\b(?:do|max(?:imalne)?|limit|rozpocet)\s*(\d{1,3}(?:\s\d{3})+|\d{3,6})\s*(?:kc|korun\w*|czk)?\b/);
  if (thousandMatch?.[1]) {
    constraints.maxBudgetKc = Number(thousandMatch[1]) * 1000;
  } else if (exactMatch?.[1]) {
    const num = Number(exactMatch[1].replace(/\s+/g, ''));
    if (Number.isFinite(num) && num >= 500) constraints.maxBudgetKc = num;
  }

  // Category extraction
  if (/\b(?:klub\w*|sport\w*|fotbal\w*|hokej\w*|tym\w*)\b/.test(norm)) {
    constraints.category = 'sports';
  } else if (/\b(?:web\w*|strank\w*|landing|one[\s-]*page)\b/.test(norm) && !/\bagent\w*\b/.test(norm)) {
    constraints.category = 'websites';
  } else if (/\b(?:agent\w*|tarif\w*|chatbot\w*|balick\w*)\b/.test(norm)) {
    constraints.category = 'agents';
  }

  // Feature requirements & explicit exclusions ("bez hlasu", "nechci CRM")
  for (const item of FEATURE_PATTERNS) {
    if (!item.pattern.test(norm)) continue;
    const negated = new RegExp(`\\b(?:bez|nechci|nepotrebuj\\w*|vynech\\w*)\\s+(?:\\w+\\s+){0,2}${item.pattern.source}`).test(norm);
    if (negated) {
      constraints.excludedFeatures.push(item.feature);
    } else {
      constraints.requiredFeatures.push(item.feature);
    }
  }

  return constraints;
}

function formatKc(amount: number): string {
  return `${Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} Kč`;
}

function featureLabel(feature: string, locale: 'cs' | 'en' = 'cs'): string {
  const entry = FEATURE_PATTERNS.find((f) => f.feature === feature);
  if (!entry) return feature;
  return locale === 'en' ? entry.labelEn : entry.labelCs;
}

function evaluateOptions(constraints: GoalConstraints, catalog: WorkflowOption[]): {
  matched: WorkflowOption[];
  excluded: ExcludedOption[];
} {
  const matched: WorkflowOption[] = [];
  const excluded: ExcludedOption[] = [];

  for (const option of catalog) {
    const reasons: string[] = [];
    if (constraints.category && option.category !== constraints.category) {
      reasons.push(`Jiná kategorie (${option.category})`);
    }
    if (typeof constraints.maxBudgetKc === 'number' && option.priceKc > constraints.maxBudgetKc) {
      reasons.push(`Nad limitem ${formatKc(constraints.maxBudgetKc)} (stojí ${formatKc(option.priceKc)})`);
    }
    for (const req of constraints.requiredFeatures) {
      if (!option.features.includes(req)) {
        reasons.push(`Neobsahuje požadovanou funkci: ${featureLabel(req).toLowerCase()}`);
      }
    }
    for (const excl of constraints.excludedFeatures) {
      if (option.features.includes(excl)) {
        reasons.push(`Obsahuje vyřazenou funkci: ${featureLabel(excl).toLowerCase()}`);
      }
    }
    if (reasons.length === 0) {
      matched.push(option);
    } else {
      excluded.push({ option, reasons });
    }
  }

  matched.sort((a, b) => a.priceKc - b.priceKc);
  return { matched, excluded };
}

function buildSteps(constraints: GoalConstraints, matched: WorkflowOption[]): GoalPlanStep[] {
  return [
    {
      id: 'step-filter',
      kind: 'filter_options',
      label: `Filtrování podle zadání (${matched.length} vyhovujících variant)`,
      status: 'completed',
    },
    {
      id: 'step-compare',
      kind: 'compare_options',
      label: matched.length >= 2
        ? `Porovnání na stránce: ${matched.slice(0, 3).map((m) => m.label).join(' vs ')}`
        : matched.length === 1
          ? `Zvýraznění doporučené varianty: ${matched[0]!.label}`
          : 'Úprava parametrů zadání',
      status: matched.length > 0 ? 'ready' : 'skipped',
    },
    {
      id: 'step-prefill',
      kind: 'prefill_brief',
      label: 'Předvyplnění návrhu zadání do formuláře',
      status: constraints.wantsPrefill && matched.length > 0 ? 'ready' : 'skipped',
    },
    {
      id: 'step-confirm',
      kind: 'human_confirm',
      label: 'Ruční kontrola a potvrzení odeslání návštěvníkem',
      status: 'ready',
    },
  ];
}

function composeSummary(
  constraints: GoalConstraints,
  matched: WorkflowOption[],
  excluded: ExcludedOption[],
  delta?: { added: string[]; removed: string[] },
): string {
  const parts: string[] = [];
  if (matched.length > 0) {
    const list = matched.map((m) => `${m.label} (${formatKc(m.priceKc)})`).join(', ');
    parts.push(`Zadání vyhovují tyto varianty: ${list}.`);
  } else {
    parts.push('Zadaným podmínkám přesně neodpovídá žádná ze standardních variant.');
  }

  const relevantExcluded = excluded.filter((e) => !constraints.category || e.option.category === constraints.category);
  if (relevantExcluded.length > 0) {
    const exText = relevantExcluded
      .slice(0, 2)
      .map((e) => `${e.option.label} (${e.reasons[0]})`)
      .join('; ');
    parts.push(`Vyřazeno: ${exText}.`);
  }

  if (delta && (delta.added.length > 0 || delta.removed.length > 0)) {
    const changes: string[] = [];
    if (delta.added.length > 0) changes.push(`přibylo: ${delta.added.join(', ')}`);
    if (delta.removed.length > 0) changes.push(`vypadlo: ${delta.removed.join(', ')}`);
    parts.push(`Po úpravě parametrů ${changes.join('; ')}.`);
  }

  return parts.join(' ');
}

export class GoalWorkflowEngine {
  planGoal(query: string, catalog: WorkflowOption[]): GoalPlan {
    const constraints = extractGoalConstraints(query);
    const { matched, excluded } = evaluateOptions(constraints, catalog);
    const steps = buildSteps(constraints, matched);
    return {
      constraints,
      matched,
      excluded,
      steps,
      summaryText: composeSummary(constraints, matched, excluded),
    };
  }

  reviseConstraint(previousPlan: GoalPlan, revisionQuery: string, catalog: WorkflowOption[]): GoalPlan {
    const incoming = extractGoalConstraints(revisionQuery);
    const mergedRequired = new Set(previousPlan.constraints.requiredFeatures);
    const mergedExcluded = new Set(previousPlan.constraints.excludedFeatures);

    for (const f of incoming.requiredFeatures) {
      mergedRequired.add(f);
      mergedExcluded.delete(f);
    }
    for (const f of incoming.excludedFeatures) {
      mergedExcluded.add(f);
      mergedRequired.delete(f);
    }

    const merged: GoalConstraints = {
      ...(incoming.maxBudgetKc !== undefined
        ? { maxBudgetKc: incoming.maxBudgetKc }
        : previousPlan.constraints.maxBudgetKc !== undefined
          ? { maxBudgetKc: previousPlan.constraints.maxBudgetKc }
          : {}),
      ...(incoming.category !== undefined
        ? { category: incoming.category }
        : previousPlan.constraints.category !== undefined
          ? { category: previousPlan.constraints.category }
          : {}),
      requiredFeatures: [...mergedRequired],
      excludedFeatures: [...mergedExcluded],
      wantsPrefill: previousPlan.constraints.wantsPrefill || incoming.wantsPrefill,
    };

    const { matched, excluded } = evaluateOptions(merged, catalog);
    const prevIds = new Set(previousPlan.matched.map((m) => m.id));
    const nextIds = new Set(matched.map((m) => m.id));
    const delta = {
      added: matched.filter((m) => !prevIds.has(m.id)).map((m) => m.label),
      removed: previousPlan.matched.filter((m) => !nextIds.has(m.id)).map((m) => m.label),
    };

    return {
      constraints: merged,
      matched,
      excluded,
      steps: buildSteps(merged, matched),
      summaryText: composeSummary(merged, matched, excluded, delta),
      delta,
    };
  }

  /**
   * Builds a deterministic, zero-token Micro-UI card payload from a GoalPlan.
   */
  buildCardPayload(
    plan: GoalPlan,
    catalog: WorkflowOption[],
    options: GoalCardBuildOptions = {},
  ): GoalCardPayload {
    const locale = options.locale ?? 'cs';
    const relevantCatalog = plan.constraints.category
      ? catalog.filter((item) => item.category === plan.constraints.category)
      : catalog;
    const pool = relevantCatalog.length > 0 ? relevantCatalog : catalog;

    const availableFeatures = new Set<string>();
    for (const option of pool) {
      for (const f of option.features) availableFeatures.add(f);
    }

    const featureToggles: GoalCardFeatureToggle[] = [...availableFeatures].map((id) => ({
      id,
      label: featureLabel(id, locale),
      active: plan.constraints.requiredFeatures.includes(id),
      excluded: plan.constraints.excludedFeatures.includes(id),
    }));

    const presetAmounts = options.budgetPresetsKc?.length
      ? [...new Set(options.budgetPresetsKc)].sort((a, b) => a - b)
      : [6000, 10000, 20000];

    const budgetPresets: GoalCardBudgetPreset[] = [
      ...presetAmounts.map((amount) => ({
        label: locale === 'en' ? `Up to ${formatKc(amount)}` : `Do ${formatKc(amount)}`,
        maxBudgetKc: amount,
        active: plan.constraints.maxBudgetKc === amount,
      })),
      {
        label: locale === 'en' ? 'Any budget' : 'Bez limitu',
        maxBudgetKc: null,
        active: plan.constraints.maxBudgetKc === undefined,
      },
    ];

    const actions: GoalCardAction[] = [];
    const comparableSelectors = plan.matched
      .map((item) => item.selector)
      .filter((sel): sel is string => typeof sel === 'string' && sel.trim().length > 0);
    if (comparableSelectors.length >= 2) {
      actions.push({
        kind: 'compare',
        label: locale === 'en' ? 'Compare on page' : 'Porovnat na stránce',
        targets: comparableSelectors.slice(0, 4),
      });
    }
    if (plan.matched.length > 0) {
      const top = plan.matched[0]!;
      const featuresText = plan.constraints.requiredFeatures.length > 0
        ? ` (${plan.constraints.requiredFeatures.map((f) => featureLabel(f, locale).toLowerCase()).join(', ')})`
        : '';
      const budgetText = typeof plan.constraints.maxBudgetKc === 'number'
        ? (locale === 'en' ? `, budget up to ${formatKc(plan.constraints.maxBudgetKc)}` : `, rozpočet do ${formatKc(plan.constraints.maxBudgetKc)}`)
        : '';
      actions.push({
        kind: 'prefill',
        label: locale === 'en' ? 'Prepare inquiry draft' : 'Připravit poptávku',
        prefillNote: locale === 'en'
          ? `Interested in ${top.label} (${formatKc(top.priceKc)})${featuresText}${budgetText}.`
          : `Mám zájem o variantu ${top.label} (${formatKc(top.priceKc)})${featuresText}${budgetText}.`,
      });
    }

    return {
      kind: 'goal-planner',
      summaryText: plan.summaryText,
      matched: plan.matched,
      excluded: plan.excluded,
      constraints: plan.constraints,
      ...(plan.delta ? { delta: plan.delta } : {}),
      featureToggles,
      budgetPresets,
      actions,
      plan,
    };
  }

  /**
   * Recomputes a Micro-UI card after a 1-click toggle, budget preset click, or text revision.
   */
  reviseCard(
    previousCard: GoalCardPayload,
    patch: GoalCardRevisionPatch,
    catalog: WorkflowOption[],
    options: GoalCardBuildOptions = {},
  ): GoalCardPayload {
    if (patch.revisionQuery) {
      const nextPlan = this.reviseConstraint(previousCard.plan, patch.revisionQuery, catalog);
      return this.buildCardPayload(nextPlan, catalog, options);
    }

    const mergedRequired = new Set(previousCard.constraints.requiredFeatures);
    const mergedExcluded = new Set(previousCard.constraints.excludedFeatures);

    if (patch.toggleFeature) {
      const f = patch.toggleFeature;
      if (mergedRequired.has(f)) {
        mergedRequired.delete(f);
      } else {
        mergedRequired.add(f);
        mergedExcluded.delete(f);
      }
    }

    const nextBudget = patch.maxBudgetKc === null
      ? undefined
      : (patch.maxBudgetKc !== undefined ? patch.maxBudgetKc : previousCard.constraints.maxBudgetKc);

    const merged: GoalConstraints = {
      ...(nextBudget !== undefined ? { maxBudgetKc: nextBudget } : {}),
      ...(previousCard.constraints.category !== undefined ? { category: previousCard.constraints.category } : {}),
      requiredFeatures: [...mergedRequired],
      excludedFeatures: [...mergedExcluded],
      wantsPrefill: previousCard.constraints.wantsPrefill,
    };

    const { matched, excluded } = evaluateOptions(merged, catalog);
    const prevIds = new Set(previousCard.plan.matched.map((m) => m.id));
    const nextIds = new Set(matched.map((m) => m.id));
    const delta = {
      added: matched.filter((m) => !prevIds.has(m.id)).map((m) => m.label),
      removed: previousCard.plan.matched.filter((m) => !nextIds.has(m.id)).map((m) => m.label),
    };

    const nextPlan: GoalPlan = {
      constraints: merged,
      matched,
      excluded,
      steps: buildSteps(merged, matched),
      summaryText: composeSummary(merged, matched, excluded, delta),
      delta,
    };

    return this.buildCardPayload(nextPlan, catalog, options);
  }
}

export function buildGoalCardPayload(
  plan: GoalPlan,
  catalog: WorkflowOption[],
  options: GoalCardBuildOptions = {},
): GoalCardPayload {
  return new GoalWorkflowEngine().buildCardPayload(plan, catalog, options);
}
