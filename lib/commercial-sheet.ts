// Ficha comercial por proyecto. Lógica pura (sin red ni base de datos).
// Reglas: nunca suma monedas distintas ni convierte; los costos históricos de una corrida se usan
// tal como quedaron congelados. Si falta un dato, el resultado lo declara en `missing` en vez de inventarlo.

export type SheetCurrency = "CRC" | "USD" | "EUR";

export type SheetRoll = { id: string; filament_cost_amount: number | null; initial_weight_g: number; currency: string };
export type SheetRequirement = { project_id: string; preferred_roll_id: string | null; planned_grams: number };
export type SheetComponent = { project_id: string; quantity: number; unit_cost: number; currency: string };
export type SheetRates = {
  production_cost_currency: string;
  labor_cost_per_hour: number;
  machine_cost_per_hour: number;
  electricity_price_per_kwh: number | null;
  printer_average_power_w: number | null;
};
export type SheetRun = { id: string; project_id: string | null; produced_at: string; quantity: number; status: string; actual_minutes: number | null };
export type SheetRunLine = { run_id: string; cost_amount: number | null; currency: string | null };
export type SheetRunCost = {
  run_id: string; currency: string;
  electricity_cost_amount: number | null; machine_cost_amount: number | null;
  labor_cost_amount: number | null; failure_cost_amount: number | null;
};
export type SheetProject = {
  id: string; estimated_minutes: number | null;
  commercial_price_amount?: number | null; commercial_price_currency?: string | null;
  commercial_target_margin_pct?: number | null;
};

export type Breakdown = { filament: number; components: number; electricity: number; machine: number; labor: number; failure: number };
export type CommercialSheet = {
  source: "run" | "recipe";
  sourceRunId: string | null;
  currency: string;
  cogsPerUnit: number | null;
  breakdown: Breakdown;
  printerHoursPerUnit: number | null;
  targetMarginPct: number;
  suggestedPrice: number | null;
  finalPrice: number | null;
  priceUsed: number | null;
  marginPct: number | null;
  contributionPerUnit: number | null;
  contributionPerPrinterHour: number | null;
  missing: string[];
};

export const DEFAULT_TARGET_MARGIN_PCT = 60;

/** Round up to a commercially sensible step: CRC 100, USD/EUR 0.5. */
export function roundPrice(value: number, currency: string): number {
  const step = currency === "CRC" ? 100 : 0.5;
  return Math.ceil(value / step - 1e-9) * step;
}

export function suggestedPrice(cogs: number, marginPct: number, currency: string): number {
  if (!(marginPct >= 0 && marginPct < 100)) throw new RangeError("margin must be in [0, 100)");
  return roundPrice(cogs / (1 - marginPct / 100), currency);
}

const zero = (): Breakdown => ({ filament: 0, components: 0, electricity: 0, machine: 0, labor: 0, failure: 0 });

/** Latest completed (or partial) run of the project with quantity > 0. */
export function latestRun(runs: readonly SheetRun[], projectId: string): SheetRun | undefined {
  return runs
    .filter((r) => r.project_id === projectId && r.quantity > 0 && r.status !== "failed")
    .sort((a, b) => (a.produced_at < b.produced_at ? 1 : a.produced_at > b.produced_at ? -1 : 0))[0];
}

export function buildCommercialSheet(input: {
  project: SheetProject;
  requirements: readonly SheetRequirement[];
  components: readonly SheetComponent[];
  rolls: readonly SheetRoll[];
  rates: SheetRates;
  runs?: readonly SheetRun[];
  runFilaments?: readonly SheetRunLine[];
  runComponents?: readonly SheetRunLine[];
  runCosts?: readonly SheetRunCost[];
  /** Labor minutes per unit for recipe estimates (assembly/QC/packing). */
  recipeLaborMinutes?: number;
  preferSource?: "run" | "recipe";
}): CommercialSheet {
  const { project, rates } = input;
  const missing: string[] = [];
  const b = zero();
  let currency = rates.production_cost_currency;
  let source: "run" | "recipe" = "recipe";
  let sourceRunId: string | null = null;
  let printerHoursPerUnit: number | null = null;
  const run = input.preferSource === "recipe" ? undefined : latestRun(input.runs ?? [], project.id);
  const add = (key: keyof Breakdown, amount: number | null | undefined, lineCurrency: string | null | undefined, label: string) => {
    if (amount == null || lineCurrency == null) { missing.push(label); return; }
    if (lineCurrency !== currency) { missing.push(`currency:${label}:${lineCurrency}`); return; }
    b[key] += Number(amount);
  };

  if (run) {
    source = "run";
    sourceRunId = run.id;
    const cost = (input.runCosts ?? []).find((c) => c.run_id === run.id);
    if (cost) currency = cost.currency;
    for (const f of (input.runFilaments ?? []).filter((x) => x.run_id === run.id)) add("filament", f.cost_amount, f.currency, "run.filament");
    for (const c of (input.runComponents ?? []).filter((x) => x.run_id === run.id)) add("components", c.cost_amount, c.currency, "run.component");
    if (cost) {
      add("electricity", cost.electricity_cost_amount, cost.currency, "run.electricity");
      add("machine", cost.machine_cost_amount, cost.currency, "run.machine");
      add("labor", cost.labor_cost_amount, cost.currency, "run.labor");
      b.failure += Number(cost.failure_cost_amount ?? 0);
    } else missing.push("run.operatingCosts");
    for (const k of Object.keys(b) as (keyof Breakdown)[]) b[k] /= run.quantity;
    printerHoursPerUnit = run.actual_minutes != null ? run.actual_minutes / 60 / run.quantity : null;
    if (printerHoursPerUnit == null) missing.push("run.minutes");
  } else {
    for (const r of input.requirements.filter((x) => x.project_id === project.id)) {
      const roll = input.rolls.find((x) => x.id === r.preferred_roll_id);
      if (!roll || roll.filament_cost_amount == null || !(roll.initial_weight_g > 0)) { missing.push("recipe.rollCost"); continue; }
      add("filament", (roll.filament_cost_amount / roll.initial_weight_g) * r.planned_grams, roll.currency, "recipe.filament");
    }
    for (const c of input.components.filter((x) => x.project_id === project.id)) add("components", c.quantity * c.unit_cost, c.currency, "recipe.component");
    const minutes = project.estimated_minutes;
    if (minutes == null) missing.push("recipe.minutes");
    else {
      const hours = minutes / 60;
      printerHoursPerUnit = hours;
      b.machine += hours * Number(rates.machine_cost_per_hour);
      if (rates.electricity_price_per_kwh != null && rates.printer_average_power_w != null) {
        b.electricity += hours * (rates.printer_average_power_w / 1000) * rates.electricity_price_per_kwh;
      } else missing.push("rates.electricity");
    }
    b.labor += ((input.recipeLaborMinutes ?? 0) / 60) * Number(rates.labor_cost_per_hour);
  }

  const complete = !missing.some((m) => m.startsWith("currency:") || m === "recipe.rollCost" || m === "run.filament" || m === "run.component" || m === "run.operatingCosts");
  const cogs = complete ? Object.values(b).reduce((s, x) => s + x, 0) : null;
  const targetMarginPct = project.commercial_target_margin_pct ?? DEFAULT_TARGET_MARGIN_PCT;
  const sp = cogs != null && cogs > 0 ? suggestedPrice(cogs, targetMarginPct, currency) : null;
  const finalPrice = project.commercial_price_amount != null && project.commercial_price_currency === currency ? Number(project.commercial_price_amount) : null;
  if (project.commercial_price_amount != null && project.commercial_price_currency !== currency) missing.push(`currency:commercialPrice:${project.commercial_price_currency}`);
  const priceUsed = finalPrice ?? sp;
  const contribution = priceUsed != null && cogs != null ? priceUsed - cogs : null;
  return {
    source, sourceRunId, currency,
    cogsPerUnit: cogs,
    breakdown: b,
    printerHoursPerUnit,
    targetMarginPct,
    suggestedPrice: sp,
    finalPrice,
    priceUsed,
    marginPct: contribution != null && priceUsed ? (contribution / priceUsed) * 100 : null,
    contributionPerUnit: contribution,
    contributionPerPrinterHour: contribution != null && printerHoursPerUnit ? contribution / printerHoursPerUnit : null,
    missing,
  };
}
