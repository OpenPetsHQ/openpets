import React, { useEffect, useState } from "react";
import { IconCrown, IconSparkles } from "@tabler/icons-react";

import type { CompanionRecord, CompanionSnapshot } from "../../../state/companion-state.js";
import { logPetsEvent } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, Segmented } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";

type Personality = CompanionRecord["personality"];
type ResponseLength = Personality["responseLength"];

const responseLengths: ReadonlyArray<{ readonly value: ResponseLength; readonly labelKey: string }> = [
  { value: "concise", labelKey: "cc.personality.length.short" },
  { value: "balanced", labelKey: "cc.personality.length.balanced" },
  { value: "detailed", labelKey: "cc.personality.length.detailed" },
];

const tonePresetKeys: readonly string[] = [
  "cc.personality.tonePreset.playful",
  "cc.personality.tonePreset.calm",
  "cc.personality.tonePreset.concise",
  "cc.personality.tonePreset.witty",
];

const utf8Encoder = new TextEncoder();

/** Trims to the host's byte budget for a personality field, never splitting a character. */
function limitUtf8Bytes(value: string, maxBytes: number): string {
  let result = "";
  let bytes = 0;
  for (const character of value) {
    const characterBytes = utf8Encoder.encode(character).byteLength;
    if (bytes + characterBytes > maxBytes) break;
    result += character;
    bytes += characterBytes;
  }
  return result;
}

/**
 * The pet page's "Personality" tab: how this companion talks to you. The
 * companion's name is edited inline in the header.
 */
export function PersonalityForm({
  companion,
  isPrimary,
  aiReady,
  busy,
  draft: controlledDraft,
  onDraftChange,
  updatePersonality,
  onOpenAssistantProviders,
  onMakePrimary,
}: {
  readonly companion: CompanionRecord;
  readonly isPrimary: boolean;
  readonly aiReady: boolean | null;
  readonly busy: boolean;
  readonly draft?: Personality;
  readonly onDraftChange?: (next: Personality) => void;
  readonly updatePersonality: (companionId: string, personality: Omit<Personality, "petName">) => Promise<CompanionSnapshot>;
  readonly onOpenAssistantProviders?: () => void;
  readonly onMakePrimary?: () => void;
}) {
  const { t } = useI18n();
  const [localDraft, setLocalDraft] = useState<Personality>(companion.personality);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useErrorToast(error, { onDismiss: () => setError("") });
  const [saved, setSaved] = useState(false);

  const draft = controlledDraft ?? localDraft;
  const setDraft = (next: Personality): void => {
    if (onDraftChange) {
      onDraftChange(next);
    } else {
      setLocalDraft(next);
    }
  };

  useEffect(() => {
    if (!onDraftChange) {
      setLocalDraft(companion.personality);
    }
    setError("");
    setSaved(false);
  }, [companion.id, companion.personality, onDraftChange]);

  const dirty = draft.tone !== companion.personality.tone
    || draft.style !== companion.personality.style
    || draft.ownerAddress !== companion.personality.ownerAddress
    || draft.responseLength !== companion.personality.responseLength;

  function update(patch: Partial<Personality>): void {
    setDraft({ ...draft, ...patch });
    setSaved(false);
  }

  async function save(): Promise<void> {
    setSaving(true);
    setError("");
    try {
      const snapshot = await updatePersonality(companion.id, {
        tone: draft.tone,
        style: draft.style,
        ownerAddress: draft.ownerAddress,
        responseLength: draft.responseLength,
      });
      // Saving trims the text, so show what was stored.
      const stored = snapshot.companions.find((candidate) => candidate.id === companion.id);
      if (stored) setDraft(stored.personality);
      setSaved(true);
      logPetsEvent("personality-saved", { companionId: companion.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      logPetsEvent("personality-save-failed", { companionId: companion.id });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="cc-stack">
      {aiReady === false && (
        <PageNotice
          tone="info"
          icon={<IconSparkles />}
          action={onOpenAssistantProviders && (
            <Button variant="primary" size="compact" onClick={onOpenAssistantProviders}>
              {t("cc.personality.setupAi")}
            </Button>
          )}
        >
          {t("cc.personality.needsAi", { name: companion.displayName })}
        </PageNotice>
      )}
      {aiReady === true && !isPrimary && (
        <PageNotice
          tone="info"
          icon={<IconCrown />}
          action={onMakePrimary && (
            <Button variant="secondary" size="compact" disabled={busy} onClick={onMakePrimary}>
              {t("cc.pet.behavior.makePrimary")}
            </Button>
          )}
        >
          {t("cc.personality.notPrimary", { name: companion.displayName })}
        </PageNotice>
      )}
      <section className="cc-group">
        <h3 className="cc-group-title">{t("cc.personality.title", { name: companion.displayName })}</h3>
        <div className="cc-list">
          <div className="cc-row cc-row-block">
            <div className="cc-row-split">
              <label className="cc-row-text" htmlFor={`pet-tone-${companion.id}`}>
                <strong>{t("cc.personality.tone")}</strong>
                <small>{t("cc.personality.toneHint")}</small>
              </label>
              <input
                id={`pet-tone-${companion.id}`}
                className="cc-input cc-row-input"
                type="text"
                value={draft.tone}
                disabled={saving}
                onChange={(event) => update({ tone: limitUtf8Bytes(event.target.value, 96) })}
              />
            </div>
            <div className="cc-preset-row" role="group" aria-label={t("cc.personality.tonePresets")}>
              {tonePresetKeys.map((key) => {
                const label = t(key);
                const selected = draft.tone.trim().toLowerCase() === label.toLowerCase();
                return (
                  <button
                    key={key}
                    type="button"
                    className={`cc-preset-chip ${selected ? "active" : ""}`}
                    aria-pressed={selected}
                    disabled={saving}
                    onClick={() => update({ tone: limitUtf8Bytes(label, 96) })}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.personality.callMe")}</strong>
              <small>{t("cc.personality.callMeHint", { name: companion.displayName })}</small>
            </span>
            <input
              className="cc-input cc-row-input"
              type="text"
              value={draft.ownerAddress}
              disabled={saving}
              onChange={(event) => update({ ownerAddress: limitUtf8Bytes(event.target.value, 96) })}
            />
          </label>
          <div className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.personality.length")}</strong>
              <small>{t("cc.personality.lengthHint")}</small>
            </span>
            <Segmented
              label={t("cc.personality.length")}
              value={draft.responseLength}
              disabled={saving}
              options={responseLengths.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
              onChange={(responseLength) => update({ responseLength })}
            />
          </div>
          <label className="cc-row cc-row-block">
            <span className="cc-row-text">
              <strong>{t("cc.personality.style")}</strong>
              <small>{t("cc.personality.styleHint")}</small>
            </span>
            <textarea
              className="cc-input cc-textarea"
              rows={4}
              value={draft.style}
              disabled={saving}
              onChange={(event) => update({ style: limitUtf8Bytes(event.target.value, 1024) })}
            />
          </label>
        </div>
        <p className="cc-muted">
          {t("cc.personality.footnote", { name: companion.displayName })}
        </p>
      </section>

      <div className="cc-actions">
        {saved && !dirty && <span className="cc-muted">{t("cc.personality.saved")}</span>}
        <span className="cc-spacer" />
        <Button variant="secondary" disabled={!dirty || saving} onClick={() => setDraft(companion.personality)}>
          {t("cc.personality.discard")}
        </Button>
        <Button variant="primary" disabled={!dirty || saving} onClick={() => void save()}>
          {saving ? t("cc.personality.saving") : t("cc.personality.save")}
        </Button>
      </div>
    </div>
  );
}
