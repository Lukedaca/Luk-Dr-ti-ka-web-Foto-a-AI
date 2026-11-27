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

const FEATURE_PATTERNS: ReadonlyArray<{ feature: string; labelCs: string; pattern: RegExp }> = [
  { feature: 'voice', labelCs: 'hlasový výstup', pattern: /\b(?:hlas\w*|voice|mluv\w*|audio)\b/ },
  { feature: 'calendar', labelCs: 'kalendář / rezervace', pattern: /\b(?:kalendar\w*|rezervac\w*|schuzk\w*|booking)\b/ },
  { feature: 'crm', labelCs: 'CRM / automatizace', pattern: /\b(?:crm|automatiz\w*|integrac\w*|webhook\w*)\b/ },
  { feature: 'actions', labelCs: 'ovládání stránky', pattern: /\b(?:akc\w*|ovlad\w*|actions|navigac\w*)\b/ },
  { feature: 'live_data', labelCs: 'živá data', pattern: /\b(?:ziv\w*\s+dat\w*|scrape|rozpis\w*|tabulk\w*)\b/ },
];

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

function featureLabel(feature: string): string {
  return FEATURE_PATTERNS.find((f) => f.feature === feature)?.labelCs ?? feature;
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
        reasons.push(`Neobsahuje požadovanou funkci: ${featureLabel(req)}`);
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
}
