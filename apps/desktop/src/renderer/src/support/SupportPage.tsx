import React, { useLayoutEffect, useRef } from "react";
import { IconBug, IconChevronLeft, IconChevronRight, IconCoins, IconMessage, IconPaw, IconSend, type Icon } from "@tabler/icons-react";

import openPetsAvatarUrl from "../../../../assets/openpets-avatar.webp";
import {
  describeSupportDetails,
  needsSupportDetails,
  splitSupportDetails,
  supportTextLimit,
  supportTopics,
  withSupportDetails,
  type SupportMessage,
  type SupportTopic,
} from "../../../support/support-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, LoadFailed, PageHeader, PageNotice, Select } from "../shell/page-kit.js";
import type { SupportState } from "./use-support.js";
import "./support-page.css";

const snailMailUrl = "https://openpets.dev/pets/snail-mail-openpets/";

const topicLooks: Readonly<Record<SupportTopic, {
  readonly icon: Icon;
  readonly labelKey: string;
  readonly placeholderKey: string;
}>> = {
  credits: {
    icon: IconCoins,
    labelKey: "cc.support.topic.credits",
    placeholderKey: "cc.support.placeholder.credits",
  },
  pet: { icon: IconPaw, labelKey: "cc.support.topic.pet", placeholderKey: "cc.support.placeholder.pet" },
  broken: { icon: IconBug, labelKey: "cc.support.topic.broken", placeholderKey: "cc.support.placeholder.broken" },
  other: { icon: IconMessage, labelKey: "cc.support.topic.other", placeholderKey: "cc.support.placeholder" },
};

interface SupportPet {
  readonly id: string;
  readonly name: string;
}

/** Help & support: a private conversation with the OpenPets team, the same one as on the website. */
export function SupportPage({ support, sessionLoaded, signedIn, pets, backLabel, onBack, onSignIn, onOpenFeedback }: {
  readonly support: SupportState;
  readonly sessionLoaded: boolean;
  readonly signedIn: boolean;
  /** Pets made in Studio, which a message can be about. */
  readonly pets: readonly SupportPet[];
  /** Null when no page led here. */
  readonly backLabel: string | null;
  readonly onBack: () => void;
  readonly onSignIn: () => void;
  readonly onOpenFeedback: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  useEscapeBack(onBack, { disabled: backLabel === null });

  function renderConversation(): React.ReactNode {
    if (sessionLoaded && !signedIn) {
      return (
        <IllustratedEmpty
          art="empty-feedback"
          title={t("cc.support.signInTitle")}
          body={t("cc.support.signInBody")}
          actions={<Button variant="primary" onClick={onSignIn}>{t("cc.account.signIn")}</Button>}
        />
      );
    }
    if (support.conversation === null) {
      return support.loadError
        ? <LoadFailed message={support.loadError} onRetry={support.reload} />
        : <div className="cc-page-loading"><PawTrail /></div>;
    }
    return (
      <section className="cc-support-chat">
        <Greeting />
        {support.conversation.messages.length > 0 && <Transcript messages={support.conversation.messages} />}
        <Composer
          support={support}
          messages={support.conversation.messages}
          appLabel={support.conversation.appLabel}
          pets={pets}
        />
      </section>
    );
  }

  return (
    <div className="cc-page cc-support-page">
      {backLabel !== null && (
        <button type="button" className="cc-back" onClick={onBack}>
          <IconChevronLeft aria-hidden="true" />
          {backLabel}
        </button>
      )}
      <PageHeader title={t("cc.support.title")} description={t("cc.support.subtitle")} />
      {renderConversation()}
      <p className="cc-support-ideas">
        <strong>{t("cc.support.feedback.title")}</strong>
        <span>{t("cc.support.feedback.body")}</span>
        <button type="button" className="cc-link-button" onClick={onOpenFeedback}>
          {t("cc.support.feedback.action")}
          <IconChevronRight size={14} aria-hidden="true" />
        </button>
      </p>
    </div>
  );
}

/** Snail Mail at the top of the conversation: who reads this, and how the answer comes back. */
function Greeting() {
  const { t } = useI18n();
  return (
    <header className="cc-support-greeting" data-pet-tone="mint">
      <span className="cc-support-snail" aria-hidden="true">
        <SpriteFrame
          src={`${snailMailUrl}spritesheet.webp`}
          stillSrc={`${snailMailUrl}thumb.webp`}
          label="Snail Mail"
          state="wave"
          size="thumb"
          playing
        />
      </span>
      <div>
        <h2>{t("cc.support.greeting")}</h2>
        <p>{t("cc.support.intro")} {t("cc.support.replyNote")}</p>
      </div>
    </header>
  );
}

function Transcript({ messages }: { readonly messages: readonly SupportMessage[] }) {
  const { t, locale } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const newestId = messages.at(-1)?.id;
  const timeFormat = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [newestId]);

  return (
    <div ref={scrollRef} className="cc-support-scroll" role="log" aria-label={t("cc.support.title")}>
      {messages.map((message) => {
        const { text, details } = splitSupportDetails(message.body);
        const fromTeam = message.author === "team";
        const time = timeFormat.format(message.createdAt * 1000);
        return (
          <div key={message.id} className={`cc-support-message ${fromTeam ? "from-team" : "from-user"}`}>
            {fromTeam && <img className="cc-support-avatar" src={openPetsAvatarUrl} alt="" />}
            <div className="cc-support-turn">
              <div className="cc-support-bubble"><p>{text}</p></div>
              {details && <small>{details}</small>}
              <small>{fromTeam ? `${t("cc.support.team")} · ${time}` : time}</small>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Composer({ support, messages, appLabel, pets }: {
  readonly support: SupportState;
  readonly messages: readonly SupportMessage[];
  readonly appLabel: string;
  readonly pets: readonly SupportPet[];
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { context, draft, sending } = support;
  const text = draft.trim();
  const pet = context.topic === "pet" ? pets.find((item) => item.id === context.projectId) ?? null : null;
  const known = { topic: context.topic, pet, page: context.page, appLabel };
  const details = needsSupportDetails(known, messages) ? describeSupportDetails(known) : null;
  const isFirstMessage = messages.length === 0;

  function pickTopic(topic: SupportTopic): void {
    support.setContext({ ...context, topic });
    inputRef.current?.focus();
  }

  function submit(): void {
    if (text && !sending) void support.send(withSupportDetails(text, details));
  }

  return (
    <form
      className="cc-support-composer"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {isFirstMessage && (
        <fieldset className="cc-support-topics">
          <legend>{t("cc.support.topicsLabel")}</legend>
          {supportTopics.map((topic) => {
            const { icon: TopicIcon, labelKey } = topicLooks[topic];
            return (
              <button
                key={topic}
                type="button"
                className="cc-support-topic"
                aria-pressed={context.topic === topic}
                onClick={() => pickTopic(topic)}
              >
                <TopicIcon size={20} aria-hidden="true" />
                {t(labelKey)}
              </button>
            );
          })}
        </fieldset>
      )}

      <div className="cc-support-box">
        <textarea
          ref={inputRef}
          rows={3}
          maxLength={supportTextLimit}
          aria-label={t("cc.support.placeholder")}
          placeholder={t(context.topic ? topicLooks[context.topic].placeholderKey : "cc.support.placeholder")}
          value={draft}
          onChange={(event) => support.setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <div className="cc-support-box-actions">
          {!isFirstMessage && (
            <Select<SupportTopic>
              label={t("cc.support.topicsLabel")}
              placeholder={t("cc.support.topicsLabel")}
              value={context.topic}
              options={supportTopics.map((topic) => ({ value: topic, label: t(topicLooks[topic].labelKey) }))}
              onChange={pickTopic}
            />
          )}
          {context.topic === "pet" && pets.length > 0 && (
            <Select<string>
              label={t("cc.support.petLabel")}
              placeholder={t("cc.support.petLabel")}
              value={pet?.id ?? null}
              options={pets.map((item) => ({ value: item.id, label: item.name }))}
              onChange={(projectId) => support.setContext({ ...context, projectId })}
            />
          )}
          <Button type="submit" icon={<IconSend />} disabled={!text || sending}>
            {t("cc.support.send")}
          </Button>
        </div>
      </div>

      {support.sendError && <PageNotice tone="error">{support.sendError}</PageNotice>}

      {details && <small className="cc-support-details">{t("cc.support.sentAlong", { details })}</small>}
    </form>
  );
}
