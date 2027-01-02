import React, { useEffect, useState } from "react";
import { IconExternalLink, IconX } from "@tabler/icons-react";

import type { ControlCenterApi, ControlCenterPendingWhatsNew } from "../../../ipc/control-center-ipc-contract.js";
import { useI18n } from "../i18n.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { FloatingScrollbar } from "../components/ui/FloatingScrollbar.js";
import { usePrefersReducedMotion } from "../pets/use-pet-animations.js";
import { builtInPetThumbnailUrl } from "../components/PetSprite.js";

// One-time "What's new" dialog shown when Control Center opens after an update.
// The main process owns the changelog, version selection, and the seen marker
// (see src/updates/whats-new.ts); this view only renders what it is given and reports
// dismissal. Links are opened by id so the renderer never chooses a URL.

export type PendingWhatsNew = ControlCenterPendingWhatsNew;
export type WhatsNewEntry = PendingWhatsNew["entries"][number];
export type WhatsNewItem = WhatsNewEntry["items"][number];
export type WhatsNewLink = WhatsNewEntry["links"][number];
type WhatsNewPicture = NonNullable<WhatsNewItem["picture"]>;

export type WhatsNewApi = Pick<
  ControlCenterApi,
  "getWhatsNew" | "markWhatsNewSeen" | "openWhatsNewLink"
>;

// Let Control Center paint its first view before the dialog pops in.
const showDelayMs = 350;

function logWhatsNew(event: string, fields: Record<string, unknown>): void {
  console.info(`[ControlCenterWhatsNew] ${JSON.stringify({ event, ...fields })}`);
}

export function WhatsNewHost({
  api,
  onGet3dPets,
  onShown,
  onSettled,
}: {
  api: WhatsNewApi;
  onGet3dPets: () => void;
  onShown?: () => void;
  onSettled?: () => void;
}) {
  const [pending, setPending] = useState<PendingWhatsNew | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    api.getWhatsNew()
      .then((result) => {
        if (cancelled) return;
        if (!result || result.entries.length === 0) {
          onSettled?.();
          return;
        }
        timer = setTimeout(() => {
          logWhatsNew("shown", { versions: result.entries.map((entry) => entry.version) });
          onShown?.();
          setPending(result);
          setIsOpen(true);
        }, showDelayMs);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error(`[ControlCenterWhatsNew] load failed: ${String(error)}`);
        onSettled?.();
      });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [api, onShown, onSettled]);

  function dismiss(reason: string): void {
    setIsOpen(false);
    logWhatsNew("dismissed", { reason });
    onSettled?.();
    api.markWhatsNewSeen().catch((error: unknown) => {
      console.error(`[ControlCenterWhatsNew] mark seen failed: ${String(error)}`);
    });
  }

  function openLink(version: string, linkId: string): void {
    api.openWhatsNewLink(version, linkId).catch((error: unknown) => {
      console.error(`[ControlCenterWhatsNew] open link failed: ${String(error)}`);
    });
    dismiss(`link:${linkId}`);
  }

  if (!pending) return null;

  return (
    <WhatsNewDialog
      isOpen={isOpen}
      pending={pending}
      onClose={() => dismiss("close")}
      onOpenLink={openLink}
      onGet3dPets={() => {
        dismiss("get-3d-pets");
        onGet3dPets();
      }}
    />
  );
}

export function WhatsNewDialog({
  isOpen,
  pending,
  onClose,
  onOpenLink,
  onGet3dPets,
}: {
  isOpen: boolean;
  pending: PendingWhatsNew;
  onClose: () => void;
  onOpenLink: (version: string, linkId: string) => void;
  onGet3dPets: () => void;
}) {
  const { t } = useI18n();
  const newest = pending.entries[0];
  if (!newest) return null;

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId="whats-new-title"
      className={`cc-dialog whats-new-dialog ${newest.cover ? "has-cover" : ""}`}
    >
      <div className="whats-new-head">
        <p className="whats-new-eyebrow">{t("whatsNew.eyebrow")}</p>
        <button type="button" className="whats-new-close" aria-label={t("whatsNew.closeAria")} onClick={onClose}>
          <IconX aria-hidden="true" />
        </button>
        {newest.cover && <FloatingScrollbar />}
      </div>

      {pending.entries.map((entry, index) => {
        const Section = entry.cover ? WhatsNewCoverSection : WhatsNewEntrySection;
        return (
          <Section
            key={entry.version}
            entry={entry}
            isNewest={index === 0}
            onOpenLink={onOpenLink}
            onGet3dPets={onGet3dPets}
          />
        );
      })}

      <div className="whats-new-footer">
        <Button variant="secondary" size="compact" onClick={onClose}>{t("whatsNew.dismiss")}</Button>
      </div>
    </AccessibleDialog>
  );
}

interface EntrySectionProps {
  readonly entry: WhatsNewEntry;
  readonly isNewest: boolean;
  readonly onOpenLink: (version: string, linkId: string) => void;
  readonly onGet3dPets: () => void;
}

function headingIdOf({ entry, isNewest }: Pick<EntrySectionProps, "entry" | "isNewest">): string {
  return isNewest ? "whats-new-title" : `whats-new-title-${entry.version}`;
}

/** A release led by pictures: one wide photograph with the headline on it, and one for each thing to try. */
function WhatsNewCoverSection({ entry, isNewest, onOpenLink, onGet3dPets }: EntrySectionProps) {
  const { t } = useI18n();
  const headingId = headingIdOf({ entry, isNewest });

  return (
    <section className="whats-new-entry" aria-labelledby={headingId}>
      <div className="whats-new-cover">
        {entry.cover && <Picture picture={entry.cover} alt={entry.artAltKey ? t(entry.artAltKey) : ""} />}
        <div className="whats-new-cover-text">
          <p className="whats-new-eyebrow">{t("whatsNew.version", { version: entry.version })}</p>
          <h2 id={headingId}>{t(entry.headlineKey)}</h2>
          <p>{t(entry.summaryKey)}</p>
          {entry.get3dPetsLabelKey && <Button onClick={onGet3dPets}>{t(entry.get3dPetsLabelKey)}</Button>}
        </div>
      </div>
      <ul className="whats-new-scenes">
        {entry.items.map((item) => (
          <li key={item.titleKey} className={item.isWide ? "is-wide" : undefined}>
            {item.picture && <Picture picture={item.picture} alt="" />}
            <strong>{t(item.titleKey)}</strong>
            <span>{t(item.bodyKey)}</span>
          </li>
        ))}
      </ul>
      <EntryLinks entry={entry} onOpenLink={onOpenLink} />
    </section>
  );
}

function Picture({ picture, alt }: { readonly picture: WhatsNewPicture; readonly alt: string }) {
  const reducedMotion = usePrefersReducedMotion();
  const file = reducedMotion ? picture.still : picture.film ?? picture.still;
  return <img src={`whats-new/${file}`} alt={alt} draggable={false} />;
}

function WhatsNewEntrySection({ entry, isNewest, onOpenLink }: EntrySectionProps) {
  const { t } = useI18n();
  const headingId = headingIdOf({ entry, isNewest });

  return (
    <section className={`whats-new-entry ${isNewest ? "" : "whats-new-entry-older"}`} aria-labelledby={headingId}>
      <div className="whats-new-hero">
        {entry.showcase === "built-in-pet" && (
          <div className="whats-new-stage" aria-hidden="true">
            <img className="built-in-pet-art" src={builtInPetThumbnailUrl} alt="" draggable={false} />
          </div>
        )}
        <div className="whats-new-hero-text">
          <p className="whats-new-eyebrow">{t("whatsNew.version", { version: entry.version })}</p>
          <h2 id={headingId}>{t(entry.headlineKey)}</h2>
          <p>{t(entry.summaryKey)}</p>
        </div>
      </div>

      {entry.art && (
        <img
          className="whats-new-art"
          src={`whats-new/${entry.art}`}
          alt={entry.artAltKey ? t(entry.artAltKey) : ""}
          draggable={false}
        />
      )}

      <ul className="whats-new-items">
        {entry.items.map((item) => (
          <li key={item.titleKey}>
            <strong>{t(item.titleKey)}</strong>
            <span>{t(item.bodyKey)}</span>
          </li>
        ))}
      </ul>

      <EntryLinks entry={entry} onOpenLink={onOpenLink} />
    </section>
  );
}

function EntryLinks({ entry, onOpenLink }: Pick<EntrySectionProps, "entry" | "onOpenLink">) {
  const { t } = useI18n();
  if (entry.links.length === 0) return null;
  return (
    <div className="whats-new-links">
      {entry.links.map((link) => (
        <button key={link.id} type="button" className="cc-link-button" onClick={() => onOpenLink(entry.version, link.id)}>
          {t(link.labelKey)}
          <IconExternalLink aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
