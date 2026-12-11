"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, Save } from "lucide-react";
import { buildCommercialSheet, DEFAULT_TARGET_MARGIN_PCT } from "@/lib/commercial-sheet";
import { projectProduction, scaleForecastValue, validForecastQuantity } from "@/lib/production-forecast";
import { defaultLanguage, formatMoney, formatNumber, translate, type AppLanguage, type MessageKey } from "@/lib/i18n";
import type {
  FilamentRoll, PrintProject, ProductionRun, ProductionRunComponent, ProductionRunCost, ProductionRunFilament,
  ProjectComponent, ProjectFilamentRequirement, UserProfile
} from "@/lib/types";
import type { Supply } from "@/lib/supplies";

export type CommercialTermsValues = { price: number | null; currency: "CRC" | "USD" | "EUR"; targetMarginPct: number };

type Props = {
  language?: AppLanguage;
  project: PrintProject;
  requirements: ProjectFilamentRequirement[];
  components: ProjectComponent[];
  rolls: FilamentRoll[];
  profile: UserProfile;
  runs: ProductionRun[];
  runFilaments: ProductionRunFilament[];
  runComponents: ProductionRunComponent[];
  runCosts: ProductionRunCost[];
  supplies?: Supply[];
  canSave: boolean;
  isSaving: boolean;
  onBack: () => void;
  onSave?: (projectId: string, values: CommercialTermsValues) => Promise<boolean>;
};

const sheetCurrencies = ["CRC", "USD", "EUR"] as const;

export function CommercialSheetPanel(props: Props) {
  const { language = defaultLanguage, project, profile } = props;
  const t = (key: MessageKey, values?: Readonly<Record<string, string | number>>) => translate(language, key, values);
  const [source, setSource] = useState<"run" | "recipe">("run");
  const [forecastQuantity, setForecastQuantity] = useState("5");
  const [laborMinutes, setLaborMinutes] = useState("");
  const [margin, setMargin] = useState(String(project.commercial_target_margin_pct ?? DEFAULT_TARGET_MARGIN_PCT));
  const [price, setPrice] = useState(project.commercial_price_amount != null ? String(project.commercial_price_amount) : "");
  const [saved, setSaved] = useState<"" | "ok" | "error">("");

  const marginValue = Number(margin);
  const marginValid = Number.isFinite(marginValue) && marginValue >= 0 && marginValue < 100;
  const sheet = useMemo(() => buildCommercialSheet({
    project: {
      ...project,
      commercial_target_margin_pct: marginValid ? marginValue : DEFAULT_TARGET_MARGIN_PCT,
      commercial_price_amount: price.trim() && Number(price) > 0 ? Number(price) : null,
      commercial_price_currency: price.trim() && Number(price) > 0 ? (project.commercial_price_currency ?? profile.production_cost_currency) : null,
    },
    requirements: props.requirements, components: props.components,
    rolls: props.rolls.map((r) => ({ id: r.id, filament_cost_amount: r.filament_cost_amount, initial_weight_g: Number(r.initial_weight_g), currency: r.currency })),
    rates: profile,
    runs: props.runs, runFilaments: props.runFilaments, runComponents: props.runComponents, runCosts: props.runCosts,
    recipeLaborMinutes: Number(laborMinutes) || 0,
    preferSource: source,
    supplies: props.supplies,
  }), [project, props.requirements, props.components, props.rolls, profile, props.runs, props.runFilaments, props.runComponents, props.runCosts, props.supplies, laborMinutes, source, margin, price, marginValid, marginValue]);

  const money = (value: number | null) => value == null ? "—" : formatMoney(value, sheet.currency, language);
  const pct = (value: number | null) => value == null ? "—" : `${value.toFixed(1)} %`;
  const run = sheet.sourceRunId ? props.runs.find((r) => r.id === sheet.sourceRunId) : undefined;
  const currency = (sheetCurrencies as readonly string[]).includes(sheet.currency) ? sheet.currency as CommercialTermsValues["currency"] : null;


  // Forecasts use the same source, unit results and currency as the commercial sheet.
  // Inventory is consulted for display only. A forecast never reserves or consumes it.
  const quantity = Number(forecastQuantity);
  const quantityValid = validForecastQuantity(quantity);
  const ownRequirements = props.requirements.filter((r) => r.project_id === project.id);
  const ownComponents = props.components.filter((c) => c.project_id === project.id);
  const historical = sheet.source === "run" && run != null;
  const divisor = historical ? run.quantity : 1;
  type ForecastLine = { key: string; name: string; unit: string; perUnit: number; stock: number | null };
  const materialLines = new Map<string, ForecastLine>();
  const addLine = (line: ForecastLine) => {
    const existing = materialLines.get(line.key);
    if (existing) existing.perUnit += line.perUnit;
    else materialLines.set(line.key, line);
  };
  const knownStock = (value: number | undefined | null) =>
    value != null && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  const filamentRows = historical
    ? props.runFilaments.filter((r) => r.run_id === run.id).map((r) => ({ id: r.id, rollId: r.roll_id, name: [r.material, r.color_name].filter(Boolean).join(" · "), grams: Number(r.grams_used) / divisor }))
    : ownRequirements.map((r) => ({ id: r.id, rollId: r.preferred_roll_id, name: [r.material, r.color_name].filter(Boolean).join(" · "), grams: Number(r.planned_grams) }));
  for (const r of filamentRows) {
    const roll = props.rolls.find((item) => item.id === r.rollId);
    addLine({ key: r.rollId ? `roll:${r.rollId}` : `filament:${r.id}`, name: r.name, unit: "g", perUnit: r.grams, stock: knownStock(roll?.available_weight_g) });
  }
  const componentRows = historical
    ? props.runComponents.filter((r) => r.run_id === run.id).map((r) => ({ ...r, perUnit: Number(r.quantity) / divisor }))
    : ownComponents.map((r) => ({ ...r, perUnit: Number(r.quantity) }));
  for (const r of componentRows) {
    const supply = props.supplies?.find((item) => item.id === r.supply_id);
    addLine({ key: r.supply_id ? `supply:${r.supply_id}:${r.unit}` : `component:${r.id}`, name: r.name, unit: r.unit, perUnit: r.perUnit, stock: supply?.unit === r.unit ? knownStock(supply.quantity) : null });
  }
  const filamentGrams = filamentRows.length ? filamentRows.reduce((total, r) => total + r.grams, 0) : null;
  const runCost = historical ? props.runCosts.find((r) => r.run_id === run.id) : undefined;
  const laborPerUnit = historical
    ? (runCost?.actual_labor_minutes == null ? null : Number(runCost.actual_labor_minutes) / divisor)
    : (laborMinutes.trim() !== "" && Number(laborMinutes) >= 0 && Number.isFinite(Number(laborMinutes)) ? Number(laborMinutes) : null);
  const incompleteForecast = sheet.missing.length > 0 || sheet.cogsPerUnit == null ||
    filamentGrams == null || !Number.isFinite(filamentGrams) || laborPerUnit == null ||
    (!historical && profile.machine_cost_per_hour == null);
  const forecast = projectProduction({
    ...sheet,
    cogsPerUnit: incompleteForecast ? null : sheet.cogsPerUnit,
    priceUsed: incompleteForecast ? sheet.finalPrice : sheet.priceUsed,
    contributionPerUnit: incompleteForecast ? null : sheet.contributionPerUnit,
    laborMinutesPerUnit: laborPerUnit,
    filamentGramsPerUnit: filamentGrams,
  }, quantity);
  const number = (value: number | null) => value == null || !Number.isFinite(value) ? "—" : formatNumber(value, language, { maximumFractionDigits: 2 });
  const rangeMax = quantityValid ? Math.max(25, Math.ceil(quantity / 25) * 25) : 25;

  async function save() {
    if (!props.onSave || !currency || !marginValid) return;
    const parsed = price.trim() ? Number(price) : null;
    if (parsed != null && !(parsed > 0)) return;
    setSaved("");
    const ok = await props.onSave(project.id, { price: parsed, currency, targetMarginPct: marginValue });
    setSaved(ok ? "ok" : "error");
  }

  const missingLabel = (code: string) => {
    if (code.startsWith("currency:")) return t("commercial.missing.currency", { currency: code.split(":").pop() ?? "" });
    const key = `commercial.missing.${code.split(".").pop()}` as MessageKey;
    return translate(language, key);
  };
  const rows: Array<[MessageKey, number, string?]> = [
    ["commercial.filament", sheet.breakdown.filament, "filament"], ["commercial.components", sheet.breakdown.components, "component"],
    ["production.costs.electricity", sheet.breakdown.electricity, "electricity"], ["production.costs.machine", sheet.breakdown.machine, "machine"],
    ["production.costs.labor", sheet.breakdown.labor, "labor"], ["commercial.failure", sheet.breakdown.failure],
  ];

  return <section className="commercial-sheet" aria-labelledby="commercial-sheet-title">
    <div className="project-form-head">
      <button type="button" onClick={props.onBack}><ChevronLeft size={17} />{t("commercial.back")}</button>
      <div><p className="eyebrow">{t("commercial.eyebrow")}</p><h3 id="commercial-sheet-title">{project.name}</h3></div>
    </div>

    <div className="commercial-source" role="group" aria-label={t("commercial.source")}>
      <button type="button" aria-pressed={source === "run"} onClick={() => setSource("run")}>{t("commercial.sourceRun")}</button>
      <button type="button" aria-pressed={source === "recipe"} onClick={() => setSource("recipe")}>{t("commercial.sourceRecipe")}</button>
    </div>
    <p className="commercial-source-note" role="status">
      {sheet.source === "run" && run
        ? t("commercial.verifiedFrom", { date: run.produced_at, quantity: run.quantity })
        : t("commercial.estimated")}
    </p>
    {sheet.source === "recipe" && <label>{t("commercial.laborMinutes")}<input type="number" min="0" step="1" value={laborMinutes} onChange={(e) => setLaborMinutes(e.target.value)} /></label>}

    <dl className="commercial-breakdown">
      {rows.map(([key, value, code]) => <div key={key}><dt>{t(key)}</dt><dd>{code && sheet.missing.some((m) => m.endsWith(`.${code}`)) ? t("production.costs.missing") : money(value)}</dd></div>)}
      <div className="commercial-total"><dt>{t("commercial.cogs")}</dt><dd>{money(sheet.cogsPerUnit)}</dd></div>
      <div><dt>{t("commercial.printerHours")}</dt><dd>{sheet.printerHoursPerUnit == null ? "—" : `${sheet.printerHoursPerUnit.toFixed(2)} h`}</dd></div>
    </dl>

    <div className="commercial-pricing">
      <label>{t("commercial.targetMargin")}<input type="number" min="0" max="99" step="1" value={margin} aria-invalid={!marginValid} onChange={(e) => setMargin(e.target.value)} /></label>
      <p><span>{t("commercial.suggested")}</span><strong>{money(sheet.suggestedPrice)}</strong></p>
      <label>{t("commercial.finalPrice", { currency: sheet.currency })}<input type="number" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={sheet.suggestedPrice != null ? String(sheet.suggestedPrice) : ""} /></label>
    </div>

    <dl className="commercial-results">
      <div><dt>{t("commercial.margin")}</dt><dd>{pct(sheet.marginPct)}</dd></div>
      <div><dt>{t("commercial.contribution")}</dt><dd>{money(sheet.contributionPerUnit)}</dd></div>
      <div><dt>{t("commercial.contributionPerHour")}</dt><dd>{money(sheet.contributionPerPrinterHour)}</dd></div>
    </dl>
    {sheet.finalPrice == null && sheet.priceUsed != null && <p className="commercial-hint">{t("commercial.usingSuggested")}</p>}
    {sheet.recordedSalePerUnit != null && <p className="commercial-hint"><span>{t("commercial.recordedSale")}: </span><strong>{money(sheet.recordedSalePerUnit)}</strong></p>}
    {sheet.missing.length > 0 && <p className="commercial-missing" role="note">{t("commercial.missing", { items: [...new Set(sheet.missing.map(missingLabel))].join(", ") })}</p>}
    <p className="commercial-hint">{t("commercial.packagingHint")}</p>


    <section className="production-forecast" aria-labelledby="production-forecast-title">
      <h4 id="production-forecast-title">{t("forecast.title")}</h4>
      <p className="commercial-hint">{t("forecast.description")}</p>
      <div className="forecast-controls">
        <label>{t("forecast.quantity")}<input type="number" min="1" max="1000" step="1" value={forecastQuantity} aria-invalid={!quantityValid} onChange={(e) => setForecastQuantity(e.target.value)} /></label>
        <label>{t("forecast.adjustQuantity")}<input type="range" min="1" max={rangeMax} step="1" value={quantityValid ? quantity : 1} onChange={(e) => setForecastQuantity(e.target.value)} /></label>
      </div>
      {!quantityValid && <p className="commercial-missing" role="alert">{t("forecast.invalidQuantity")}</p>}
      <dl className="commercial-results" aria-live="polite">
        <div><dt>{t("forecast.revenue")}</dt><dd>{money(forecast.revenue)}</dd></div>
        <div><dt>{t("forecast.cogs")}</dt><dd>{money(forecast.cogs)}</dd></div>
        <div><dt>{t("forecast.contribution")}</dt><dd>{money(forecast.contribution)}</dd></div>
        <div><dt>{t("forecast.printerHours")}</dt><dd>{forecast.printerHours == null ? "—" : number(forecast.printerHours) + " h"}</dd></div>
        <div><dt>{t("forecast.filament")}</dt><dd>{forecast.filamentGrams == null ? "—" : number(forecast.filamentGrams) + " g"}</dd></div>
        <div><dt>{t("forecast.labor")}</dt><dd>{forecast.laborMinutes == null ? "—" : number(forecast.laborMinutes) + " min"}</dd></div>
      </dl>
      {incompleteForecast && <p className="commercial-missing" role="note">{t("forecast.incomplete")}</p>}
      {materialLines.size > 0 && <div className="forecast-materials">
        <h5>{t("forecast.materials")}</h5>
        {[...materialLines.values()].map((line) => {
          const needed = scaleForecastValue(line.perUnit, quantity);
          const shortage = needed != null && line.stock != null && needed > line.stock + 1e-7;
          return <div className="forecast-material" key={line.key}>
            <span>{line.name}</span><strong>{number(needed)} {line.unit}</strong>
            <small>{line.stock == null ? t("forecast.stockUnknown") : t("forecast.stock", { amount: number(line.stock), unit: line.unit })}{shortage ? " · " + t("forecast.shortage", { amount: number(needed - line.stock!), unit: line.unit }) : ""}</small>
          </div>;
        })}
      </div>}
      <p className="commercial-hint">{t("forecast.disclaimer")}</p>
    </section>

    {props.onSave && <div className="commercial-actions">
      <button className="primary-action" type="button" disabled={!props.canSave || props.isSaving || !currency || !marginValid} aria-busy={props.isSaving} onClick={() => void save()}>
        <Save size={16} />{props.isSaving ? t("commercial.saving") : t("commercial.save")}
      </button>
      {!props.canSave && <small>{t("commercial.signInToSave")}</small>}
      {saved === "ok" && <small role="status">{t("commercial.saved")}</small>}
      {saved === "error" && <small role="alert">{t("commercial.saveError")}</small>}
    </div>}
  </section>;
}
