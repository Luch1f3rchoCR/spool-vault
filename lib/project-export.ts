// Exportación de proyectos y producción del usuario autenticado (JSON completo + CSV).
// Usa solo los datos ya cargados en el cliente con la sesión del usuario (RLS), sin consultas nuevas
// ni accesos administrativos. Excluye identificadores de usuario, rutas privadas de archivos y datos de facturación.
import { runProfit, summarizeRunCosts } from "./run-costs.ts";

export const EXPORT_SCHEMA = "proper.projects-export/v1";

type Row = Record<string, unknown>;
export type ExportInput = {
  exportedAt: string;
  projects: readonly Row[];
  requirements: readonly Row[];
  components: readonly Row[];
  runs: readonly Row[];
  runFilaments: readonly Row[];
  runComponents: readonly Row[];
  runCosts: readonly Row[];
  printers: readonly Row[];
  rates: Row;
};

const PRIVATE_KEYS = new Set(["user_id", "file_path", "creation_request_id", "last_update_request_id", "request_id"]);
const RATE_KEYS = ["base_currency", "production_cost_currency", "electricity_price_per_kwh", "printer_average_power_w", "machine_cost_per_hour", "labor_cost_per_hour"];

export type ExportRun = Row & { filaments: Row[]; components: Row[]; operating_costs: Row | null };
export type ExportProject = Row & { requirements: Row[]; components: Row[]; production_runs: ExportRun[] };

const clean = (row: Row): Row => Object.fromEntries(Object.entries(row).filter(([k]) => !PRIVATE_KEYS.has(k)));

export function buildProjectExport(input: ExportInput) {
  const byProject = <T extends Row>(rows: readonly T[], id: unknown) => rows.filter((r) => r.project_id === id).map(clean);
  const runIds = (pid: unknown) => input.runs.filter((r) => r.project_id === pid).map((r) => r.id);
  const projects: ExportProject[] = input.projects.map((p) => ({
    ...clean(p),
    requirements: byProject(input.requirements, p.id),
    components: byProject(input.components, p.id),
    production_runs: input.runs.filter((r) => r.project_id === p.id).map((r) => ({
      ...clean(r),
      filaments: input.runFilaments.filter((f) => f.run_id === r.id).map(clean),
      components: input.runComponents.filter((c) => c.run_id === r.id).map(clean),
      operating_costs: input.runCosts.filter((c) => c.run_id === r.id).map(clean)[0] ?? null,
    })),
  }));
  const linked = new Set(input.projects.flatMap((p) => runIds(p.id)));
  return {
    schema: EXPORT_SCHEMA,
    exported_at: input.exportedAt,
    rates: Object.fromEntries(RATE_KEYS.filter((k) => k in input.rates).map((k) => [k, input.rates[k]])),
    printers: input.printers.map(clean),
    projects,
    /** Runs whose project was deleted (project_id null or unknown) keep their frozen history. */
    orphan_runs: input.runs.filter((r) => !linked.has(r.id)).map(clean),
  };
}

/** RFC 4180 cell; neutralises spreadsheet formula injection (=, +, -, @, tab, CR). */
export function csvCell(value: unknown): string {
  if (value == null) return "";
  let s = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: readonly Row[], columns?: readonly string[]): string {
  const cols = columns ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return [cols.map(csvCell).join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\r\n") + "\r\n";
}

// Same engine as the app screens, so the CSV never disagrees with the project card.
function runTotals(r: ExportRun) {
  const line = (l: Row) => ({ cost_amount: l.cost_amount == null ? null : Number(l.cost_amount), currency: l.currency == null ? null : String(l.currency) });
  const op = r.operating_costs;
  const num = (v: unknown) => (v == null ? null : Number(v));
  const summary = summarizeRunCosts(r.filaments.map(line), r.components.map(line), op ? {
    currency: String(op.currency), electricity_cost_amount: num(op.electricity_cost_amount), machine_cost_amount: num(op.machine_cost_amount),
    labor_cost_amount: num(op.labor_cost_amount), failure_cost_amount: num(op.failure_cost_amount),
  } : null);
  const profit = runProfit({ sale_amount: num(r.sale_amount), sale_currency: r.sale_currency == null ? null : String(r.sale_currency) }, summary);
  return { total_cost: JSON.stringify(Object.fromEntries(summary.totals)), cost_complete: !summary.incomplete, missing: summary.missing.join(" "), profit };
}

/** One row per production run with its project and per-unit context. */
export function productionCsv(exp: ReturnType<typeof buildProjectExport>): string {
  const rows = exp.projects.flatMap((p) => p.production_runs.map((r) => {
    const costs = r.operating_costs ?? {};
    const sum = (lines: Row[]) => lines.reduce<Record<string, number>>((acc, l) => {
      if (l.currency != null && l.cost_amount != null) acc[String(l.currency)] = (acc[String(l.currency)] ?? 0) + Number(l.cost_amount);
      return acc;
    }, {});
    return {
      project: p.name, project_version: p.version, run_id: r.id, produced_at: r.produced_at, status: r.status,
      quantity: r.quantity, actual_minutes: r.actual_minutes, actual_labor_minutes: costs.actual_labor_minutes,
      filament_cost: JSON.stringify(sum(r.filaments)), components_cost: JSON.stringify(sum(r.components)),
      operating_currency: costs.currency, electricity: costs.electricity_cost_amount, machine: costs.machine_cost_amount,
      labor: costs.labor_cost_amount, failure: costs.failure_cost_amount,
      sale_amount: r.sale_amount, sale_currency: r.sale_currency,
      ...runTotals(r),
    };
  }));
  return toCsv(rows);
}

/** One row per recipe line (filament requirement or component) so recipes can be rebuilt. */
export function recipesCsv(exp: ReturnType<typeof buildProjectExport>): string {
  const rows = exp.projects.flatMap((p) => [
    ...p.requirements.map((r) => ({ project: p.name, version: p.version, estimated_minutes: p.estimated_minutes, line_type: "filament", position: r.position, label: r.label, material: r.material, brand: r.brand, color: r.color_name, color_hex: r.color_hex, grams: r.planned_grams, quantity: "", unit: "g", unit_cost: "", currency: "", commercial_price: p.commercial_price_amount, commercial_currency: p.commercial_price_currency })),
    ...p.components.map((c) => ({ project: p.name, version: p.version, estimated_minutes: p.estimated_minutes, line_type: "component", position: c.position, label: c.name, material: "", brand: "", color: "", color_hex: "", grams: "", quantity: c.quantity, unit: c.unit, unit_cost: c.unit_cost, currency: c.currency, commercial_price: p.commercial_price_amount, commercial_currency: p.commercial_price_currency })),
  ]);
  return toCsv(rows, ["project", "version", "estimated_minutes", "line_type", "position", "label", "material", "brand", "color", "color_hex", "grams", "quantity", "unit", "unit_cost", "currency", "commercial_price", "commercial_currency"]);
}
