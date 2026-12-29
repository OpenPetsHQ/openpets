import { useEffect, useMemo, useRef, useState } from "react";
import {
  IconArrowDown,
  IconMessageCircle,
  IconRefresh,
  IconShieldCheck,
  IconTrash,
} from "@tabler/icons-react";

import { PetPreviewCard } from "../../components/PetSprite.js";
import { ConfirmDialog } from "../../components/ui/AccessibleDialog.js";
import { Button } from "../../components/ui/Button.js";
import { PawTrail } from "../../components/ui/Loading.js";
import { controlCenterApi } from "../../control-center-api.js";
import { useI18n } from "../../i18n.js";
import { IllustratedEmpty, SearchInput } from "../../shell/page-kit.js";
import type {
  ConversationArchiveSectionApi,
  ConversationArchiveSectionProps,
  PetAssistantArchivedMessage,
} from "./types.js";

/** Groups messages under a day heading, oldest day first, keeping chronological order inside a day. */
function groupByDay(
  messages: readonly PetAssistantArchivedMessage[],
  locale: string,
): Array<{ readonly day: string; readonly messages: PetAssistantArchivedMessage[] }> {
  const ordered = [...messages].sort((a, b) => a.createdAt - b.createdAt);
  const groups: Array<{ day: string; messages: PetAssistantArchivedMessage[] }> = [];
  for (const message of ordered) {
    const day = new Date(message.createdAt).toLocaleDateString(locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
    const last = groups[groups.length - 1];
    if (last && last.day === day) {
      last.messages.push(message);
    } else {
      groups.push({ day, messages: [message] });
    }
  }
  return groups;
}

function formatTime(timestamp: number, locale: string): string {
  return new Date(timestamp).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

/**
 * The chat archive kept on this computer for the primary pet: search,
 * inline-confirmed single-message deletion, or clear everything via ConfirmDialog.
 */
export function ConversationArchiveSection({
  petName,
  primaryPet,
  brainReady = false,
  chatShortcut = "",
  onSetupBrain,
  busy: externalBusy,
  setMessage: externalSetMessage,
  setError: externalSetError,
  api: injectedApi,
}: ConversationArchiveSectionProps) {
  const { t, locale } = useI18n();
  const [messages, setMessages] = useState<readonly PetAssistantArchivedMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [showJumpLatest, setShowJumpLatest] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const didInitialScrollRef = useRef(false);

  const getApi = (): ConversationArchiveSectionApi => {
    if (injectedApi) return injectedApi;
    return controlCenterApi();
  };

  function reportError(err: unknown, fallbackKey: string) {
    externalSetError?.(err instanceof Error ? err.message : t(fallbackKey));
  }

  async function loadArchive() {
    setLoading(true);
    try {
      setMessages(await getApi().getConversationHistory());
    } catch (err) {
      reportError(err, "cc.assistant.history.loadFailed");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadArchive();
  }, []);

  // Dismiss inline message-delete confirmation on Escape or outside click.
  useEffect(() => {
    if (!confirmDeleteId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfirmDeleteId(null);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(`[data-archive-message-id="${CSS.escape(confirmDeleteId)}"]`)) {
        setConfirmDeleteId(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [confirmDeleteId]);

  const filteredMessages = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return messages;
    return messages.filter((message) => message.text.toLowerCase().includes(query));
  }, [messages, searchQuery]);

  const groups = useMemo(() => groupByDay(filteredMessages, locale), [filteredMessages, locale]);

  // Auto-scroll to the latest message on initial load when populated.
  useEffect(() => {
    if (loading || filteredMessages.length === 0 || didInitialScrollRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    didInitialScrollRef.current = true;
    window.requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
      setShowJumpLatest(false);
    });
  }, [loading, filteredMessages.length]);

  function handleTranscriptScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowJumpLatest(distanceFromBottom > 80);
  }

  function scrollToLatest() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setShowJumpLatest(false);
  }

  async function handleDeleteMessage(id: string) {
    if (deletingId || clearing) return;
    setDeletingId(id);
    try {
      const result = await getApi().deleteConversationHistoryMessage(id);
      if (!result.deleted) {
        externalSetError?.(t("cc.assistant.history.deleteFailed"));
        return;
      }
      setConfirmDeleteId(null);
      setMessages(await getApi().getConversationHistory());
      externalSetMessage?.(t("settings.archive.toast.deleted"));
    } catch (err) {
      reportError(err, "cc.assistant.history.deleteFailed");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleClearArchive() {
    if (clearing) return;
    setClearing(true);
    try {
      await getApi().clearConversationHistory();
      setMessages(await getApi().getConversationHistory());
      setShowClearConfirm(false);
      externalSetMessage?.(t("settings.archive.toast.cleared"));
    } catch (err) {
      reportError(err, "cc.assistant.history.clearFailed");
    } finally {
      setClearing(false);
    }
  }

  const isBusy = Boolean(externalBusy) || loading || clearing || Boolean(deletingId);
  const assistantName = petName ?? t("settings.archive.assistant");
  const countLabel = filteredMessages.length === messages.length
    ? t("cc.assistant.history.count", { count: messages.length })
    : t("cc.assistant.history.countFiltered", { count: filteredMessages.length, total: messages.length });

  if (!loading && messages.length === 0) {
    return (
      <div className="cc-history-empty-card">
        <div className="cc-history-empty-avatar" aria-hidden="true">
          {primaryPet ? (
            <PetPreviewCard
              src={primaryPet.spritesheet ?? primaryPet.preview}
              label={assistantName}
              spriteLayout={primaryPet.spriteLayout}
              previewFormat={primaryPet.previewFormat}
              previewWidth={primaryPet.previewWidth}
              previewHeight={primaryPet.previewHeight}
              size="mini"
              playing={false}
            />
          ) : (
            <IconMessageCircle size={24} />
          )}
          <span className="cc-history-empty-bubble">
            <IconMessageCircle size={13} />
          </span>
        </div>

        <strong className="cc-history-empty-title">
          {petName
            ? t("cc.assistant.history.emptyTitleWithPet", { name: petName })
            : t("cc.assistant.history.emptyTitle")}
        </strong>
        <p className="cc-history-empty-body">{t("cc.assistant.history.emptyBody")}</p>

        {!brainReady && onSetupBrain ? (
          <Button variant="primary" size="compact" onClick={onSetupBrain}>
            {t("cc.assistant.history.setupBrainCta")}
          </Button>
        ) : (
          <p className="cc-history-empty-hint">
            {chatShortcut ? (
              <>
                {t("cc.assistant.history.readyShortcutHint")}{" "}
                <kbd className="cc-history-kbd">{chatShortcut}</kbd>
              </>
            ) : (
              t("cc.assistant.history.readyClickHint")
            )}
          </p>
        )}

        <p className="cc-history-privacy cc-history-empty-foot">
          <IconShieldCheck aria-hidden="true" />
          <span>{t("cc.assistant.history.privacy")}</span>
        </p>
      </div>
    );
  }

  return (
    <div className="cc-stack">
      <div className="cc-history-toolbar">
        <SearchInput
          value={searchQuery}
          placeholder={t("cc.assistant.history.search")}
          ariaLabel={t("cc.assistant.history.search")}
          disabled={loading}
          onChange={setSearchQuery}
        />
        {!loading && <span className="cc-muted">{countLabel}</span>}
        <span className="cc-spacer" />
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("settings.archive.refresh")}
          title={t("settings.archive.refresh")}
          disabled={isBusy}
          onClick={() => void loadArchive()}
        >
          <IconRefresh />
        </button>
        <Button
          variant="secondary"
          size="compact"
          icon={<IconTrash />}
          disabled={isBusy || messages.length === 0}
          onClick={() => setShowClearConfirm(true)}
        >
          {t("cc.assistant.history.clear")}
        </Button>
      </div>

      {loading ? (
        <div className="cc-list"><PawTrail label={t("cc.assistant.history.loading")} /></div>
      ) : filteredMessages.length === 0 ? (
        <IllustratedEmpty
          art="empty-search"
          title={t("cc.assistant.history.noMatchTitle")}
          body={t("cc.assistant.history.noMatchBody")}
        />
      ) : (
        <div className="cc-history-shell">
          <div
            ref={scrollRef}
            className="cc-list cc-history cc-history-scroll"
            onScroll={handleTranscriptScroll}
          >
            {groups.map((group) => (
              <section key={group.day} className="cc-history-day" aria-label={group.day}>
                <h3 className="cc-history-day-title">{group.day}</h3>
                {group.messages.map((message) => {
                  const fromUser = message.role === "user";
                  const isConfirming = confirmDeleteId === message.id;
                  const isDeleting = deletingId === message.id;
                  return (
                    <article
                      key={message.id}
                      className={`cc-history-message ${fromUser ? "from-user" : "from-pet"} ${isConfirming ? "is-confirming" : ""}`}
                      data-archive-message-id={message.id}
                    >
                      <div className="cc-history-meta">
                        <strong>{fromUser ? t("settings.archive.user") : assistantName}</strong>
                        <time dateTime={new Date(message.createdAt).toISOString()}>
                          {formatTime(message.createdAt, locale)}
                        </time>
                      </div>
                      <p className="cc-history-text">{message.text}</p>
                      <div className="cc-history-msg-actions">
                        {isConfirming ? (
                          <>
                            <Button
                              variant="danger"
                              size="compact"
                              disabled={isBusy}
                              onClick={() => void handleDeleteMessage(message.id)}
                            >
                              {isDeleting ? t("cc.assistant.history.deleting") : t("settings.archive.delete")}
                            </Button>
                            <Button
                              variant="secondary"
                              size="compact"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              {t("common.cancel")}
                            </Button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="cc-icon-button cc-history-delete"
                            aria-label={t("cc.assistant.history.deleteAria", {
                              time: formatTime(message.createdAt, locale),
                            })}
                            title={t("settings.archive.delete")}
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(message.id)}
                          >
                            <IconTrash size={15} />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </section>
            ))}
          </div>

          {showJumpLatest && (
            <button type="button" className="cc-history-jump" onClick={scrollToLatest}>
              <IconArrowDown size={14} aria-hidden="true" />
              <span>{t("cc.assistant.history.jumpLatest")}</span>
            </button>
          )}
        </div>
      )}

      <p className="cc-history-privacy">
        <IconShieldCheck aria-hidden="true" />
        <span>{t("cc.assistant.history.privacy")}</span>
      </p>

      <ConfirmDialog
        isOpen={showClearConfirm}
        title={t("cc.assistant.history.clearTitle")}
        message={t("cc.assistant.history.clearBody", { name: assistantName })}
        confirmLabel={clearing ? t("cc.assistant.history.clearing") : t("cc.assistant.history.clear")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        danger
        busy={clearing}
        onClose={() => setShowClearConfirm(false)}
        onConfirm={() => void handleClearArchive()}
      />
    </div>
  );
}
