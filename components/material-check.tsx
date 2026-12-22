"use client";
// PROD-SAFE-01 · per-requirement material check and roll split. Planning only:
// nothing here writes inventory. The parent form sends the rows as filament
// entries of complete_production_run_v4 when the print is recorded.
import { AlertTriangle, CheckCircle2, Plus, Shuffle, Trash2 } from "lucide-react";
import { languageLocale, translate, type AppLanguage, type MessageKey } from "@/lib/i18n";
import {
  checkRoll, sameFilament, similarAlternatives, suggestSplit, usableRoll,
  type Difference, type RollCheck
} from "@/lib/production-plan";
import type { FilamentRoll, ProjectFilamentRequirement } from "@/lib/types";

export type AllocationRow = { key: string; roll_id: string; grams_used: string };

type Props = {
  language: AppLanguage;
  stage: "plan" | "record";
  requirement: ProjectFilamentRequirement;
  required: number;
  rows: AllocationRow[];
  rolls: FilamentRoll[];
  /** Grams planned on each roll by the other requirements of this print. */
  reservedElsewhere: ReadonlyMap<string, number>;
  /** Check of each roll against its total grams in this print. */
  checks: ReadonlyMap<string, RollCheck>;
  /** Rows this requirement may hold: the run's 32-entry limit minus the other requirements' rows. */
  entryCapacity: number;
  disabled: boolean;
  onChange: (rows: AllocationRow[]) => void;
};

const newKey = () => crypto.randomUUID();
const differenceKey: Record<Difference, MessageKey> = {
  brand: "materialCheck.diff.brand", line: "materialCheck.diff.line", color: "materialCheck.diff.color", hex: "materialCheck.diff.hex"
};

export function rowsTotal(rows: readonly AllocationRow[]): number {
  return Math.round(rows.reduce((sum, row) => sum + (Number(row.grams_used) > 0 ? Number(row.grams_used) * 100 : 0), 0)) / 100;
}

export function MaterialRequirement({ language, stage, requirement, required, rows, rolls, reservedElsewhere, checks, entryCapacity, disabled, onChange }: Props) {
  const canAddRow = rows.length < entryCapacity;
  const t = (key: MessageKey, values?: Readonly<Record<string, string | number>>) => translate(language, key, values);
  const locale = languageLocale(language);
  const grams = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 2 });
  const percent = (value: number) => Number.isFinite(value) ? Math.round(value * 100).toLocaleString(locale) : "—";
  const rollLabel = (roll: FilamentRoll) => t("materialCheck.rollOption", { color: roll.color_name, brand: roll.brand, grams: grams(Number(roll.available_weight_g)) })
    + (roll.location ? ` · ${roll.location}` : "");

  const candidates = rolls
    .filter((roll) => roll.status !== "archived" && roll.material === requirement.material)
    .sort((a, b) => Number(sameFilament(b, requirement)) - Number(sameFilament(a, requirement)) || Number(b.available_weight_g) - Number(a.available_weight_g));
  const assigned = rowsTotal(rows);
  const missing = Math.max(0, Math.round((required - assigned) * 100) / 100);
  const rowRolls = rows.map((row) => rolls.find((roll) => roll.id === row.roll_id));
  const rowChecks = rowRolls.map((roll) => roll ? checks.get(roll.id) : undefined);
  const anyShort = rowChecks.some((check) => check?.state === "short");
  const anyExhausts = rowChecks.some((check) => check?.state === "exhausts");
  const problem = missing > 0 || anyShort || anyExhausts;
  const usesAlternative = rowRolls.some((roll) => roll && !sameFilament(roll, requirement));

  const primary = rows[0]?.roll_id || requirement.preferred_roll_id || null;
  const suggestion = suggestSplit(required, requirement, primary, rolls, reservedElsewhere);
  const suggestionDiffers = suggestion.allocations.length > 0 && (suggestion.allocations.length !== rows.length
    || suggestion.allocations.some((item, index) => item.roll_id !== rows[index]?.roll_id || Math.abs(item.grams - Number(rows[index]?.grams_used)) > 0.004));
  const showSuggestion = (missing > 0 || anyShort) && suggestionDiffers;
  const alternatives = suggestion.deficit > 0 || missing > 0 || anyShort
    ? similarAlternatives(requirement, rolls, rows.map((row) => row.roll_id).filter(Boolean)) : [];

  function update(key: string, patch: Partial<AllocationRow>) {
    onChange(rows.map((row) => row.key === key ? { ...row, ...patch } : row));
  }
  function applySuggestion() {
    onChange(suggestion.allocations.map((item) => ({ key: newKey(), roll_id: item.roll_id, grams_used: String(item.grams) })));
  }
  function addAlternative(rollId: string, free: number) {
    const take = Math.max(0, Math.min(missing || required, free));
    onChange([...rows, { key: newKey(), roll_id: rollId, grams_used: take ? String(Math.round(take * 100) / 100) : "" }]);
  }

  return (
    <div className={`material-requirement${problem ? " has-problem" : ""}`}>
      <div className="material-requirement-head">
        <span className="mini-swatch" style={{ backgroundColor: requirement.color_hex }} aria-hidden="true" />
        <div>
          <strong>{requirement.label || requirement.color_name}</strong>
          <small>{requirement.brand} · {requirement.product_line || requirement.material} · {requirement.color_name}</small>
        </div>
        <span className="material-required">{t("materialCheck.required", { grams: grams(required) })}</span>
      </div>

      {rows.map((row, index) => {
        const roll = rowRolls[index];
        const check = rowChecks[index];
        const alternative = roll && !sameFilament(roll, requirement);
        const ownGrams = Number(row.grams_used) || 0;
        return <div className="material-row" key={row.key}>
          <label>{t("printRun.roll")}
            <select value={row.roll_id} disabled={disabled} onChange={(event) => update(row.key, { roll_id: event.target.value })}>
              <option value="">{t("recipeForm.choose")}</option>
              {candidates.map((item) => <option key={item.id} value={item.id} disabled={!usableRoll(item) && item.id !== row.roll_id}>
                {rollLabel(item)}{sameFilament(item, requirement) ? "" : ` · ${t("materialCheck.otherProfile")}`}
              </option>)}
            </select>
          </label>
          <label>{t(stage === "plan" ? "materialCheck.plannedGrams" : "materialCheck.actualGrams")}
            <input required type="number" min="0.01" step="0.01" inputMode="decimal" value={row.grams_used} disabled={disabled}
              onChange={(event) => update(row.key, { grams_used: event.target.value })} />
          </label>
          {rows.length > 1 && <button className="remove-recipe" type="button" disabled={disabled}
            aria-label={t("materialCheck.removeRoll", { number: index + 1 })} onClick={() => onChange(rows.filter((item) => item.key !== row.key))}><Trash2 size={16} /></button>}
          {roll && check && <p className={`material-roll-check state-${check.state}`}>
            <span className="material-badge">{t(`materialCheck.state.${check.state}`)}</span>
            <span>{check.state === "short"
              ? t("materialCheck.shortLine", { grams: grams(check.grams), available: grams(check.available), short: grams(check.shortBy) })
              : t("materialCheck.useLine", { grams: grams(check.grams), available: grams(check.available), percent: percent(check.share), remaining: grams(check.remaining) })}
              {check.remainingOfNominal != null && check.state !== "short" && <> {t("materialCheck.nominal", { percent: percent(check.remainingOfNominal) })}</>}
              {Math.abs(check.grams - ownGrams) > 0.004 && <> {t("materialCheck.sharedRoll")}</>}
            </span>
          </p>}
          {alternative && <p className="material-alternative-note"><AlertTriangle size={14} aria-hidden="true" />{t("materialCheck.alternativeRow")}</p>}
        </div>;
      })}

      <p className={`material-summary${missing > 0 ? " is-missing" : ""}`} role="status">
        {missing > 0 ? t("materialCheck.missing", { assigned: grams(assigned), required: grams(required), missing: grams(missing) })
          : t("materialCheck.covered", { assigned: grams(assigned) })}
      </p>
      {anyExhausts && !anyShort && <p className="material-warning"><AlertTriangle size={15} aria-hidden="true" />{t("materialCheck.exhaustsWarning")}</p>}
      {anyShort && <p className="material-warning"><AlertTriangle size={15} aria-hidden="true" />{t("materialCheck.shortWarning")}</p>}
      {usesAlternative && <p className="material-warning"><AlertTriangle size={15} aria-hidden="true" />{t("materialCheck.alternativeWarning")}</p>}

      {showSuggestion && <div className="material-suggestion">
        <p><Shuffle size={15} aria-hidden="true" /><span>{t("materialCheck.suggestion", {
          parts: suggestion.allocations.map((item) => {
            const roll = rolls.find((candidate) => candidate.id === item.roll_id);
            return t("materialCheck.suggestionPart", { grams: grams(item.grams), roll: roll ? rollLabel(roll) : "" });
          }).join(" + ")
        })}</span></p>
        {suggestion.deficit > 0 && <p className="material-deficit">{t("materialCheck.deficit", { grams: grams(suggestion.deficit) })}</p>}
        <button className="secondary-action" type="button" disabled={disabled || suggestion.allocations.length > entryCapacity} onClick={applySuggestion}>
          <CheckCircle2 size={16} aria-hidden="true" />{t("materialCheck.useSuggestion")}
        </button>
      </div>}
      {!showSuggestion && (missing > 0 || anyShort) && suggestion.allocations.length === 0 && <p className="material-deficit">{t("materialCheck.noExact")}</p>}

      {alternatives.length > 0 && <details className="material-alternatives">
        <summary>{t("materialCheck.alternativesTitle", { count: alternatives.length })}</summary>
        <p className="form-help">{t("materialCheck.alternativesHelp")}</p>
        <ul>
          {alternatives.map(({ roll, differences }) => {
            const free = Math.max(0, Number(roll.available_weight_g) - (reservedElsewhere.get(roll.id) ?? 0));
            return <li key={roll.id}>
              <span className="mini-swatch" style={{ backgroundColor: roll.color_hex }} aria-hidden="true" />
              <div>
                <strong>{roll.color_name}</strong>
                <small>{roll.brand} · {roll.product_line || t("materialCheck.noLine")} · {roll.color_hex.toUpperCase()} · {grams(Number(roll.available_weight_g))} g</small>
                <small>{t("materialCheck.differences", { list: differences.map((item) => t(differenceKey[item])).join(", ") })}</small>
              </div>
              <button type="button" disabled={disabled || !canAddRow || free <= 0}
                aria-label={t("materialCheck.useAlternativeLabel", { name: `${roll.brand} ${roll.color_name}` })}
                onClick={() => addAlternative(roll.id, free)}>{t("materialCheck.useAlternative")}</button>
            </li>;
          })}
        </ul>
      </details>}

      <button className="material-add-roll" type="button" disabled={disabled || !canAddRow}
        onClick={() => onChange([...rows, { key: newKey(), roll_id: "", grams_used: missing ? String(missing) : "" }])}>
        <Plus size={16} aria-hidden="true" />{t("materialCheck.addRoll")}
      </button>
    </div>
  );
}

export function materialOverall(problems: { missing: boolean; short: boolean; attention: boolean }): "ready" | "attention" | "short" {
  return problems.missing || problems.short ? "short" : problems.attention ? "attention" : "ready";
}
