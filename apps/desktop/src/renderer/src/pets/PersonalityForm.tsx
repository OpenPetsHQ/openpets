import React, { useEffect, useState } from "react";

import type { CompanionRecord, CompanionSnapshot } from "../../../companion-state.js";
import { logPetsEvent } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";

type Personality = CompanionRecord["personality"];
type ResponseLength = Personality["responseLength"];

const responseLengths: ReadonlyArray<{ readonly value: ResponseLength; readonly label: string }> = [
  { value: "concise", label: "Short" },
  { value: "balanced", label: "Balanced" },
  { value: "detailed", label: "Detailed" },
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
 * companion's name is its chat name and is edited on the Behavior tab.
 */
export function PersonalityForm({ companion, updatePersonality }: {
  readonly companion: CompanionRecord;
  readonly updatePersonality: (companionId: string, personality: Omit<Personality, "petName">) => Promise<CompanionSnapshot>;
}) {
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
      <section className="cc-group">
        <h3 className="cc-group-title">How {companion.displayName} talks to you</h3>
        <div className="cc-list">
          <label className="cc-row">
            <span className="cc-row-text">
              <strong>Tone</strong>
              <small>A short description of the voice you want to hear.</small>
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
              <strong>Call me</strong>
              <small>The name or form of address {companion.displayName} uses for you.</small>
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
              <strong>Reply length</strong>
              <small>The usual amount of detail in replies.</small>
            </span>
            <div className="cc-segmented" role="radiogroup" aria-label="Reply length">
              {responseLengths.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={draft.responseLength === option.value}
                  className={draft.responseLength === option.value ? "active" : ""}
                  disabled={saving}
                  onClick={() => update({ responseLength: option.value })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <label className="cc-row cc-row-block">
            <span className="cc-row-text">
              <strong>Style guidance</strong>
              <small>Optional. Write preferences, not commands or access requests.</small>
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
          These shape wording only. What {companion.displayName} is allowed to do never changes here.
        </p>
      </section>

      <div className="cc-actions">
        {error && <p className="cc-error" role="alert">{error}</p>}
        {saved && !dirty && <span className="cc-muted">Saved</span>}
        <span className="cc-spacer" />
        <Button variant="secondary" disabled={!dirty || saving} onClick={() => setDraft(companion.personality)}>Discard</Button>
        <Button variant="primary" disabled={!dirty || saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save personality"}
        </Button>
      </div>
    </div>
  );
}
