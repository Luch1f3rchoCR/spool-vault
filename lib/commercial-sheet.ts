// Ficha comercial por proyecto. Lógica pura (sin red ni base de datos).
// No tiene motor de costos propio: una corrida se resume con `summarizeRunCosts` y una receta usa
// `estimateOperatingCosts` (lib/run-costs.ts), los mismos que usan el formulario de corrida, las
// fichas de proyecto y el historial. Nunca suma monedas distintas ni convierte; los costos históricos
// se usan tal como quedaron congelados. Si falta un dato, se declara en `missing` en vez de inventarlo.
import { summarizeRunCosts, estimateOperatingCosts, comparableCost } from "./run-costs.ts";

export type SheetCurrency = "CRC" | "USD" | "EUR";

export type SheetRoll = { id: string; filament_cost_amount: number | null; initial_weight_g: number; currency: string };
export type SheetRequirement = { project_id: string; preferred_roll_id: string | null; planned_grams: number };
export type SheetComponent = { project_id: string; quantity: number; unit_cost: number; currency: string; supply_id?: string | null };
export type SheetSupply = { id: string; unit_cost: number; currency: string };
export type SheetRates = {
  production_cost_currency: string;
  labor_cost_per_hour: number;
  machine_cost_per_hour: number | null;
  electricity_price_per_kwh: number | null;
  printer_average_power_w: number | null;
};
export type SheetRun = { id: string; project_id: string | null; produced_at: string; quantity: number; status: string; actual_minutes: number | null; sale_amount?: number | null; sale_currency?: string | null };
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
  /** Sale amount recorded on the source run, per unit, when it is in the sheet currency. */
  recordedSalePerUnit: number | null;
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

/** Latest non-failed run with quantity > 0. With `isComplete`, prefers the latest run whose costs are complete. */
export function latestRun(runs: readonly SheetRun[], projectId: string, isComplete?: (run: SheetRun) => boolean): SheetRun | undefined {
  const usable = runs
    .filter((r) => r.project_id === projectId && r.quantity > 0 && r.status !== "failed")
    .sort((a, b) => (a.produced_at < b.produced_at ? 1 : a.produced_at > b.produced_at ? -1 : 0));
  return (isComplete && usable.find(isComplete)) || usable[0];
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
  /** Current supply stock costs, for recipe components linked to a supply. */
  supplies?: readonly SheetSupply[];
}): CommercialSheet {
  const { project, rates } = input;
  const missing: string[] = [];
  const b = zero();
  let currency = rates.production_cost_currency;
  let source: "run" | "recipe" = "recipe";
  let sourceRunId: string | null = null;
  let printerHoursPerUnit: number | null = null;
  const summaryOf = (r: SheetRun) => summarizeRunCosts(
    (input.runFilaments ?? []).filter((x) => x.run_id === r.id),
    (input.runComponents ?? []).filter((x) => x.run_id === r.id),
    (input.runCosts ?? []).find((c) => c.run_id === r.id)
  );
  const run = input.preferSource === "recipe" ? undefined : latestRun(input.runs ?? [], project.id, (r) => !summaryOf(r).incomplete);
  let complete = true;
  let recordedSalePerUnit: number | null = null;

  if (run) {
    source = "run";
    sourceRunId = run.id;
    const cost = (input.runCosts ?? []).find((c) => c.run_id === run.id);
    const summary = summaryOf(run);
    currency = cost?.currency ?? [...summary.totals.keys()][0] ?? currency;
    for (const m of summary.missing) missing.push(`run.${m === "operating" ? "operatingCosts" : m}`);
    for (const other of summary.totals.keys()) if (other !== currency) missing.push(`currency:run:${other}`);
    const runCost = comparableCost(summary, currency);
    complete = runCost != null;
    const q = run.quantity;
    for (const k of Object.keys(b) as (keyof Breakdown)[]) b[k] = summary.breakdown[k] / q;
    printerHoursPerUnit = run.actual_minutes != null ? run.actual_minutes / 60 / q : null;
    if (printerHoursPerUnit == null) missing.push("run.minutes");
    if (run.sale_amount != null && run.sale_currency === currency) recordedSalePerUnit = Number(run.sale_amount) / q;
  } else {
    const addLine = (key: keyof Breakdown, amount: number, lineCurrency: string, label: string) => {
      if (lineCurrency !== currency) { missing.push(`currency:${label}:${lineCurrency}`); complete = false; return; }
      b[key] += amount;
    };
    for (const r of input.requirements.filter((x) => x.project_id === project.id)) {
      const roll = input.rolls.find((x) => x.id === r.preferred_roll_id);
      if (!roll || roll.filament_cost_amount == null || !(roll.initial_weight_g > 0)) { missing.push("recipe.rollCost"); complete = false; continue; }
      addLine("filament", (roll.filament_cost_amount / roll.initial_weight_g) * r.planned_grams, roll.currency, "recipe.filament");
    }
    for (const c of input.components.filter((x) => x.project_id === project.id)) {
      // Same rule as the run form: a stock-linked supply uses its current average cost.
      const supply = c.supply_id ? (input.supplies ?? []).find((s) => s.id === c.supply_id) : undefined;
      addLine("components", c.quantity * Number(supply?.unit_cost ?? c.unit_cost), supply?.currency ?? c.currency, "recipe.component");
    }
    const minutes = project.estimated_minutes;
    if (minutes == null) missing.push("recipe.minutes");
    printerHoursPerUnit = minutes == null ? null : minutes / 60;
    const op = estimateOperatingCosts({
      printerHours: printerHoursPerUnit,
      laborHours: (input.recipeLaborMinutes ?? 0) / 60,
      profile: { ...rates, production_cost_currency: currency },
    });
    if (op.electricity == null) missing.push("rates.electricity"); else b.electricity += op.electricity;
    if (op.machine != null) b.machine += op.machine;
    if (op.labor != null) b.labor += op.labor;
  }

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
    recordedSalePerUnit,
    missing,
  };
}
