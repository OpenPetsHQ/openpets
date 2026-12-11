import React, { useEffect, useState } from "react";
import { IconCrown, IconSparkles } from "@tabler/icons-react";

import type { CompanionRecord, CompanionSnapshot } from "../../../companion-state.js";
import { logPetsEvent } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { Segmented } from "../shell/page-kit.js";

type Personality = CompanionRecord["personality"];
type ResponseLength = Personality["responseLength"];

const responseLengths: ReadonlyArray<{ readonly value: ResponseLength; readonly labelKey: string }> = [
  { value: "concise", labelKey: "cc.personality.length.short" },
  { value: "balanced", labelKey: "cc.personality.length.balanced" },
  { value: "detailed", labelKey: "cc.personality.length.detailed" },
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
 * companion's name is edited in the header or on the Settings tab.
 */
export function PersonalityForm({ companion, isPrimary, aiReady, busy, updatePersonality, onOpenAssistantProviders, onMakePrimary }: {
  readonly companion: CompanionRecord;
  readonly isPrimary: boolean;
  readonly aiReady: boolean | null;
  readonly busy: boolean;
  readonly updatePersonality: (companionId: string, personality: Omit<Personality, "petName">) => Promise<CompanionSnapshot>;
  readonly onOpenAssistantProviders?: () => void;
  readonly onMakePrimary?: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<Personality>(companion.personality);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(companion.personality);
    setError("");
    setSaved(false);
  }, [companion.id, companion.personality]);

  const dirty = draft.tone !== companion.personality.tone
    || draft.style !== companion.personality.style
    || draft.ownerAddress !== companion.personality.ownerAddress
    || draft.responseLength !== companion.personality.responseLength;

  function update(patch: Partial<Personality>): void {
    setDraft((current) => ({ ...current, ...patch }));
    setSaved(false);
  }

  async function save(): Promise<void> {
    setSaving(true);
    setError("");
    try {
      await updatePersonality(companion.id, {
        tone: draft.tone,
        style: draft.style,
        ownerAddress: draft.ownerAddress,
        responseLength: draft.responseLength,
      });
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
        <div className="cc-notice is-info" role="status">
          <IconSparkles />
          <span>{t("cc.personality.needsAi", { name: companion.displayName })}</span>
          {onOpenAssistantProviders && (
            <Button variant="primary" size="compact" onClick={onOpenAssistantProviders}>
              {t("cc.personality.setupAi")}
            </Button>
          )}
        </div>
      )}
      {aiReady === true && !isPrimary && (
        <div className="cc-notice is-info" role="status">
          <IconCrown />
          <span>{t("cc.personality.notPrimary", { name: companion.displayName })}</span>
          {onMakePrimary && (
            <Button variant="secondary" size="compact" disabled={busy} onClick={onMakePrimary}>
              {t("cc.pet.behavior.makePrimary")}
            </Button>
          )}
        </div>
      )}
      <section className="cc-group">
        <h3 className="cc-group-title">{t("cc.personality.title", { name: companion.displayName })}</h3>
        <div className="cc-list">
          <label className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.personality.tone")}</strong>
              <small>{t("cc.personality.toneHint")}</small>
            </span>
            <input
              className="cc-input cc-row-input"
              type="text"
              value={draft.tone}
              disabled={saving}
              onChange={(event) => update({ tone: limitUtf8Bytes(event.target.value, 96) })}
            />
          </label>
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
        {error && <p className="cc-error" role="alert">{error}</p>}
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
