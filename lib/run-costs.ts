// Single source of truth for production-run cost math. Pure, no network or database.
// Used by the run form preview, project cards, production history, the commercial sheet and exports,
// so one run always produces the same totals, completeness and profit everywhere in the app.
//
// Rules (unchanged from the original inline logic, now shared):
// - Never add or convert between currencies: totals are kept per currency.
// - Missing amount (null) ≠ explicit zero. Missing filament cost, missing operating snapshot, or a
//   missing electricity/machine/labor amount makes the run "incomplete" (shown as a subtotal).
// - Failure/waste cost is optional and defaults to zero.
// - Historical runs use their frozen snapshot amounts, never current roll prices or rates.

export type CostLine = { cost_amount: number | null; currency: string | null };
export type OperatingCostSnapshot = {
  currency: string;
  electricity_cost_amount: number | null;
  machine_cost_amount: number | null;
  labor_cost_amount: number | null;
  failure_cost_amount: number | null;
};

export type RunMissing = "filament" | "component" | "operating" | "electricity" | "machine" | "labor";

export type RunCostSummary = {
  /** Cost per currency. A currency appears only when it has at least one recorded line. */
  totals: Map<string, number>;
  /** True when any required amount is missing; totals are then a recorded subtotal. */
  incomplete: boolean;
  missing: RunMissing[];
  /** Same-currency breakdown, only for the operating snapshot currency. */
  breakdown: { filament: number; components: number; electricity: number; machine: number; labor: number; failure: number };
};

function add(totals: Map<string, number>, currency: string, value: number) {
  totals.set(currency, (totals.get(currency) ?? 0) + value);
}

/** Totals and completeness of one recorded run (frozen snapshot amounts). */
export function summarizeRunCosts(
  filaments: readonly CostLine[],
  components: readonly CostLine[],
  operating?: OperatingCostSnapshot | null
): RunCostSummary {
  const totals = new Map<string, number>();
  const missing = new Set<RunMissing>();
  const breakdown = { filament: 0, components: 0, electricity: 0, machine: 0, labor: 0, failure: 0 };
  for (const line of filaments) {
    if (line.currency && line.cost_amount != null) {
      add(totals, line.currency, Number(line.cost_amount));
      breakdown.filament += Number(line.cost_amount);
    } else missing.add("filament");
  }
  for (const line of components) {
    if (line.currency && line.cost_amount != null) {
      add(totals, line.currency, Number(line.cost_amount));
      breakdown.components += Number(line.cost_amount);
    } else missing.add("component");
  }
  if (!operating) missing.add("operating");
  else {
    const parts = [
      ["electricity", operating.electricity_cost_amount],
      ["machine", operating.machine_cost_amount],
      ["labor", operating.labor_cost_amount],
    ] as const;
    let sum = 0;
    for (const [key, value] of parts) {
      if (value == null) missing.add(key);
      else { sum += Number(value); breakdown[key] += Number(value); }
    }
    const failure = Number(operating.failure_cost_amount ?? 0);
    sum += failure;
    breakdown.failure += failure;
    if (sum > 0) add(totals, operating.currency, sum);
  }
  return { totals, incomplete: missing.size > 0, missing: [...missing], breakdown };
}

/**
 * Cost comparable with a price in `currency`: only when the run is complete and every recorded
 * line is in that same currency. Explicit zeros stay zero; anything else returns null.
 */
export function comparableCost(summary: RunCostSummary, currency: string | null | undefined): number | null {
  if (!currency || summary.incomplete) return null;
  for (const key of summary.totals.keys()) if (key !== currency) return null;
  return summary.totals.get(currency) ?? 0;
}

/** Profit of a run with a recorded sale amount; null when it cannot be compared honestly. */
export function runProfit(
  run: { sale_amount: number | null; sale_currency: string | null },
  summary: RunCostSummary
): number | null {
  if (run.sale_amount == null) return null;
  const cost = comparableCost(summary, run.sale_currency);
  return cost == null ? null : Number(run.sale_amount) - cost;
}

export type OperatingRates = {
  production_cost_currency: string;
  electricity_price_per_kwh: number | null;
  printer_average_power_w: number | null;
  machine_cost_per_hour: number | null;
  labor_cost_per_hour: number | null;
};
export type PrinterRates = {
  average_power_w: number | null;
  machine_cost_per_hour: number | null;
  machine_cost_currency: string | null;
} | null | undefined;

export type OperatingEstimate = {
  currency: string;
  electricity: number | null;
  machine: number | null;
  labor: number | null;
  /** The printer has its own machine rate in a currency different from the profile cost currency. */
  printerCurrencyMismatch: boolean;
};

/**
 * Operating cost estimate from hours and the profile/printer rates. A printer's own power and machine
 * rate override the profile; an empty printer field inherits. This is the same math the run form
 * freezes into the snapshot, and the commercial sheet uses for recipe estimates.
 */
export function estimateOperatingCosts(input: {
  printerHours: number | null;
  laborHours: number | null;
  profile: OperatingRates;
  printer?: PrinterRates;
}): OperatingEstimate {
  const { printerHours, laborHours, profile, printer } = input;
  const currency = profile.production_cost_currency;
  const power = printer?.average_power_w ?? profile.printer_average_power_w;
  const machineRate = printer?.machine_cost_per_hour ?? profile.machine_cost_per_hour;
  const printerCurrencyMismatch = printer?.machine_cost_per_hour != null && printer.machine_cost_currency !== currency;
  const electricity = printerHours == null || profile.electricity_price_per_kwh == null || power == null
    ? null
    : printerHours * (Number(power) / 1000) * Number(profile.electricity_price_per_kwh);
  const machine = printerHours == null || printerCurrencyMismatch || machineRate == null ? null : printerHours * Number(machineRate);
  const labor = laborHours == null || profile.labor_cost_per_hour == null ? null : laborHours * Number(profile.labor_cost_per_hour);
  return { currency, electricity, machine, labor, printerCurrencyMismatch };
}
