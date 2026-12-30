import { useEffect, useMemo, useRef, useState } from "react";
import {
  IconArrowDown,
  IconMessageCircle,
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
import { ShortcutKeys } from "../ShortcutRecorder.js";
import type {
  ArchivePrimaryPetSummary,
  ConversationArchiveSectionApi,
  ConversationArchiveSectionProps,
  PetAssistantArchivedMessage,
} from "./types.js";

interface HistoryDay {
  readonly start: number;
  readonly messages: PetAssistantArchivedMessage[];
}

function startOfDay(timestamp: number): number {
  return new Date(timestamp).setHours(0, 0, 0, 0);
}

/** Groups messages by day, oldest day first, keeping chronological order inside a day. */
function groupByDay(messages: readonly PetAssistantArchivedMessage[]): readonly HistoryDay[] {
  const ordered = [...messages].sort((a, b) => a.createdAt - b.createdAt);
  const days: HistoryDay[] = [];
  for (const message of ordered) {
    const start = startOfDay(message.createdAt);
    const last = days[days.length - 1];
    if (last && last.start === start) {
      last.messages.push(message);
    } else {
      days.push({ start, messages: [message] });
    }
  }
  return days;
}

/** "Today" and "Yesterday" in the app's language, then a plain date. */
function formatDay(start: number, locale: string): string {
  const daysAgo = Math.round((startOfDay(Date.now()) - start) / 86_400_000);
  if (daysAgo > 1) {
    return new Date(start).toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" });
  }
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-daysAgo, "day");
  return relative.charAt(0).toLocaleUpperCase(locale) + relative.slice(1);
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
  chatButtonShown = false,
  onOpenChatSettings,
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
    try {
      setMessages(await getApi().getConversationHistory());
    } catch (err) {
      reportError(err, "cc.assistant.history.loadFailed");
    } finally {
      setLoading(false);
    }
  }

  // You chat on the desktop pet, so coming back to this window is when there is something new.
  useEffect(() => {
    void loadArchive();
    const reload = () => void loadArchive();
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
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

  const groups = useMemo(() => groupByDay(filteredMessages), [filteredMessages]);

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

        <EmptyHistoryNextStep
          brainReady={brainReady}
          chatShortcut={chatShortcut}
          chatButtonShown={chatButtonShown}
          onSetupBrain={onSetupBrain}
          onOpenChatSettings={onOpenChatSettings}
        />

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
            className="cc-list cc-history-scroll"
            onScroll={handleTranscriptScroll}
          >
            {groups.map((group) => (
              <section key={group.start} className="cc-history-day" aria-label={formatDay(group.start, locale)}>
                <h3 className="cc-history-day-title">{formatDay(group.start, locale)}</h3>
                {group.messages.map((message, index) => (
                  <HistoryMessage
                    key={message.id}
                    message={message}
                    pet={primaryPet ?? null}
                    author={message.role === "user" ? t("settings.archive.user") : assistantName}
                    startsTurn={group.messages[index - 1]?.role !== message.role}
                    time={formatTime(message.createdAt, locale)}
                    confirming={confirmDeleteId === message.id}
                    deleting={deletingId === message.id}
                    disabled={isBusy}
                    onAskDelete={() => setConfirmDeleteId(message.id)}
                    onCancelDelete={() => setConfirmDeleteId(null)}
                    onDelete={() => void handleDeleteMessage(message.id)}
                  />
                ))}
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

/** The one thing to do before a first chat: connect a model, turn on a way to chat, or just start. */
function EmptyHistoryNextStep({ brainReady, chatShortcut, chatButtonShown, onSetupBrain, onOpenChatSettings }: {
  readonly brainReady: boolean;
  readonly chatShortcut: string;
  readonly chatButtonShown: boolean;
  readonly onSetupBrain?: () => void;
  readonly onOpenChatSettings?: () => void;
}) {
  const { t } = useI18n();

  if (!brainReady) {
    return (
      <Button variant="primary" size="compact" onClick={onSetupBrain}>
        {t("cc.assistant.history.setupBrainCta")}
      </Button>
    );
  }
  if (chatButtonShown) {
    return <p className="cc-history-empty-hint">{t("cc.assistant.history.readyClickHint")}</p>;
  }
  if (chatShortcut) {
    return (
      <p className="cc-history-empty-hint">
        {t("cc.assistant.history.readyShortcutHint")} <ShortcutKeys accelerator={chatShortcut} />
      </p>
    );
  }
  return (
    <Button variant="primary" size="compact" onClick={onOpenChatSettings}>
      {t("cc.assistant.history.turnOnChat")}
    </Button>
  );
}

/** One message as a chat bubble: yours on the right, the pet's on the left beside its picture. */
function HistoryMessage({
  message,
  pet,
  author,
  startsTurn,
  time,
  confirming,
  deleting,
  disabled,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  readonly message: PetAssistantArchivedMessage;
  readonly pet: ArchivePrimaryPetSummary | null;
  readonly author: string;
  /** The first message after the other side spoke. */
  readonly startsTurn: boolean;
  readonly time: string;
  readonly confirming: boolean;
  readonly deleting: boolean;
  readonly disabled: boolean;
  readonly onAskDelete: () => void;
  readonly onCancelDelete: () => void;
  readonly onDelete: () => void;
}) {
  const { t } = useI18n();
  const fromUser = message.role === "user";
  const className = [
    "cc-history-message",
    fromUser ? "from-user" : "from-pet",
    startsTurn ? "starts-turn" : "",
  ].filter(Boolean).join(" ");

  return (
    <article className={className} aria-label={author} data-archive-message-id={message.id}>
      {!fromUser && (
        <span className="cc-history-avatar" aria-hidden="true">
          {startsTurn && pet && (
            <PetPreviewCard
              src={pet.spritesheet ?? pet.preview}
              label={pet.name}
              spriteLayout={pet.spriteLayout}
              previewFormat={pet.previewFormat}
              previewWidth={pet.previewWidth}
              previewHeight={pet.previewHeight}
              size="mini"
              playing={false}
            />
          )}
        </span>
      )}
      <p className="cc-history-bubble">{message.text}</p>
      {confirming ? (
        <div className="cc-history-confirm">
          <Button variant="danger" size="compact" disabled={disabled} onClick={onDelete}>
            {deleting ? t("cc.assistant.history.deleting") : t("settings.archive.delete")}
          </Button>
          <Button variant="secondary" size="compact" disabled={disabled} onClick={onCancelDelete}>
            {t("common.cancel")}
          </Button>
        </div>
      ) : (
        <div className="cc-history-meta">
          <time dateTime={new Date(message.createdAt).toISOString()}>{time}</time>
          <button
            type="button"
            className="cc-icon-button cc-history-delete"
            aria-label={t("cc.assistant.history.deleteAria", { time })}
            title={t("settings.archive.delete")}
            disabled={disabled}
            onClick={onAskDelete}
          >
            <IconTrash size={14} />
          </button>
        </div>
      )}
    </article>
  );
}
