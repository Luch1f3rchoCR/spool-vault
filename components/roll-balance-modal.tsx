"use client";

import { useId, useMemo, useState } from "react";
import { AlertTriangle, RotateCcw, Scale, Weight } from "lucide-react";
import { ModalFrame } from "@/components/modal-frame";
import { formatMoney, formatNumber, translate, type AppLanguage, type MessageKey } from "@/lib/i18n";
import {
  BALANCE_NOTES_MAX, BALANCE_REASONS, buildBalancePayload, draftGrams, previewBalance, rollShortCode,
  type BalanceConfidence, type BalanceDraft, type BalanceError, type BalanceMode, type BalancePayload, type BalanceReason, type PendingBalance
} from "@/lib/roll-balance";
import type { FilamentRoll, SpoolType } from "@/lib/types";

export type BalanceOutcome = "saved" | "rejected" | "uncertain";

// INV-REC-01a (#101): one contextual modal to correct a roll's physical balance,
// typed as net grams or measured with the scale. It never closes before the
// server (or local mode) confirms, and an uncertain attempt is frozen: only its
// original payload can be retried.
export function RollBalanceModal({
  roll, rolls, spoolTypes, defaultSpoolTypeId, defaultTare, initialMode, pending, isSaving, message, isDemo, lang, formatAmount,
  onSelectRoll, onSave, onRetry, onDiscard, onClose
}: {
  roll: FilamentRoll;
  /** Active rolls the user may switch to (archived ones are excluded by the caller). */
  rolls: readonly FilamentRoll[];
  spoolTypes: readonly SpoolType[];
  defaultSpoolTypeId: string;
  defaultTare: string;
  initialMode: BalanceMode;
  pending: PendingBalance | null;
  isSaving: boolean;
  message: string;
  isDemo: boolean;
  lang: AppLanguage;
  /** The inventory's own money format, so values read the same as on the card. */
  formatAmount?: (currency: string, value: number) => string;
  onSelectRoll: (rollId: string) => void;
  onSave: (payload: BalancePayload, before: number) => Promise<BalanceOutcome>;
  onRetry: () => Promise<BalanceOutcome>;
  onDiscard: () => void;
  onClose: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string | number>) => translate(lang, key, values);
  const grams = (value: number) => formatNumber(value, lang, { maximumFractionDigits: 2 });
  const ids = useId();
  const defaultType = spoolTypes.find((type) => type.id === defaultSpoolTypeId);
  const [draft, setDraft] = useState<BalanceDraft>({
    mode: initialMode, net: "", gross: "", tare: defaultTare, spoolTypeId: defaultSpoolTypeId,
    confidence: (defaultType?.tare_confidence as BalanceConfidence | undefined) ?? "unknown",
    source: defaultType?.weight_source ?? "", reason: initialMode === "scale" ? "scale_check" : "", notes: ""
  });
  const [submitted, setSubmitted] = useState(false);
  // The server's answer to the last rejected save stays visible until the user edits.
  const [rejected, setRejected] = useState(false);
  const update = (patch: Partial<BalanceDraft>) => { setDraft((current) => ({ ...current, ...patch })); setRejected(false); };

  const reasonLabel = (reason: BalanceReason) => t(`balance.reason.${reason}` as MessageKey);
  const built = useMemo(() => buildBalancePayload(roll, draft, reasonLabel), [roll, draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const measured = draftGrams(roll, draft);
  const preview = measured.ok ? previewBalance(roll, measured.grams) : null;
  const errorText = (error: BalanceError) => t(`balance.error.${error}` as MessageKey, { nominal: grams(Number(roll.initial_weight_g)), max: BALANCE_NOTES_MAX });
  // Show only problems the user can act on: wait for input before "required".
  const visibleError = !built.ok && (submitted || (built.error !== "required" && built.error !== "reasonRequired" && built.error !== "tareRequired"))
    ? errorText(built.error) : "";
  const code = rollShortCode(roll.id);
  const archived = roll.status === "archived";
  const pendingHere = pending && pending.payload.p_roll_id === roll.id ? pending : null;
  const pendingElsewhere = pending && !pendingHere ? rolls.find((item) => item.id === pending.payload.p_roll_id) ?? null : null;
  const money = (value: number | null) => {
    if (value == null) return t("balance.valueUnknown");
    try { return formatAmount ? formatAmount(roll.currency, value) : formatMoney(value, roll.currency, lang); } catch { return `${roll.currency} ${grams(value)}`; }
  };
  const rejection = rejected ? message : "";
  const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${grams(Math.abs(value))} g`;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!built.ok || isSaving || pending) return;
    setRejected((await onSave(built.payload, built.preview.before)) === "rejected");
  }

  const pendingReason = (payload: BalancePayload) => payload.p_notes?.split(" · ")[0] ?? "";

  return (
    <ModalFrame title={t("balance.title")} titleId={`${ids}-title`} eyebrow={t("balance.eyebrow")} className="roll-balance-modal"
      busy={isSaving} onClose={onClose} closeLabel={t("balance.close")} lang={lang}>
      <div className="roll-balance-identity">
        <span className="roll-balance-swatch" style={{ backgroundColor: roll.color_hex }} aria-hidden="true" />
        <div>
          <strong>{roll.color_name}</strong>
          <span>{roll.brand} · {roll.product_line || "—"} · {roll.material}</span>
          <small>{t("balance.code", { code })} · {t("balance.nominal", { grams: grams(Number(roll.initial_weight_g)) })}</small>
        </div>
        <div className="roll-balance-current">
          <span>{t("balance.registered")}</span>
          <strong>{grams(Number(roll.available_weight_g))} g</strong>
        </div>
      </div>

      {rolls.length > 1 && !pendingHere && (
        <label className="roll-balance-picker">
          {t("balance.roll")}
          <select value={roll.id} disabled={isSaving} onChange={(event) => onSelectRoll(event.target.value)}>
            {rolls.map((item) => (
              <option key={item.id} value={item.id}>
                {item.color_name} · {item.brand} · {rollShortCode(item.id)} · {grams(Number(item.available_weight_g))} g
              </option>
            ))}
          </select>
        </label>
      )}

      {isDemo && <p className="roll-balance-note">{t("balance.demo")}</p>}

      {pendingHere ? (
        <section className="roll-balance-pending" role="alert" aria-labelledby={`${ids}-pending`}>
          <h3 id={`${ids}-pending`}><AlertTriangle size={17} aria-hidden="true" /> {t("balance.pendingTitle")}</h3>
          <p>{t("balance.pendingHelp")}</p>
          <strong>{t("balance.pendingSummary", { before: grams(pendingHere.before), after: grams(pendingHere.payload.p_available_weight_g), reason: pendingReason(pendingHere.payload) })}</strong>
          {message && <p className="roll-balance-message" role="status">{message}</p>}
          <button className="primary-action" type="button" disabled={isSaving} onClick={() => { void onRetry(); }}>
            <RotateCcw size={17} aria-hidden="true" /> {isSaving ? t("balance.saving") : t("balance.retry")}
          </button>
          <button className="secondary-action" type="button" disabled={isSaving} onClick={onDiscard}>{t("balance.discard")}</button>
          <small>{t("balance.discardHelp")}</small>
        </section>
      ) : archived ? (
        <p className="roll-balance-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {t("balance.error.archived")}</p>
      ) : (
        <form className="roll-balance-form" noValidate onSubmit={submit}>
          {pending && (
            <div className="roll-balance-error" role="alert">
              <span>{t("balance.pendingOther", { roll: pendingElsewhere ? `${pendingElsewhere.color_name} · ${rollShortCode(pendingElsewhere.id)}` : "—" })}</span>
              {pendingElsewhere && <button className="secondary-action" type="button" onClick={() => onSelectRoll(pendingElsewhere.id)}>{t("balance.goPending")}</button>}
            </div>
          )}

          <fieldset className="roll-balance-modes" disabled={isSaving}>
            <legend>{t("balance.modeLabel")}</legend>
            {(["net", "scale"] as const).map((mode) => (
              <label key={mode} className={draft.mode === mode ? "active" : ""}>
                <input type="radio" name="balance-mode" value={mode} checked={draft.mode === mode}
                  onChange={() => update({ mode, reason: draft.reason || (mode === "scale" ? "scale_check" : "") })} />
                {mode === "net" ? <Weight size={17} aria-hidden="true" /> : <Scale size={17} aria-hidden="true" />}
                <span><strong>{t(mode === "net" ? "balance.modeNet" : "balance.modeScale")}</strong>
                  <small>{t(mode === "net" ? "balance.modeNetHelp" : "balance.modeScaleHelp")}</small></span>
              </label>
            ))}
          </fieldset>

          {draft.mode === "net" ? (
            <label>
              {t("balance.net")}
              <input name="net" type="number" inputMode="decimal" step="0.01" min="0" max={roll.initial_weight_g} autoFocus
                value={draft.net} disabled={isSaving} onChange={(event) => update({ net: event.target.value })} />
            </label>
          ) : (
            <div className="roll-balance-scale">
              <label>
                {t("balance.gross")}
                <input name="gross" type="number" inputMode="decimal" step="0.01" min="0" autoFocus
                  value={draft.gross} disabled={isSaving} onChange={(event) => update({ gross: event.target.value })} />
              </label>
              <label>
                {t("balance.tareRef")}
                <select value={draft.spoolTypeId} disabled={isSaving} onChange={(event) => {
                  const type = spoolTypes.find((item) => item.id === event.target.value);
                  update(type
                    ? { spoolTypeId: type.id, tare: String(type.total_tare_g), confidence: type.tare_confidence as BalanceConfidence, source: type.weight_source ?? "" }
                    : { spoolTypeId: "", confidence: "unknown", source: "" });
                }}>
                  <option value="">{t("balance.tareManual")}</option>
                  {spoolTypes.map((type) => (
                    <option key={type.id} value={type.id}>{type.manufacturer} · {type.name} · {grams(Number(type.total_tare_g))} g</option>
                  ))}
                </select>
              </label>
              <label>
                {t("balance.tare")}
                <input name="tare" type="number" inputMode="decimal" step="0.01" min="0"
                  value={draft.tare} disabled={isSaving} onChange={(event) => update({ tare: event.target.value })} />
              </label>
              <label>
                {t("balance.confidence")}
                <select value={draft.confidence} disabled={isSaving} onChange={(event) => update({ confidence: event.target.value as BalanceConfidence })}>
                  {(["verified", "estimated", "unknown"] as const).map((level) => (
                    <option key={level} value={level}>{t(`balance.confidence.${level}` as MessageKey)}</option>
                  ))}
                </select>
              </label>
              {draft.confidence === "unknown" && <p className="roll-balance-note">{t("balance.unknownTare")}</p>}
            </div>
          )}

          <dl className="roll-balance-preview" aria-live="polite">
            <div><dt>{t("balance.registered")}</dt><dd>{grams(Number(roll.available_weight_g))} g</dd></div>
            <div><dt>{t("balance.newBalance")}</dt><dd>{preview ? `${grams(preview.after)} g` : "—"}</dd></div>
            <div className={preview && preview.delta < 0 ? "negative" : preview && preview.delta > 0 ? "positive" : ""}>
              <dt>{t("balance.difference")}</dt><dd>{preview ? signed(preview.delta) : "—"}</dd>
            </div>
            <div>
              <dt>{t("balance.value")}</dt>
              <dd>{preview ? `${money(preview.valueBefore)} → ${money(preview.valueAfter)}` : money(previewBalance(roll, Number(roll.available_weight_g)).valueBefore)}</dd>
            </div>
          </dl>
          {roll.filament_cost_amount != null && <p className="roll-balance-hint">{t("balance.valueNote", { currency: roll.currency })}</p>}

          <div className="roll-balance-reason">
            <label>
              {t("balance.reason")}
              <select value={draft.reason} disabled={isSaving} onChange={(event) => update({ reason: event.target.value as BalanceReason | "" })}>
                <option value="">{t("balance.reasonChoose")}</option>
                {BALANCE_REASONS.map((reason) => <option key={reason} value={reason}>{reasonLabel(reason)}</option>)}
              </select>
            </label>
            <label>
              {t("balance.notes")}
              <input value={draft.notes} maxLength={BALANCE_NOTES_MAX + 20} disabled={isSaving} onChange={(event) => update({ notes: event.target.value })} />
            </label>
          </div>

          <p className="roll-balance-hint">{t("balance.notAConsumption")}</p>
          {(visibleError || rejection) && (
            <p className="roll-balance-error" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {visibleError || rejection}</p>
          )}

          <div className="roll-balance-actions">
            <button className="secondary-action" type="button" disabled={isSaving} onClick={onClose}>{t("balance.cancel")}</button>
            <button className="primary-action" type="submit" disabled={isSaving || Boolean(pending)}>
              {isSaving ? t("balance.saving") : built.ok
                ? t("balance.save", { before: grams(built.preview.before), after: grams(built.preview.after) })
                : t("balance.saveEmpty")}
            </button>
          </div>
        </form>
      )}
    </ModalFrame>
  );
}
