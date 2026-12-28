"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { currencyLabel, defaultLanguage, formatDate, languageLocale, translate, type AppLanguage, type MessageKey } from "@/lib/i18n";
import { createVariantDraft, type ProjectCreateValues } from "@/lib/project-variant";
export type { ProjectCreateValues } from "@/lib/project-variant";
import { supplyShortages, type Supply } from "@/lib/supplies";
import { ModalFrame } from "@/components/modal-frame";
import { withRollHint } from "@/lib/consumption";
import { ProductionCostBreakdown } from "@/components/production-cost-breakdown";
import { ProductionHistory } from "@/components/production-history";
import { MaterialRequirement, materialOverall, rowsTotal, type AllocationRow } from "@/components/material-check";
import { MAX_RUN_FILAMENT_ENTRIES, checkRoll, gramsByRoll, sameFilament, type RollCheck } from "@/lib/production-plan";
import { PrinterManager, type PrinterValues } from "@/components/printer-manager";
import {
  AlertTriangle,
  CheckCircle2,
  Boxes,
  ChevronLeft,
  ClipboardCheck,
  Clock3,
  FileBox,
  FolderKanban,
  PackageCheck,
  ReceiptText,
  Plus,
  Printer,
  Save,
  Trash2,
  TrendingUp,
  X
} from "lucide-react";
import type {
  FilamentRoll,
  PrintProject,
  PrinterProfile,
  ProductionRun,
  ProductionRunComponent,
  ProductionRunCost,
  ProductionRunFilament,
  ProductionRunStatus,
  ProjectComponent,
  ProjectFilamentRequirement,
  UserProfile
} from "@/lib/types";

export type ProductionRunValues = {
  project_id: string;
  produced_at: string;
  quantity: number;
  status: ProductionRunStatus;
  actual_minutes: number | null;
  actual_labor_minutes: number | null;
  failure_cost_amount: number;
  printer_id: string | null;
  sale_amount: number | null;
  sale_currency: string | null;
  notes: string;
  filaments: Array<{ requirement_id: string; roll_id: string; grams_used: number }>;
  components: Array<{ component_id: string; quantity: number }>;
};

type Props = {
  /**
   * CONS-CTX-01 (#103): open the production form of this project directly,
   * with the roll the user came from preferred on its matching recipe line.
   * The stored recipe is not changed.
   */
  initialRun?: { projectId: string; rollId: string; requirementId: string };
  language?: AppLanguage;
  /** INV-REPL-01 (#102): scroll to and focus this project when the modal opens. */
  focusProjectId?: string;
  supplies: Supply[];
  projects: PrintProject[];
  requirements: ProjectFilamentRequirement[];
  components: ProjectComponent[];
  runs: ProductionRun[];
  runFilaments: ProductionRunFilament[];
  runComponents: ProductionRunComponent[];
  runCosts: ProductionRunCost[];
  printers: PrinterProfile[];
  rolls: FilamentRoll[];
  baseCurrency: string;
  profile: UserProfile;
  mode: "authenticated" | "demo" | "local" | "error";
  isSavingProject: boolean;
  isSavingRun: boolean;
  isSavingPrinter: boolean;
  statusMessage: string;
  renderQuotation?: (projectId: string | undefined, onBack: () => void) => ReactNode;
  onClose: () => void;
  onCreateProject: (values: ProjectCreateValues, file: File | null) => Promise<boolean>;
  onCompleteRun: (values: ProductionRunValues) => Promise<boolean>;
  onSavePrinter: (values: PrinterValues) => Promise<boolean>;
  onOpenFile: (project: PrintProject) => Promise<void>;
};

type RequirementDraft = { key: string; roll_id: string; planned_grams: string; label: string };
type ComponentDraft = {
  supply_id?: string | null;
  key: string;
  name: string;
  unit: string;
  quantity: string;
  unit_cost: string;
  currency: string;
  supplier_name: string;
  notes: string;
};

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function money(currency: string, value: number, language = defaultLanguage) {
  return new Intl.NumberFormat(languageLocale(language), {
    style: "currency",
    currency,
    currencyDisplay: language === "en" ? "code" : "symbol",
    maximumFractionDigits: currency === "CRC" ? 0 : 2
  }).format(Number(value));
}

function duration(minutes: number | null, language = defaultLanguage) {
  if (minutes == null) return translate(language, "projects.noDuration");
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  if (!hours) return `${remaining} min`;
  return `${hours} h${remaining ? ` ${remaining} min` : ""}`;
}

function totalsByCurrency(
  filaments: ProductionRunFilament[],
  components: ProductionRunComponent[],
  operatingCosts?: ProductionRunCost
) {
  const totals = new Map<string, number>();
  filaments.forEach((line) => {
    if (line.currency && line.cost_amount != null) {
      totals.set(line.currency, (totals.get(line.currency) ?? 0) + Number(line.cost_amount));
    }
  });
  components.forEach((line) => {
    totals.set(line.currency, (totals.get(line.currency) ?? 0) + Number(line.cost_amount));
  });
  if (operatingCosts) {
    const total = [
      operatingCosts.electricity_cost_amount,
      operatingCosts.machine_cost_amount,
      operatingCosts.labor_cost_amount,
      operatingCosts.failure_cost_amount
    ].reduce<number>((sum, value) => sum + (value == null ? 0 : Number(value)), 0);
    if (total > 0) totals.set(operatingCosts.currency, (totals.get(operatingCosts.currency) ?? 0) + total);
  }
  return totals;
}

function ProjectForm({
  supplies,
  initialValues,
  sourceName,
  rolls,
  baseCurrency,
  isSaving,
  onCancel,
  onCreate,
  language
}: {
  language: AppLanguage;
  supplies: Supply[];
  initialValues?: ProjectCreateValues;
  sourceName?: string;
  rolls: FilamentRoll[];
  baseCurrency: string;
  isSaving: boolean;
  onCancel: () => void;
  onCreate: Props["onCreateProject"];
}) {
  const t = (key: MessageKey, values?: Readonly<Record<string, string | number>>) => translate(language, key, values);
  const locale = languageLocale(language);
  const availableRolls = rolls.filter((roll) => roll.status !== "archived");
  const [name, setName] = useState(initialValues?.name ?? "");
  const [description, setDescription] = useState(initialValues?.description ?? "");
  const [version, setVersion] = useState(initialValues?.version ?? "1.0");
  const [licenseName, setLicenseName] = useState(initialValues?.license_name ?? "");
  const [commercialUse, setCommercialUse] = useState(initialValues?.commercial_use_allowed ?? false);
  const [estimatedHours, setEstimatedHours] = useState(initialValues?.estimated_minutes == null ? "" : String(Math.floor(initialValues.estimated_minutes / 60)));
  const [estimatedMinutes, setEstimatedMinutes] = useState(initialValues?.estimated_minutes == null ? "" : String(initialValues.estimated_minutes % 60));
  const [file, setFile] = useState<File | null>(null);
  const submitting = useRef(false);
  const [requirements, setRequirements] = useState<RequirementDraft[]>(() => initialValues ? initialValues.requirements.map((item, index) => ({ ...item, key: `requirement-${index}`, planned_grams: String(item.planned_grams) })) : [
    { key: "requirement-1", roll_id: availableRolls[0]?.id ?? "", planned_grams: "", label: "" }
  ]);
  const [components, setComponents] = useState<ComponentDraft[]>(() => initialValues?.components.map((item, index) => ({ ...item, key: `component-${index}`, quantity: String(item.quantity), unit_cost: String(item.unit_cost) })) ?? []);

  const parsedDuration = Number(estimatedHours || 0) * 60 + Number(estimatedMinutes || 0);
  const validRequirements = requirements.length > 0 && requirements.every((item) => availableRolls.some((roll) => roll.id === item.roll_id) && Number(item.planned_grams) > 0);
  const validComponents = components.every((item) => item.name.trim() && Number(item.quantity) > 0 && Number(item.unit_cost || 0) >= 0);
  const validFile = !file || ["stl", "3mf"].includes(file.name.split(".").pop()?.toLowerCase() ?? "");

  function addRequirement() {
    setRequirements((current) => [
      ...current,
      { key: crypto.randomUUID(), roll_id: availableRolls[0]?.id ?? "", planned_grams: "", label: "" }
    ]);
  }

  function addComponent() {
    setComponents((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        name: "",
        unit: "unidad",
        quantity: "1",
        unit_cost: "0",
        currency: baseCurrency,
        supplier_name: "",
        notes: ""
      }
    ]);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || submitting.current || !name.trim() || !validRequirements || !validComponents || !validFile) return;
    submitting.current = true;
    try {
      const saved = await onCreate({
        name: name.trim(),
        description: description.trim(),
        version: version.trim(),
        license_name: licenseName.trim(),
        commercial_use_allowed: commercialUse,
        estimated_minutes: parsedDuration > 0 ? parsedDuration : null,
        requirements: requirements.map((item) => ({
          roll_id: item.roll_id,
          planned_grams: Number(item.planned_grams),
          label: item.label.trim()
        })),
        components: components.map((item) => ({
          supply_id: item.supply_id || null,
          name: item.name.trim(),
          unit: item.unit.trim() || "unidad",
          quantity: Number(item.quantity),
          unit_cost: Number(item.unit_cost || 0),
          currency: item.currency,
          supplier_name: item.supplier_name.trim(),
          notes: item.notes.trim()
        }))
      }, file);
      if (saved) onCancel();
    } finally {
      submitting.current = false;
    }
  }

  return (
    <form lang={language} className="project-form" onSubmit={submit} aria-busy={isSaving}>
      <div className="project-form-head">
        <button type="button" onClick={onCancel} disabled={isSaving}><ChevronLeft size={17} />{t("back")}</button>
        <div><p className="eyebrow">{sourceName ? t("recipeForm.variant") : t("recipeForm.recipe")}</p><h3>{sourceName ? t("projects.variant") : t("recipeForm.create")}</h3></div>
      </div>
      {sourceName && <p className="project-mode-note">{t("recipeForm.variantHelp", { name: sourceName })}</p>}

      <div className="form-grid project-main-fields">
        <label className="wide">{t("recipeForm.name")}<input required maxLength={120} value={name} disabled={isSaving} placeholder={t("recipeForm.nameExample")} onChange={(event) => setName(event.target.value)} /></label>
        <label>{t("recipeForm.version")}<input maxLength={40} value={version} disabled={isSaving} placeholder="1.0" onChange={(event) => setVersion(event.target.value)} /></label>
        <label>{t("recipeForm.license")}<input maxLength={120} value={licenseName} disabled={isSaving} placeholder={t("recipeForm.licenseExample")} onChange={(event) => setLicenseName(event.target.value)} /></label>
        <label>{t("recipeForm.hours")}<input type="number" min="0" max="1666" value={estimatedHours} disabled={isSaving} placeholder="5" onChange={(event) => setEstimatedHours(event.target.value)} /></label>
        <label>{t("recipeForm.minutes")}<input type="number" min="0" max="59" value={estimatedMinutes} disabled={isSaving} placeholder="30" onChange={(event) => setEstimatedMinutes(event.target.value)} /></label>
        <label className="wide">{t("supplies.descriptionTitle")}<textarea maxLength={1000} value={description} disabled={isSaving} placeholder={t("recipeForm.descriptionExample")} onChange={(event) => setDescription(event.target.value)} /></label>
        <label className="wide project-file-field">{t("recipeForm.file")}<input type="file" accept=".stl,.3mf" disabled={isSaving} onChange={(event) => setFile(event.target.files?.[0] ?? null)} /><small>{t("recipeForm.fileHelp")}</small>{!validFile && <span>{t("recipeForm.fileError")}</span>}</label>
        <label className="wide checkbox-field"><input type="checkbox" checked={commercialUse} disabled={isSaving} onChange={(event) => setCommercialUse(event.target.checked)} /><span>{t("recipeForm.commercial")}</span></label>
      </div>

      <section className="project-recipe-section">
        <div className="section-head"><div><p className="eyebrow">{t("recipeForm.materials")}</p><h3>{t("recipeForm.filaments")}</h3></div><button type="button" onClick={addRequirement} disabled={isSaving || requirements.length >= 32}><Plus size={16} />{t("filamentReport.filament")}</button></div>
        {requirements.map((item, index) => {
          const selected = rolls.find((roll) => roll.id === item.roll_id);
          return (
            <div className="recipe-row filament-recipe-row" key={item.key}>
              <span className="recipe-position">{index + 1}</span>
              <label>{t("recipeForm.preferred")}<select required value={item.roll_id} disabled={isSaving} onChange={(event) => setRequirements((current) => current.map((entry) => entry.key === item.key ? { ...entry, roll_id: event.target.value } : entry))}><option value="">{t("recipeForm.choose")}</option>{availableRolls.map((roll) => <option key={roll.id} value={roll.id}>{roll.color_name} · {roll.material} · {Math.round(Number(roll.available_weight_g)).toLocaleString(locale)} g</option>)}</select></label>
              <label>{t("recipeForm.grams")}<input required type="number" min="0.01" step="0.01" value={item.planned_grams} disabled={isSaving} placeholder="500" onChange={(event) => setRequirements((current) => current.map((entry) => entry.key === item.key ? { ...entry, planned_grams: event.target.value } : entry))} /></label>
              <label>{t("recipeForm.usage")}<input value={item.label} disabled={isSaving} placeholder={t("recipeForm.usageExample")} onChange={(event) => setRequirements((current) => current.map((entry) => entry.key === item.key ? { ...entry, label: event.target.value } : entry))} /></label>
              <button className="remove-recipe" type="button" aria-label={t("recipeForm.removeFilament")} disabled={isSaving || requirements.length === 1} onClick={() => setRequirements((current) => current.filter((entry) => entry.key !== item.key))}><Trash2 size={16} /></button>
              {!item.roll_id && sourceName && <small className="recipe-warning">{t("recipeForm.missingRoll")}</small>}
              {selected && Number(item.planned_grams || 0) > Number(selected.available_weight_g) && <small className="recipe-warning">{t("recipeForm.overStock")}</small>}
            </div>
          );
        })}
      </section>

      <section className="project-recipe-section">
        <div className="section-head"><div><p className="eyebrow">{t("recipeForm.extras")}</p><h3>{t("recipeForm.supplies")}</h3></div><button type="button" onClick={addComponent} disabled={isSaving || components.length >= 64}><Plus size={16} />{t("inventoryDetail.supply")}</button></div>
        {components.length ? components.map((item, index) => (
          <div className="recipe-row component-recipe-row" key={item.key}>
            <span className="recipe-position">{index + 1}</span>
            <label className="supply-picker">{t("recipeForm.fromStock")}<select value={item.supply_id ?? ""} disabled={isSaving} onChange={event => {
              const supply=supplies.find(s=>s.id===event.target.value);
              setComponents(current=>current.map(entry=>entry.key===item.key ? supply ? {...entry,supply_id:supply.id,name:supply.name,unit:supply.unit,unit_cost:String(supply.unit_cost),currency:supply.currency,supplier_name:""} : {...entry,supply_id:null} : entry));
            }}><option value="">{t("recipeForm.manual")}</option>{supplies.map(s=><option key={s.id} value={s.id}>{s.name} · {s.quantity.toLocaleString(locale)} {s.unit}</option>)}</select></label>
            <label>{t("inventoryDetail.supply")}<input required value={item.name} disabled={isSaving || !!item.supply_id} placeholder={t("recipeForm.supplyExample")} onChange={(event) => setComponents((current) => current.map((entry) => entry.key === item.key ? { ...entry, name: event.target.value } : entry))} /></label>
            <label>{t("recipeForm.quantity")}<input required type="number" min="0.001" step="0.001" value={item.quantity} disabled={isSaving} onChange={(event) => setComponents((current) => current.map((entry) => entry.key === item.key ? { ...entry, quantity: event.target.value } : entry))} /></label>
            <label>{t("recipeForm.unit")}<input required value={item.unit} disabled={isSaving || !!item.supply_id} placeholder={t("recipeForm.unitExample")} onChange={(event) => setComponents((current) => current.map((entry) => entry.key === item.key ? { ...entry, unit: event.target.value } : entry))} /></label>
            <label>{t("recipeForm.unitCost")}<input required type="number" min="0" step="0.01" value={item.unit_cost} disabled={isSaving || !!item.supply_id} onChange={(event) => setComponents((current) => current.map((entry) => entry.key === item.key ? { ...entry, unit_cost: event.target.value } : entry))} /></label>
            <label>{t("purchaseRecord.currency")}<select value={item.currency} disabled={isSaving || !!item.supply_id} onChange={(event) => setComponents((current) => current.map((entry) => entry.key === item.key ? { ...entry, currency: event.target.value } : entry))}><option value="CRC">CRC</option><option value="USD">USD</option><option value="EUR">EUR</option></select></label>
            <label>{t("filamentReport.supplier")}<input value={item.supplier_name} disabled={isSaving || !!item.supply_id} placeholder={t("optional")} onChange={(event) => setComponents((current) => current.map((entry) => entry.key === item.key ? { ...entry, supplier_name: event.target.value } : entry))} /></label>
            <button className="remove-recipe" type="button" aria-label={t("recipeForm.removeSupply")} disabled={isSaving} onClick={() => setComponents((current) => current.filter((entry) => entry.key !== item.key))}><Trash2 size={16} /></button>
          </div>
        )) : <p className="empty-state">{t("recipeForm.extrasHelp")}</p>}
      </section>

      <button className="primary-action" type="submit" disabled={isSaving || !availableRolls.length || !name.trim() || !validRequirements || !validComponents || !validFile}>
        <Save size={18} />{isSaving ? t("recipeForm.saving") : sourceName ? t("projects.variant") : t("recipeForm.save")}
      </button>
    </form>
  );
}

function ProductionRunForm({
  language,
  supplies,
  project,
  requirements,
  components,
  rolls,
  baseCurrency,
  profile,
  printers,
  isSaving,
  initialStage = "record",
  onCancel,
  onSave
}: {
  language: AppLanguage;
  supplies: Supply[];
  initialStage?: "plan" | "record";
  project: PrintProject;
  requirements: ProjectFilamentRequirement[];
  components: ProjectComponent[];
  rolls: FilamentRoll[];
  baseCurrency: string;
  profile: UserProfile;
  printers: PrinterProfile[];
  isSaving: boolean;
  onCancel: () => void;
  onSave: Props["onCompleteRun"];
}) {
  const t = (key: MessageKey, values?: Readonly<Record<string, string | number>>) => translate(language, key, values);
  const locale = languageLocale(language);
  const displayMoney = (currency: string, value: number) => money(currency, value, language);
  const [producedAt, setProducedAt] = useState(todayIso());
  const [quantity, setQuantity] = useState(1);
  const [status, setStatus] = useState<ProductionRunStatus>("completed");
  const [actualMinutes, setActualMinutes] = useState(project.estimated_minutes == null ? "" : String(project.estimated_minutes));
  const [printerId, setPrinterId] = useState("");
  const [actualLaborMinutes, setActualLaborMinutes] = useState("0");
  const [failureCostAmount, setFailureCostAmount] = useState("0");
  const [saleAmount, setSaleAmount] = useState("");
  const [saleCurrency, setSaleCurrency] = useState(baseCurrency);
  const [notes, setNotes] = useState("");
  // PROD-SAFE-01: "plan" checks material before printing (no inventory change);
  // "record" confirms the real grams of each roll when the print is closed.
  const [stage, setStage] = useState<"plan" | "record">(initialStage);
  // One or more rolls per requirement; each row becomes one filament entry of the run.
  const [usages, setUsages] = useState<Record<string, AllocationRow[]>>(() => Object.fromEntries(requirements.map((item) => [item.id, [{
    key: crypto.randomUUID(),
    roll_id: item.preferred_roll_id ?? "",
    grams_used: String(Number(item.planned_grams))
  }]])));
  const [componentUsage, setComponentUsage] = useState(() => Object.fromEntries(components.map((item) => [item.id, String(Number(item.quantity))])));

  function applyQuantity(nextQuantity: number) {
    const safeQuantity = Math.max(1, nextQuantity || 1);
    setQuantity(safeQuantity);
    // Recalculate from the recipe: keep the first roll with the full grams; the check suggests a new split if needed.
    setUsages(Object.fromEntries(requirements.map((item) => [item.id, [{
      key: usages[item.id]?.[0]?.key ?? crypto.randomUUID(),
      roll_id: usages[item.id]?.[0]?.roll_id || item.preferred_roll_id || "",
      grams_used: String(Number(item.planned_grams) * safeQuantity)
    }]])));
    setComponentUsage(Object.fromEntries(components.map((item) => [item.id, String(Number(item.quantity) * safeQuantity)])));
  }

  const shortageMessages = supplyShortages(components, componentUsage, supplies).map((shortage) =>
    shortage.kind === "missing" ? t("printRun.missingSupply") : t("printRun.supplyShortage", {
      name: shortage.supply.name,
      needed: language === "es" ? shortage.needed : shortage.needed.toLocaleString(locale, { maximumFractionDigits: 20 }),
      unit: shortage.supply.unit,
      available: language === "es" ? shortage.supply.quantity : Number(shortage.supply.quantity).toLocaleString(locale, { maximumFractionDigits: 20 })
    })
  );
  const previewTotals = new Map<string, number>();
  let incompleteFilamentCosts = 0;

  const allRows = requirements.flatMap((requirement) => (usages[requirement.id] ?? []).map((row) => ({ requirement, row })));
  const plannedByRoll = gramsByRoll(allRows.map(({ row }) => ({ roll_id: row.roll_id, grams: Number(row.grams_used) })));
  const rollChecks = new Map<string, RollCheck>();
  plannedByRoll.forEach((grams, rollId) => {
    const roll = rolls.find((item) => item.id === rollId);
    if (roll) rollChecks.set(rollId, checkRoll(roll, grams));
  });
  requirements.forEach((requirement) => {
    const rows = usages[requirement.id] ?? [];
    const chosen = rows.map((row) => row.roll_id).filter(Boolean);
    if (new Set(chosen).size !== chosen.length) shortageMessages.push(t("printRun.duplicateRoll", { name: requirement.label || requirement.color_name }));
    rows.forEach((row) => {
      const roll = rolls.find((item) => item.id === row.roll_id);
      const grams = Number(row.grams_used || 0);
      if (!roll || !(grams > 0)) {
        shortageMessages.push(t("printRun.missingRoll", { name: requirement.color_name }));
        return;
      }
      if (roll.filament_cost_amount == null || Number(roll.initial_weight_g) <= 0) incompleteFilamentCosts += 1;
      else previewTotals.set(roll.currency, (previewTotals.get(roll.currency) ?? 0) + Number(roll.filament_cost_amount) / Number(roll.initial_weight_g) * grams);
    });
  });
  // The balance is validated per roll across every requirement, as the server does.
  rollChecks.forEach((check) => {
    const roll = rolls.find((item) => item.id === check.roll_id);
    if (roll && check.state === "short") shortageMessages.push(t("printRun.rollShortage", { name: roll.color_name, grams: check.shortBy.toLocaleString(locale) }));
  });
  if (allRows.length > MAX_RUN_FILAMENT_ENTRIES) shortageMessages.push(t("printRun.tooManyRolls", { max: MAX_RUN_FILAMENT_ENTRIES }));
  const requirementState = requirements.map((requirement) => {
    const rows = usages[requirement.id] ?? [];
    const required = Number(requirement.planned_grams) * quantity;
    const rowChecks = rows.map((row) => rollChecks.get(row.roll_id));
    return {
      missing: rowsTotal(rows) + 0.004 < required,
      short: rowChecks.some((check) => check?.state === "short"),
      attention: rowChecks.some((check) => check?.state === "exhausts" || check?.state === "low")
        || rows.some((row) => { const roll = rolls.find((item) => item.id === row.roll_id); return Boolean(roll && !sameFilament(roll, requirement)); })
    };
  });
  const overall = materialOverall({
    missing: requirementState.some((item) => item.missing), short: requirementState.some((item) => item.short), attention: requirementState.some((item) => item.attention)
  });

  components.forEach((component) => {
    const used = Number(componentUsage[component.id] || 0);
    if (!Number.isFinite(used) || used < 0) shortageMessages.push(t("printRun.invalidSupplyQuantity", { name: component.name }));
    else {
      const supply=component.supply_id ? supplies.find(s=>s.id===component.supply_id) : null;
      const currency=supply?.currency ?? component.currency;
      previewTotals.set(currency,(previewTotals.get(currency) ?? 0)+used*Number(supply?.unit_cost ?? component.unit_cost));
    }
  });

  const selectedPrinter = printers.find((printer) => printer.id === printerId);
  const resolvedPower = selectedPrinter?.average_power_w ?? profile.printer_average_power_w;
  const resolvedMachineRate = selectedPrinter?.machine_cost_per_hour ?? profile.machine_cost_per_hour;
  const costCurrency = profile.production_cost_currency || baseCurrency;
  const printerCurrencyMismatch = selectedPrinter?.machine_cost_per_hour != null && selectedPrinter.machine_cost_currency !== costCurrency;
  if (printerCurrencyMismatch) shortageMessages.push(t("printRun.printerCurrencyMismatch"));
  const actualHours = actualMinutes === "" ? null : Number(actualMinutes) / 60;
  const laborHours = actualLaborMinutes === "" ? null : Number(actualLaborMinutes) / 60;
  const electricityCost = actualHours == null
    || profile.electricity_price_per_kwh == null
    || resolvedPower == null
    ? null
    : actualHours * (Number(resolvedPower) / 1000) * Number(profile.electricity_price_per_kwh);
  const machineCost = actualHours == null || printerCurrencyMismatch ? null : actualHours * Number(resolvedMachineRate);
  const laborCost = laborHours == null ? null : laborHours * Number(profile.labor_cost_per_hour);
  const failureCost = Number(failureCostAmount || 0);
  [electricityCost, machineCost, laborCost, failureCost].forEach((value) => {
    if (value != null && value > 0) previewTotals.set(costCurrency, (previewTotals.get(costCurrency) ?? 0) + value);
  });
  const hasIncompleteOperatingCosts = electricityCost == null || machineCost == null || laborCost == null;

  const parsedSale = saleAmount === "" ? null : Number(saleAmount);
  const comparableCost = previewTotals.size === 1 && previewTotals.has(saleCurrency) && incompleteFilamentCosts === 0 && !hasIncompleteOperatingCosts
    ? previewTotals.get(saleCurrency) ?? null
    : null;
  const profit = parsedSale == null || comparableCost == null ? null : parsedSale - comparableCost;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stage === "plan") { setStage("record"); return; }
    if (shortageMessages.length) return;
    const saved = await onSave({
      project_id: project.id,
      produced_at: producedAt,
      quantity,
      status,
      actual_minutes: actualMinutes === "" ? null : Number(actualMinutes),
      actual_labor_minutes: actualLaborMinutes === "" ? null : Number(actualLaborMinutes),
      failure_cost_amount: failureCost,
      printer_id: printerId || null,
      sale_amount: parsedSale,
      sale_currency: parsedSale == null ? null : saleCurrency,
      notes: notes.trim(),
      filaments: allRows.map(({ requirement, row }) => ({
        requirement_id: requirement.id,
        roll_id: row.roll_id,
        grams_used: Number(row.grams_used)
      })),
      components: components.filter(item => Number(componentUsage[item.id]) > 0).map((item) => ({
        component_id: item.id,
        quantity: Number(componentUsage[item.id])
      }))
    });
    if (saved) onCancel();
  }

  return (
    <form lang={language} className="project-form production-run-form" onSubmit={submit} aria-busy={isSaving}>
      <div className="project-form-head"><button type="button" onClick={stage === "record" && initialStage === "plan" ? () => setStage("plan") : onCancel} disabled={isSaving}><ChevronLeft size={17} />{t("printRun.back")}</button><div><p className="eyebrow">{t(stage === "plan" ? "materialCheck.eyebrow" : "printRun.eyebrow")}</p><h3>{project.name}</h3></div></div>
      <p className="project-mode-note">{t(stage === "plan" ? "materialCheck.help" : "printRun.help")}</p>
      {stage === "plan" ? <div className="form-grid project-main-fields">
        <label>{t("materialCheck.quantity")}<input required type="number" min="1" value={quantity} disabled={isSaving} onChange={(event) => applyQuantity(Number(event.target.value))} /></label>
      </div> : <div className="form-grid project-main-fields">
        <label>{t("printRun.date")}<input required type="date" value={producedAt} disabled={isSaving} onChange={(event) => setProducedAt(event.target.value)} /></label>
        <label>{t("printRun.produced")}<input required type="number" min="1" value={quantity} disabled={isSaving} onChange={(event) => applyQuantity(Number(event.target.value))} /></label>
        <label>{t("printRun.result")}<select value={status} disabled={isSaving} onChange={(event) => setStatus(event.target.value as ProductionRunStatus)}><option value="completed">{t("production.completed")}</option><option value="partial">{t("production.partial")}</option><option value="failed">{t("printRun.failed")}</option></select></label>
        <label>{t("printRun.minutes")}<input type="number" min="0" value={actualMinutes} disabled={isSaving} placeholder="300" onChange={(event) => setActualMinutes(event.target.value)} /></label>
        <label className="wide">{t("printRun.printer")}<select value={printerId} disabled={isSaving} onChange={(event) => setPrinterId(event.target.value)}><option value="">{t("printRun.profileRate")}</option>{printers.filter((printer) => printer.is_active).map((printer) => <option key={printer.id} value={printer.id}>{printer.name}{printer.model ? ` · ${printer.model}` : ""}</option>)}</select></label>
      </div>}

      <section className="project-recipe-section material-check" aria-labelledby="material-check-title">
        <div className="section-head"><div><p className="eyebrow">{t(stage === "plan" ? "materialCheck.sectionEyebrow" : "printRun.consumption")}</p><h3 id="material-check-title">{t(stage === "plan" ? "materialCheck.title" : "printRun.rolls")}</h3></div></div>
        <p className={`material-overall state-${overall}`} role="status">
          {overall === "ready" ? <CheckCircle2 size={17} aria-hidden="true" /> : <AlertTriangle size={17} aria-hidden="true" />}
          <span><strong>{t(`materialCheck.overall.${overall}`)}</strong> {t(stage === "plan" ? "materialCheck.planNote" : "materialCheck.recordNote")}</span>
        </p>
        {requirements.map((requirement) => {
          const rows = usages[requirement.id] ?? [];
          const reservedElsewhere = gramsByRoll(allRows.filter((item) => item.requirement.id !== requirement.id).map(({ row }) => ({ roll_id: row.roll_id, grams: Number(row.grams_used) })));
          return <MaterialRequirement key={requirement.id} language={language} stage={stage} requirement={requirement}
            required={Number(requirement.planned_grams) * quantity} rows={rows} rolls={rolls} reservedElsewhere={reservedElsewhere} checks={rollChecks}
            entryCapacity={MAX_RUN_FILAMENT_ENTRIES - (allRows.length - rows.length)} disabled={isSaving}
            onChange={(next) => setUsages((current) => ({ ...current, [requirement.id]: next }))} />;
        })}
      </section>

      {stage === "plan" ? <div className="material-plan-actions">
        <button className="secondary-action" type="button" onClick={onCancel} disabled={isSaving}>{t("materialCheck.close")}</button>
        <button className="primary-action" type="submit" disabled={isSaving}><ClipboardCheck size={18} />{t("materialCheck.continue")}</button>
      </div> : <>
      {components.length > 0 && <section className="project-recipe-section"><div className="section-head"><div><p className="eyebrow">{t("printRun.extras")}</p><h3>{t("printRun.usedSupplies")}</h3></div></div>{components.map((component) => <div className="run-component-row" key={component.id}><div><strong>{component.name}</strong><small>{displayMoney(component.currency, component.supply_id ? supplies.find(s=>s.id===component.supply_id)?.unit_cost ?? 0 : component.unit_cost)} / {component.unit}{component.supply_id ? " · " + t("printRun.deductsStock") : " · " + t("printRun.manualExtra")}</small></div><label>{t("recipeForm.quantity")}<input required type="number" min="0" step="0.001" value={componentUsage[component.id] ?? ""} disabled={isSaving} onChange={(event) => setComponentUsage((current) => ({ ...current, [component.id]: event.target.value }))} /></label></div>)}</section>}

      <section className="project-recipe-section run-operating-costs">
        <div className="section-head"><div><p className="eyebrow">{t("production.costs.operation")}</p><h3>{t("printRun.timeAndCosts")}</h3></div></div>
        <div className="form-grid">
          <label>{t("printRun.laborMinutes")}<input type="number" min="0" value={actualLaborMinutes} disabled={isSaving} placeholder={t("printRun.laborExample")} onChange={(event) => setActualLaborMinutes(event.target.value)} /></label>
          <label>{t("printRun.wasteAmount", { currency: costCurrency })}<input type="number" min="0" step="0.01" value={failureCostAmount} disabled={isSaving} placeholder="0" onChange={(event) => setFailureCostAmount(event.target.value)} /></label>
        </div>
        <div className="run-operating-grid">
          <span><small>{t("production.costs.electricity")}{selectedPrinter ? ` · ${selectedPrinter.name}` : ""}</small><strong>{electricityCost == null ? t("printRun.unconfigured") : displayMoney(costCurrency, electricityCost)}</strong></span>
          <span><small>{t("production.costs.machine")}</small><strong>{printerCurrencyMismatch ? t("printRun.checkCurrency") : machineCost == null ? t("printRun.missingDuration") : displayMoney(costCurrency, machineCost)}</strong></span>
          <span><small>{t("production.costs.labor")}</small><strong>{laborCost == null ? t("printRun.missingLabor") : displayMoney(costCurrency, laborCost)}</strong></span>
          <span><small>{t("printRun.failures")}</small><strong>{displayMoney(costCurrency, failureCost)}</strong></span>
        </div>
        {electricityCost == null && <p className="operating-cost-note"><AlertTriangle size={15} />{t("printRun.electricityHelp")}</p>}
        <p className="operating-cost-note">{t("printRun.snapshot")}</p>
      </section>

      <section className="run-cost-preview"><div className="section-head"><div><p className="eyebrow">{t("printRun.preview")}</p><h3>{t("printRun.costAndProfit")}</h3></div></div><div className="run-cost-currencies">{Array.from(previewTotals.entries()).map(([currency, total]) => <span key={currency}><small>{t("printRun.costCurrency", { currency })}</small><strong>{displayMoney(currency, total)}</strong></span>)}{!previewTotals.size && <span><small>{t("printRun.cost")}</small><strong>{t("printRun.incomplete")}</strong></span>}</div>{incompleteFilamentCosts > 0 && <p><AlertTriangle size={15} />{t(incompleteFilamentCosts === 1 ? "printRun.missingFilamentOne" : "printRun.missingFilamentMany", { count: incompleteFilamentCosts.toLocaleString(locale) })}</p>}<div className="form-grid"><label>{t("printRun.sale")}<input type="number" min="0" step="0.01" value={saleAmount} disabled={isSaving} placeholder={t("printRun.optional")} onChange={(event) => setSaleAmount(event.target.value)} /></label><label>{t("printRun.currency")}<select value={saleCurrency} disabled={isSaving || saleAmount === ""} onChange={(event) => setSaleCurrency(event.target.value)}><option value="CRC">{language === "en" ? currencyLabel("CRC", language) : "CRC"}</option><option value="USD">{language === "en" ? currencyLabel("USD", language) : "USD"}</option><option value="EUR">{language === "en" ? currencyLabel("EUR", language) : "EUR"}</option></select></label></div>{profit != null ? <div className={profit >= 0 ? "profit-preview positive" : "profit-preview negative"}><TrendingUp size={18} /><span>{t("printRun.profit")}</span><strong>{displayMoney(saleCurrency, profit)}</strong></div> : parsedSale != null && <p><AlertTriangle size={15} />{t("printRun.profitUnavailable")}</p>}</section>

      {shortageMessages.length > 0 && <div className="run-blockers"><strong>{t("printRun.blocked")}</strong>{shortageMessages.map((message) => <span key={message}>{message}</span>)}</div>}
      <label className="project-run-notes">{t("printRun.notes")}<textarea maxLength={1000} value={notes} disabled={isSaving} placeholder={t("printRun.notesExample")} onChange={(event) => setNotes(event.target.value)} /></label>
      <button className="primary-action" type="submit" disabled={isSaving || shortageMessages.length > 0}><PackageCheck size={18} />{t(isSaving ? "printRun.saving" : "printRun.save")}</button>
      </>}
    </form>
  );
}

export function ProjectsModal({
  initialRun,
  supplies,
  projects,
  requirements: storedRequirements,
  components,
  runs,
  runFilaments,
  runComponents,
  runCosts,
  printers,
  rolls,
  baseCurrency,
  profile,
  mode,
  isSavingProject,
  isSavingRun,
  isSavingPrinter,
  statusMessage,
  renderQuotation,
  onClose,
  onCreateProject,
  onCompleteRun,
  onSavePrinter,
  onOpenFile,
  language = defaultLanguage,
  focusProjectId
}: Props) {
  const t = (key: MessageKey, values?: Readonly<Record<string, string | number>>) => translate(language, key, values);
  const locale = languageLocale(language);
  const displayMoney = (currency: string, value: number) => money(currency, value, language);
  const [showCreate, setShowCreate] = useState(false);
  const [variantSource, setVariantSource] = useState<PrintProject | null>(null);
  const [showPrinters, setShowPrinters] = useState(false);
  // PROD-SAFE-01: the run form opens in "plan" (material check) or "record" mode.
  const [runStage, setRunStage] = useState<"plan" | "record">("record");
  const [runProjectId, setRunProjectId] = useState("");
  const [quotationEntry, setQuotationEntry] = useState<{ projectId?: string } | null>(null);
  const quoteOpener = useRef<HTMLButtonElement>(null);
  const quote = quotationEntry && renderQuotation?.(quotationEntry.projectId, () => {
    setQuotationEntry(null);
    requestAnimationFrame(() => quoteOpener.current?.focus());
  });

  function openQuotation(opener: HTMLButtonElement, projectId?: string) {
    quoteOpener.current = opener;
    setQuotationEntry({ projectId });
  }

  const runProject = projects.find((project) => project.id === runProjectId);
  const sortedProjects = [...projects].sort((a, b) => b.created_at.localeCompare(a.created_at));
  useEffect(() => {
    if (!focusProjectId) return;
    const card = document.querySelector<HTMLElement>(`[data-project-id="${CSS.escape(focusProjectId)}"]`);
    if (!card) return;
    card.scrollIntoView({ block: "start" });
    card.focus({ preventScroll: true });
  }, [focusProjectId]);
  const sortedRuns = [...runs].sort((a, b) => b.produced_at.localeCompare(a.produced_at) || b.created_at.localeCompare(a.created_at));

  useEffect(() => {
    if (initialRun && projects.some((project) => project.id === initialRun.projectId)) setRunProjectId(initialRun.projectId);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The roll hint applies only inside that project's production form.
  const requirements = runProjectId && runProjectId === initialRun?.projectId ? withRollHint(storedRequirements, initialRun) : storedRequirements;

  const projectsPanel = (
    <ModalFrame lang={language} title={t("projects")} titleId="projects-title" eyebrow={t("nav.production")} closeLabel={t("projects.close")} className="projects-modal"
      busy={isSavingProject || isSavingRun || isSavingPrinter} onClose={onClose}
      viewKey={showPrinters ? "printers" : showCreate ? "create" : runProjectId || "list"}>
        <p className="spool-operation-note" role="status">
          {statusMessage && <>{language === "en" && <>{t("account.originalMessage")} </>}<span lang="">{statusMessage}</span></>}
        </p>
        {mode !== "authenticated" && <p className="project-mode-note">{t("projects.local")}</p>}

        {showPrinters ? (
          <PrinterManager language={language} printers={printers} profile={profile} isSaving={isSavingPrinter} onBack={() => setShowPrinters(false)} onSave={onSavePrinter} />
        ) : showCreate ? (
          <ProjectForm language={language} supplies={supplies} key={variantSource?.id ?? "new"} sourceName={variantSource?.name} initialValues={variantSource ? createVariantDraft(variantSource, requirements, components, rolls) : undefined} rolls={rolls} baseCurrency={baseCurrency} isSaving={isSavingProject} onCancel={() => { setShowCreate(false); setVariantSource(null); }} onCreate={onCreateProject} />
        ) : runProject ? (
          <ProductionRunForm key={`${runProject.id}-${runStage}`} initialStage={runStage} language={language} supplies={supplies} project={runProject} requirements={requirements.filter((item) => item.project_id === runProject.id).sort((a, b) => a.position - b.position)} components={components.filter((item) => item.project_id === runProject.id).sort((a, b) => a.position - b.position)} rolls={rolls} baseCurrency={baseCurrency} profile={profile} printers={printers} isSaving={isSavingRun} onCancel={() => { setRunProjectId(""); setRunStage("record"); }} onSave={onCompleteRun} />
        ) : (
          <>
            <div className="project-summary">
              <article><FolderKanban size={18} /><strong>{projects.length.toLocaleString(locale)}</strong><span>{t("projects.projects")}</span></article>
              <article><Printer size={18} /><strong>{runs.length.toLocaleString(locale)}</strong><span>{t("projects.runs")}</span></article>
              <article><Boxes size={18} /><strong>{requirements.reduce((sum, item) => sum + Number(item.planned_grams), 0).toLocaleString(locale)} g</strong><span>{t("projects.recipeGrams")}</span></article>
              <button type="button" onClick={() => setShowPrinters(true)}><Printer size={18} />{t("projects.printers")}</button>
              <button type="button" onClick={() => setShowCreate(true)} disabled={!rolls.length}><Plus size={18} />{t("projects.new")}</button>
            </div>

            <div className="project-list">
              {renderQuotation && (
                <div className="project-card-actions">
                  <button type="button" onClick={(event) => openQuotation(event.currentTarget)}><ReceiptText size={16} />{t("projects.quotes")}</button>
                </div>
              )}
              {sortedProjects.length ? sortedProjects.map((project) => {
                const projectRequirements = requirements.filter((item) => item.project_id === project.id).sort((a, b) => a.position - b.position);
                const projectComponents = components.filter((item) => item.project_id === project.id).sort((a, b) => a.position - b.position);
                const projectRuns = sortedRuns.filter((run) => run.project_id === project.id);
                const runCount = t(projectRuns.length === 1 ? "projects.runOne" : "projects.runMany", { count: projectRuns.length.toLocaleString(locale) });

                return <article className={focusProjectId === project.id ? "project-card focused" : "project-card"} key={project.id} data-project-id={project.id} tabIndex={-1}>
                  <div className="project-card-head">
                    <div>
                      <span className="project-icon"><FolderKanban size={20} /></span>
                      <div>
                        <h3>{project.name}</h3>
                        <p>{project.version ? `v${project.version} · ` : ""}{duration(project.estimated_minutes, language)} · {runCount}</p>
                      </div>
                    </div>
                    <div className="project-card-actions">
                      <button className="primary" type="button" onClick={() => setRunProjectId(project.id)}><Printer size={16} />{t("production.record")}</button>
                      <button type="button" onClick={() => { setVariantSource(project); setShowCreate(true); }}><Save size={16} />{t("projects.variant")}</button>
                      {renderQuotation && <button type="button" onClick={(event) => openQuotation(event.currentTarget, project.id)}><ReceiptText size={16} />{t("projects.addQuote")}</button>}
                      <button type="button" onClick={() => { setRunStage("plan"); setRunProjectId(project.id); }}><ClipboardCheck size={16} />{t("materialCheck.open")}</button>
                      {project.file_path && <button type="button" onClick={() => void onOpenFile(project)}><FileBox size={16} />{project.file_name || t("projects.file")}</button>}
                    </div>
                  </div>
                  {project.description && <p className="project-description">{project.description}</p>}
                  <div className="project-recipe-preview">
                    {projectRequirements.map((item) => <span key={item.id}>
                      <i style={{ backgroundColor: item.color_hex }} />
                      <strong>{item.label || item.color_name}</strong>
                      <small>{Number(item.planned_grams).toLocaleString(locale)} g</small>
                    </span>)}
                  </div>
                  {projectComponents.length > 0 && <p className="project-components-preview">
                    + {projectComponents.map((item) => `${Number(item.quantity).toLocaleString(locale)} ${item.unit} ${item.name}`).join(" · ")}
                  </p>}
                  {projectRuns.slice(0, 2).map((run) => {
                    const filamentLines = runFilaments.filter((line) => line.run_id === run.id);
                    const componentLines = runComponents.filter((line) => line.run_id === run.id);
                    const operatingCosts = runCosts.find((cost) => cost.run_id === run.id);
                    const totals = totalsByCurrency(filamentLines, componentLines, operatingCosts);
                    const incomplete = filamentLines.some((line) => line.cost_amount == null)
                      || !operatingCosts
                      || operatingCosts.electricity_cost_amount == null
                      || operatingCosts.machine_cost_amount == null
                      || operatingCosts.labor_cost_amount == null;
                    const comparable = run.sale_amount != null && run.sale_currency && totals.size === 1 && totals.has(run.sale_currency) && !incomplete ? totals.get(run.sale_currency) ?? null : null;
                    const date = language === "es" ? run.produced_at :
                      formatDate(run.produced_at, language, { dateStyle: "medium" }) ?? t("dateUnavailable");
                    const quantity = t(Number(run.quantity) === 1 ? "production.unitOne" : "production.unitMany", {
                      quantity: Number(run.quantity).toLocaleString(locale)
                    });
                    const grams = filamentLines.reduce((sum, line) => sum + Number(line.grams_used), 0).toLocaleString(locale);
                    const labor = operatingCosts
                      ? t("projects.labor", { duration: duration(operatingCosts.actual_labor_minutes, language) })
                      : t("projects.pendingCosts");

                    return <div className="project-run-row" key={run.id}>
                      <span className={`run-status ${run.status}`}>{t(`production.${run.status}`)}</span>
                      <div>
                        <strong>{date} · {quantity}</strong>
                        <small>{duration(run.actual_minutes, language)} · {grams} g · {labor}{operatingCosts?.printer_name ? ` · ${operatingCosts.printer_name}` : ""}</small>
                      </div>
                      <div className="run-money">
                        <small>{t(incomplete ? "projects.subtotal" : "projects.cost")}</small>
                        {Array.from(totals.entries()).map(([currency, total]) => <span key={currency}>{displayMoney(currency, total)}</span>)}
                        {run.sale_amount != null && <strong>{t("projects.sale", { amount: displayMoney(run.sale_currency || baseCurrency, run.sale_amount) })}</strong>}
                        {comparable != null && <small>{t("projects.profit", { amount: displayMoney(run.sale_currency || baseCurrency, Number(run.sale_amount) - comparable) })}</small>}
                      </div>
                      <ProductionCostBreakdown language={language} run={run} filaments={filamentLines} components={componentLines} operatingCosts={operatingCosts} />
                    </div>;
                  })}
                </article>;
              }) : <div className="project-empty">
                <FolderKanban size={34} />
                <h3>{t("projects.empty")}</h3>
                <p>{t("projects.emptyHelp")}</p>
                <button className="primary-action" type="button" onClick={() => setShowCreate(true)} disabled={!rolls.length}><Plus size={18} />{t("projects.first")}</button>
              </div>}
            </div>

            <ProductionHistory language={language} runs={sortedRuns} filaments={runFilaments} components={runComponents} costs={runCosts} />
          </>
        )}
    </ModalFrame>
  );
  return <>
    <div hidden={Boolean(quote)}>{projectsPanel}</div>
    {quote}
  </>;
}
