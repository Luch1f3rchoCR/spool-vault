"use client";

import { useId, useMemo, useState } from "react";
import { AlertTriangle, Droplets, FolderKanban, PackageCheck, Printer, RotateCcw, Search, UserRound } from "lucide-react";
import { ModalFrame } from "@/components/modal-frame";
import { formatMoney, formatNumber, translate, type AppLanguage, type MessageKey } from "@/lib/i18n";
import {
  CONSUMPTION_DESCRIPTION_MAX, CONSUMPTION_NOTES_MAX, CONSUMPTION_PURPOSES, buildConsumptionPayload, projectFit,
  type ConsumptionDraft, type ConsumptionError, type ConsumptionPayload, type ConsumptionPurpose, type PendingConsumption, type ProjectFit
} from "@/lib/consumption";
import { rollShortCode } from "@/lib/roll-balance";
import type { FilamentRoll, PrintProject, ProjectFilamentRequirement } from "@/lib/types";

export type ConsumptionOutcome = "saved" | "rejected" | "uncertain";
type Mode = "individual" | "project";

// CONS-CTX-01 (#103): one "Registrar consumo" modal for a roll. Individual use
// is recorded with an explicit operation description; a project is chosen by
// ID and either continues in its production form (printed) or is recorded as a
// consumption linked by ID without a print. Either way it is subtracted once.
export function ConsumptionModal({
  roll, projects, requirements, pending, isSaving, message, isDemo, lang, today, formatAmount,
  onSave, onRetry, onDiscard, onContinueProject, onClose
}: {
  roll: FilamentRoll;
  projects: readonly PrintProject[];
  requirements: readonly ProjectFilamentRequirement[];
  pending: PendingConsumption | null;
  isSaving: boolean;
  message: string;
  isDemo: boolean;
  lang: AppLanguage;
  today: string;
  formatAmount?: (currency: string, value: number) => string;
  onSave: (payload: ConsumptionPayload, before: number) => Promise<ConsumptionOutcome>;
  onRetry: () => Promise<ConsumptionOutcome>;
  onDiscard: () => void;
  onContinueProject: (projectId: string, fit: Extract<ProjectFit, { requirementId: string }>) => void;
  onClose: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string | number>) => translate(lang, key, values);
  const grams = (value: number) => formatNumber(value, lang, { maximumFractionDigits: 2 });
  const ids = useId();
  const [mode, setMode] = useState<Mode>("individual");
  const [draft, setDraft] = useState<ConsumptionDraft>({ grams: "", date: today, purpose: "", description: "", notes: "" });
  const [submitted, setSubmitted] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [query, setQuery] = useState("");
  const [projectId, setProjectId] = useState("");
  const [projectUse, setProjectUse] = useState<"production" | "extra">("production");
  const update = (patch: Partial<ConsumptionDraft>) => { setDraft((current) => ({ ...current, ...patch })); setRejected(false); };

  const purposeLabel = (purpose: ConsumptionPurpose) => t(`consume.purpose.${purpose}` as MessageKey);
  const built = useMemo(() => buildConsumptionPayload(roll, draft, (purpose) => `${t("consume.storedPrefix")} · ${purposeLabel(purpose)}`, today), [roll, draft, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const errorText = (error: ConsumptionError) => t(`consume.error.${error}` as MessageKey, {
    available: grams(Number(roll.available_weight_g)), max: error === "notesTooLong" ? CONSUMPTION_NOTES_MAX : CONSUMPTION_DESCRIPTION_MAX
  });
  const visibleError = !built.ok && (submitted || !["gramsRequired", "purposeRequired", "descriptionRequired"].includes(built.error)) ? errorText(built.error) : "";
  const typedNumber = Number(draft.grams.trim().replace(",", "."));
  const typedGrams = draft.grams.trim() && Number.isFinite(typedNumber) ? typedNumber : 0;
  const code = rollShortCode(roll.id);
  const archived = roll.status === "archived";
  const pendingHere = pending && pending.payload.p_roll_id === roll.id ? pending : null;
  const money = (value: number | null) => {
    if (value == null) return t("consume.costUnknown");
    try { return formatAmount ? formatAmount(roll.currency, value) : formatMoney(value, roll.currency, lang); } catch { return `${roll.currency} ${grams(value)}`; }
  };

  const activeProjects = projects.filter((project) => !project.is_archived);
  const cleanQuery = query.trim().toLowerCase();
  const visibleProjects = activeProjects
    .filter((project) => !cleanQuery || `${project.name} ${project.version ?? ""} ${project.description ?? ""}`.toLowerCase().includes(cleanQuery))
    .sort((a, b) => a.name.localeCompare(b.name) || b.created_at.localeCompare(a.created_at));
  // Projects sharing a name are told apart by version, date and a short ID code.
  const nameCount = new Map<string, number>();
  activeProjects.forEach((project) => nameCount.set(project.name.trim().toLowerCase(), (nameCount.get(project.name.trim().toLowerCase()) ?? 0) + 1));
  const chosen = activeProjects.find((project) => project.id === projectId);
  const chosenFit = chosen ? projectFit(roll, chosen.id, requirements) : null;
  const builtExtra = useMemo(() => chosen ? buildConsumptionPayload(roll, draft, () => "", today, { id: chosen.id, name: chosen.name }) : null, [roll, draft, today, chosen]);
  const active = mode === "project" ? builtExtra : built;
  const extraError = builtExtra && !builtExtra.ok && (submitted || builtExtra.error !== "gramsRequired") ? errorText(builtExtra.error) : "";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!active || !active.ok || isSaving || pending) return;
    setRejected((await onSave(active.payload, active.preview.before)) === "rejected");
  }

  const amountFields = (
    <div className="consumption-fields">
      <label>{t("consume.grams")}
        <input inputMode="decimal" value={draft.grams} disabled={isSaving} placeholder="25" aria-invalid={Boolean(active && !active.ok && active.error.startsWith("grams") && (submitted || active.error !== "gramsRequired"))}
          onChange={(event) => update({ grams: event.target.value })} />
      </label>
      <label>{t("consume.date")}
        <input type="date" max={today} value={draft.date} disabled={isSaving} onChange={(event) => update({ date: event.target.value })} />
      </label>
    </div>
  );
  const notesField = (
    <label>{t("consume.notes")}
      <textarea value={draft.notes} maxLength={CONSUMPTION_NOTES_MAX + 20} rows={2} disabled={isSaving} onChange={(event) => update({ notes: event.target.value })} />
    </label>
  );
  const saveButton = (
    <div className="roll-balance-actions">
      <button className="primary-action" type="submit" disabled={isSaving || Boolean(pending)}>
        <PackageCheck size={18} aria-hidden="true" />
        {isSaving ? t("consume.saving") : typedGrams > 0 ? t("consume.saveGrams", { grams: grams(typedGrams) }) : t("consume.save")}
      </button>
    </div>
  );

  return (
    <ModalFrame title={t("consume.title")} titleId={`${ids}-title`} eyebrow={t("consume.eyebrow")} className="roll-balance-modal consumption-modal"
      busy={isSaving} onClose={onClose} closeLabel={t("consume.close")} lang={lang}>
      <div className="roll-balance-identity">
        <span className="roll-balance-swatch" style={{ backgroundColor: roll.color_hex }} aria-hidden="true" />
        <div>
          <strong>{roll.color_name}</strong>
          <span>{roll.brand} · {roll.product_line || "—"} · {roll.material}</span>
          <small>{t("balance.code", { code })}</small>
        </div>
        <div className="roll-balance-current">
          <span>{t("balance.registered")}</span>
          <strong>{grams(Number(roll.available_weight_g))} g</strong>
        </div>
      </div>

      {isDemo && <p className="roll-balance-note">{t("consume.demo")}</p>}

      {pendingHere ? (
        <section className="roll-balance-pending" role="alert" aria-labelledby={`${ids}-pending`}>
          <h3 id={`${ids}-pending`}><AlertTriangle size={17} aria-hidden="true" /> {t("consume.pendingTitle")}</h3>
          <p>{t("consume.pendingHelp")}</p>
          <strong>{t("consume.pendingSummary", { grams: grams(pendingHere.payload.p_grams_used), label: pendingHere.payload.p_project_name })}</strong>
          {message && <p className="roll-balance-message" role="status">{message}</p>}
          <button className="primary-action" type="button" disabled={isSaving} onClick={() => { void onRetry(); }}>
            <RotateCcw size={17} aria-hidden="true" /> {isSaving ? t("consume.saving") : t("consume.retry")}
          </button>
          <button className="secondary-action" type="button" disabled={isSaving} onClick={onDiscard}>{t("consume.discard")}</button>
          <small>{t("consume.discardHelp")}</small>
        </section>
      ) : archived ? (
        <p className="roll-balance-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {t("consume.error.archived")}</p>
      ) : (
        <>
          {pending && <p className="roll-balance-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {t("consume.pendingOther")}</p>}
          <fieldset className="roll-balance-modes" disabled={isSaving}>
            <legend>{t("consume.modeLabel")}</legend>
            {(["individual", "project"] as const).map((item) => (
              <label key={item} className={mode === item ? "active" : ""}>
                <input type="radio" name={`${ids}-mode`} value={item} checked={mode === item} onChange={() => { setMode(item); setRejected(false); }} />
                {item === "individual" ? <UserRound size={17} aria-hidden="true" /> : <FolderKanban size={17} aria-hidden="true" />}
                <span><strong>{t(item === "individual" ? "consume.modeIndividual" : "consume.modeProject")}</strong>
                  <small>{t(item === "individual" ? "consume.modeIndividualHelp" : "consume.modeProjectHelp")}</small></span>
              </label>
            ))}
          </fieldset>

          {mode === "individual" ? (
            <form className="roll-balance-form" noValidate onSubmit={submit}>
              {amountFields}
              <label>{t("consume.purpose")}
                <select value={draft.purpose} disabled={isSaving} onChange={(event) => update({ purpose: event.target.value as ConsumptionPurpose | "" })}>
                  <option value="">{t("consume.purposeChoose")}</option>
                  {CONSUMPTION_PURPOSES.map((purpose) => <option key={purpose} value={purpose}>{purposeLabel(purpose)}</option>)}
                </select>
              </label>
              <label>{t(draft.purpose === "other" ? "consume.descriptionRequired" : "consume.description")}
                <input value={draft.description} maxLength={CONSUMPTION_DESCRIPTION_MAX + 20} disabled={isSaving} placeholder={t("consume.descriptionExample")}
                  onChange={(event) => update({ description: event.target.value })} />
              </label>
              {notesField}
              {built.ok && (
                <dl className="roll-balance-preview consumption-preview">
                  <div><dt>{t("consume.balanceAfter")}</dt><dd>{grams(built.preview.before)} → {grams(built.preview.after)} g</dd></div>
                  <div><dt>{t("consume.cost")}</dt><dd>{money(built.preview.cost)}</dd></div>
                  <div className="wide"><dt>{t("consume.recordedAs")}</dt><dd>{built.payload.p_project_name}</dd></div>
                </dl>
              )}
              <p className="roll-balance-note">{t("consume.noProjectNote")}</p>
              {visibleError && <p className="roll-balance-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {visibleError}</p>}
              {rejected && message && <p className="roll-balance-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {message}</p>}
              {saveButton}
            </form>
          ) : (
            <div className="roll-balance-form consumption-project">
              <p className="roll-balance-note">{t("consume.projectHelp")}</p>
              {activeProjects.length ? (
                <>
                  <label className="consumption-search">
                    <Search size={16} aria-hidden="true" />
                    <span className="consumption-sr">{t("consume.searchProject")}</span>
                    <input type="search" value={query} placeholder={t("consume.searchProject")} onChange={(event) => setQuery(event.target.value)} />
                  </label>
                  <div className="consumption-projects" role="radiogroup" aria-label={t("consume.projectList")}>
                    {visibleProjects.map((project) => {
                      const fit = projectFit(roll, project.id, requirements);
                      const homonym = (nameCount.get(project.name.trim().toLowerCase()) ?? 0) > 1;
                      const detail = [project.version ? `v${project.version}` : "", homonym ? new Date(project.created_at).toLocaleDateString(lang === "en" ? "en" : "es-CR", { dateStyle: "medium" }) : "",
                        homonym ? `ID ${rollShortCode(project.id)}` : ""].filter(Boolean).join(" · ");
                      return (
                        <label key={project.id} className={projectId === project.id ? "active" : ""}>
                          <input type="radio" name={`${ids}-project`} value={project.id} checked={projectId === project.id} onChange={() => setProjectId(project.id)} />
                          <span>
                            <strong>{project.name}</strong>
                            {detail && <small>{detail}</small>}
                            <small className={`consumption-fit consumption-fit-${fit.kind}`}>{t(`consume.fit.${fit.kind}` as MessageKey, { material: roll.material })}</small>
                          </span>
                        </label>
                      );
                    })}
                    {!visibleProjects.length && <p className="empty-state">{t("consume.noMatch")}</p>}
                  </div>
                </>
              ) : <p className="empty-state">{t("consume.noProjects")}</p>}
              {chosen && (
                <fieldset className="roll-balance-modes consumption-uses" disabled={isSaving}>
                  <legend>{t("consume.useLabel", { name: chosen.name })}</legend>
                  {(["production", "extra"] as const).map((item) => (
                    <label key={item} className={projectUse === item ? "active" : ""}>
                      <input type="radio" name={`${ids}-use`} value={item} checked={projectUse === item} onChange={() => { setProjectUse(item); setRejected(false); }} />
                      {item === "production" ? <Printer size={17} aria-hidden="true" /> : <Droplets size={17} aria-hidden="true" />}
                      <span><strong>{t(item === "production" ? "consume.useProduction" : "consume.useExtra")}</strong>
                        <small>{t(item === "production" ? "consume.useProductionHelp" : "consume.useExtraHelp")}</small></span>
                    </label>
                  ))}
                </fieldset>
              )}
              {chosen && projectUse === "extra" ? (
                <form className="consumption-extra" noValidate onSubmit={submit}>
                  {amountFields}
                  {notesField}
                  {builtExtra?.ok && (
                    <dl className="roll-balance-preview consumption-preview">
                      <div><dt>{t("consume.balanceAfter")}</dt><dd>{grams(builtExtra.preview.before)} → {grams(builtExtra.preview.after)} g</dd></div>
                      <div><dt>{t("consume.cost")}</dt><dd>{money(builtExtra.preview.cost)}</dd></div>
                    </dl>
                  )}
                  <p className="roll-balance-note">{t("consume.extraNote", { name: chosen.name })}</p>
                  {extraError && <p className="roll-balance-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {extraError}</p>}
                  {rejected && message && <p className="roll-balance-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {message}</p>}
                  {saveButton}
                </form>
              ) : (
                <>
                  {chosen && chosenFit?.kind === "none" && <p className="roll-balance-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {t("consume.fitNoneHelp", { material: roll.material })}</p>}
                  <p className="roll-balance-note">{t("consume.onceNote")}</p>
                  <div className="roll-balance-actions">
                    <button className="primary-action" type="button" disabled={!chosen || !chosenFit || chosenFit.kind === "none" || Boolean(pendingHere)}
                      onClick={() => { if (chosen && chosenFit && chosenFit.kind !== "none") onContinueProject(chosen.id, chosenFit); }}>
                      <FolderKanban size={18} aria-hidden="true" />
                      {chosen ? t("consume.continueProject", { name: chosen.name }) : t("consume.chooseProject")}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </ModalFrame>
  );
}
