import { useEffect, useMemo, useState } from "react";
import { IconRefresh, IconSearch, IconShieldCheck, IconTrash, IconX } from "@tabler/icons-react";

import { AccessibleDialog } from "../../components/ui/AccessibleDialog.js";
import { Button } from "../../components/ui/Button.js";
import { useI18n } from "../../i18n.js";
import { IllustratedEmpty } from "../../shell/page-kit.js";
import type {
  ConversationArchiveSectionApi,
  ConversationArchiveSectionProps,
  PetAssistantArchivedMessage,
} from "./types.js";

/** Groups messages under a day heading, oldest day first, keeping archive order inside a day. */
function groupByDay(messages: readonly PetAssistantArchivedMessage[], locale: string): Array<{ readonly day: string; readonly messages: PetAssistantArchivedMessage[] }> {
  const groups: Array<{ day: string; messages: PetAssistantArchivedMessage[] }> = [];
  for (const message of messages) {
    const day = new Date(message.createdAt).toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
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
 * delete single messages, or clear everything after a confirmation.
 */
export function ConversationArchiveSection({
  petName,
  busy: externalBusy,
  setMessage: externalSetMessage,
  setError: externalSetError,
  api: injectedApi,
}: ConversationArchiveSectionProps) {
  const { t, locale } = useI18n();
  const [messages, setMessages] = useState<readonly PetAssistantArchivedMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearing, setClearing] = useState(false);

  const getApi = (): ConversationArchiveSectionApi => {
    if (injectedApi) return injectedApi;
    return (window as unknown as { openPetsControlCenter: ConversationArchiveSectionApi }).openPetsControlCenter;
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

  async function handleDeleteMessage(id: string) {
    if (deletingId || clearing) return;
    setDeletingId(id);
    try {
      const result = await getApi().deleteConversationHistoryMessage(id);
      if (!result.deleted) {
        externalSetError?.(t("cc.assistant.history.deleteFailed"));
        return;
      }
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

  const filteredMessages = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return messages;
    return messages.filter((message) => message.text.toLowerCase().includes(query));
  }, [messages, searchQuery]);

  const groups = useMemo(() => groupByDay(filteredMessages, locale), [filteredMessages, locale]);
  const isBusy = Boolean(externalBusy) || loading || clearing || Boolean(deletingId);
  const assistantName = petName ?? t("settings.archive.assistant");
  const countLabel = filteredMessages.length === messages.length
    ? t("cc.assistant.history.count", { count: messages.length })
    : t("cc.assistant.history.countFiltered", { count: filteredMessages.length, total: messages.length });

  if (!loading && messages.length === 0) {
    return (
      <div className="cc-stack">
        <IllustratedEmpty
          art="assistant"
          title={t("cc.assistant.history.emptyTitle")}
          body={t("cc.assistant.history.emptyBody")}
        />
        <p className="cc-history-privacy">
          <IconShieldCheck aria-hidden="true" />
          {t("cc.assistant.history.privacy")}
        </p>
      </div>
    );
  }

  return (
    <div className="cc-stack">
      <div className="cc-history-toolbar">
        <label className="cc-search">
          <IconSearch aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            placeholder={t("cc.assistant.history.search")}
            aria-label={t("cc.assistant.history.search")}
            disabled={loading}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>
        <span className="cc-muted">{countLabel}</span>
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
        <div className="cc-list cc-history-loading" aria-busy="true">
          <span className="cc-muted">{t("cc.assistant.history.loading")}</span>
        </div>
      ) : filteredMessages.length === 0 ? (
        <div className="cc-empty">
          <strong>{t("cc.assistant.history.noMatchTitle")}</strong>
          <span>{t("cc.assistant.history.noMatchBody")}</span>
        </div>
      ) : (
        <div className="cc-list cc-history">
          {groups.map((group) => (
            <section key={group.day} className="cc-history-day" aria-label={group.day}>
              <h3 className="cc-history-day-title">{group.day}</h3>
              {group.messages.map((message) => {
                const fromUser = message.role === "user";
                return (
                  <article
                    key={message.id}
                    className={`cc-history-message ${fromUser ? "from-user" : "from-pet"}`}
                    data-archive-message-id={message.id}
                  >
                    <div className="cc-history-meta">
                      <strong>{fromUser ? t("settings.archive.user") : assistantName}</strong>
                      <time dateTime={new Date(message.createdAt).toISOString()}>{formatTime(message.createdAt, locale)}</time>
                    </div>
                    <p className="cc-history-text">{message.text}</p>
                    <button
                      type="button"
                      className="cc-icon-button cc-history-delete"
                      aria-label={t("cc.assistant.history.deleteAria", { time: formatTime(message.createdAt, locale) })}
                      title={t("settings.archive.delete")}
                      disabled={isBusy}
                      onClick={() => void handleDeleteMessage(message.id)}
                    >
                      <IconTrash />
                    </button>
                  </article>
                );
              })}
            </section>
          ))}
        </div>
      )}

      <p className="cc-history-privacy">
        <IconShieldCheck aria-hidden="true" />
        {t("cc.assistant.history.privacy")}
      </p>

      <AccessibleDialog
        isOpen={showClearConfirm}
        onClose={() => {
          if (!clearing) setShowClearConfirm(false);
        }}
        titleId="archive-clear-title"
        className="cc-dialog w-full max-w-md"
      >
        <div className="cc-dialog-head">
          <h2 id="archive-clear-title">{t("cc.assistant.history.clearTitle")}</h2>
          <span className="cc-spacer" />
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("common.close")}
            disabled={clearing}
            onClick={() => setShowClearConfirm(false)}
          >
            <IconX />
          </button>
        </div>
        <p className="cc-body cc-history-dialog-body">{t("cc.assistant.history.clearBody", { name: assistantName })}</p>
        <div className="cc-history-dialog-actions">
          <Button variant="secondary" disabled={clearing} onClick={() => setShowClearConfirm(false)}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" disabled={clearing} onClick={() => void handleClearArchive()}>
            {clearing ? t("cc.assistant.history.clearing") : t("cc.assistant.history.clear")}
          </Button>
        </div>
      </AccessibleDialog>
    </div>
  );
}
