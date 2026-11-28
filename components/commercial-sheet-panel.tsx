"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, Save } from "lucide-react";
import { buildCommercialSheet, DEFAULT_TARGET_MARGIN_PCT } from "@/lib/commercial-sheet";
import { defaultLanguage, formatMoney, translate, type AppLanguage, type MessageKey } from "@/lib/i18n";
import type {
  FilamentRoll, PrintProject, ProductionRun, ProductionRunComponent, ProductionRunCost, ProductionRunFilament,
  ProjectComponent, ProjectFilamentRequirement, UserProfile
} from "@/lib/types";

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
  const [laborMinutes, setLaborMinutes] = useState("0");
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
  }), [project, props.requirements, props.components, props.rolls, profile, props.runs, props.runFilaments, props.runComponents, props.runCosts, laborMinutes, source, margin, price, marginValid, marginValue]);

  const money = (value: number | null) => value == null ? "—" : formatMoney(value, sheet.currency, language);
  const pct = (value: number | null) => value == null ? "—" : `${value.toFixed(1)} %`;
  const run = sheet.sourceRunId ? props.runs.find((r) => r.id === sheet.sourceRunId) : undefined;
  const currency = (sheetCurrencies as readonly string[]).includes(sheet.currency) ? sheet.currency as CommercialTermsValues["currency"] : null;

  async function save() {
    if (!props.onSave || !currency || !marginValid) return;
    const parsed = price.trim() ? Number(price) : null;
    if (parsed != null && !(parsed > 0)) return;
    setSaved("");
    const ok = await props.onSave(project.id, { price: parsed, currency, targetMarginPct: marginValue });
    setSaved(ok ? "ok" : "error");
  }

  const rows: Array<[MessageKey, number]> = [
    ["commercial.filament", sheet.breakdown.filament], ["commercial.components", sheet.breakdown.components],
    ["production.costs.electricity", sheet.breakdown.electricity], ["production.costs.machine", sheet.breakdown.machine],
    ["production.costs.labor", sheet.breakdown.labor], ["commercial.failure", sheet.breakdown.failure],
  ];

  return <section className="commercial-sheet" aria-labelledby="commercial-sheet-title">
    <button type="button" className="text-button" onClick={props.onBack}><ArrowLeft size={16} />{t("commercial.back")}</button>
    <p className="eyebrow">{t("commercial.eyebrow")}</p>
    <h3 id="commercial-sheet-title">{project.name}</h3>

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
      {rows.map(([key, value]) => <div key={key}><dt>{t(key)}</dt><dd>{money(value)}</dd></div>)}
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
    {sheet.missing.length > 0 && <p className="commercial-missing" role="note">{t("commercial.missing", { items: sheet.missing.join(", ") })}</p>}

    {props.onSave && <div className="commercial-actions">
      <button className="primary" type="button" disabled={!props.canSave || props.isSaving || !currency || !marginValid} aria-busy={props.isSaving} onClick={() => void save()}>
        <Save size={16} />{props.isSaving ? t("commercial.saving") : t("commercial.save")}
      </button>
      {!props.canSave && <small>{t("commercial.signInToSave")}</small>}
      {saved === "ok" && <small role="status">{t("commercial.saved")}</small>}
      {saved === "error" && <small role="alert">{t("commercial.saveError")}</small>}
    </div>}
  </section>;
}
