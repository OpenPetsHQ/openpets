import React, { useEffect, useState } from "react";
import { IconCheck, IconCopy, IconHeartFilled } from "@tabler/icons-react";

import remixedArt from "../../../../assets/badges/remixed.webp";
import playdateArt from "../../../../assets/badges/playdate.webp";
import heartArt from "../../../../assets/badges/hearts-100.webp";
import pluginArt from "../../../../assets/challenge-trophies/hackathon.webp";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import { inviteLink, type EarnInvite, type EarnSnapshot } from "../../../studio/earn-contract.js";
import { pickFeaturedActiveChallenge } from "../../../studio/feed-timeline.js";
import type { StudioChallengeSummary } from "../../../studio/studio-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { resolveChallengeArt } from "../feed/challenge-art.js";
import { formatTimeLeft, useMinuteClock } from "../feed/time-left.js";
import { useCopyFeedback } from "../hooks/useCopyFeedback.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { petTone } from "../pets/pet-tone.js";
import { LoadFailed } from "../shell/page-kit.js";
import { showToast } from "../shell/toasts.js";
import { studioArtUrl } from "./studio-art.js";
import { mostLovedStudioPet } from "./studio-project-state.js";
import type { EarnState } from "./use-earn.js";
import "./earn-credits.css";

/** Every way to get credits without paying, each with where to go and how far along the user is. */
export function EarnCredits({
  api,
  state,
  projects,
  onOpenStudio,
  onOpenChallenge,
  onOpenChallenges,
  onBuildPlugin,
}: {
  readonly api: ControlCenterApi;
  readonly state: EarnState;
  readonly projects: readonly StudioProjectSummary[];
  readonly onOpenStudio: () => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenChallenges: () => void;
  readonly onBuildPlugin: () => void;
}) {
  const { t } = useI18n();
  const { earn, error } = state;

  function renderWays(): React.ReactNode {
    if (!earn) {
      return error
        ? <LoadFailed message={error} onRetry={state.reload} />
        : <PawTrail label={t("cc.credits.buy.loading")} />;
    }
    return (
      <ul className="cc-earn-ways">
        <InviteWay invite={earn.invite} />
        <PopularPetWay earn={earn} pet={mostLovedStudioPet(projects)} onOpenStudio={onOpenStudio} />
        <ChallengeWay api={api} onOpenChallenge={onOpenChallenge} onOpenChallenges={onOpenChallenges} />
        {earn.pluginCredits !== null && (
          <EarnWay
            picture={<img src={pluginArt} alt="" loading="lazy" draggable={false} />}
            tone="mint"
            title={t("cc.credits.earn.plugin.title")}
            reward={earn.pluginCredits}
            body={t("cc.credits.earn.plugin.body")}
          >
            <Button variant="secondary" size="compact" onClick={onBuildPlugin}>
              {t("cc.credits.earn.plugin.action")}
            </Button>
          </EarnWay>
        )}
      </ul>
    );
  }

  return (
    <section className="cc-credits-section">
      <div className="cc-credits-section-head">
        <h2>{t("cc.credits.earn.title")}</h2>
        {earn !== null && earn.earned > 0 && <p>{t("cc.credits.earn.soFar", { count: earn.earned })}</p>}
      </div>
      {renderWays()}
    </section>
  );
}

function EarnWay({ picture, tone, title, reward, body, wide, children }: {
  readonly picture: React.ReactNode;
  readonly tone: string;
  readonly title: string;
  readonly reward?: number;
  readonly body: string;
  readonly wide?: boolean;
  readonly children: React.ReactNode;
}) {
  return (
    <li className={`cc-earn-way ${wide ? "is-wide" : ""}`}>
      <span className="cc-earn-art" data-pet-tone={tone}>{picture}</span>
      <div className="cc-earn-copy">
        <div className="cc-earn-title">
          <h3>{title}</h3>
          {reward !== undefined && <EarnReward credits={reward} />}
        </div>
        <p>{body}</p>
        {children}
      </div>
    </li>
  );
}

function EarnReward({ credits }: { readonly credits: number }) {
  const { t } = useI18n();
  return (
    <span className="cc-earn-reward" role="img" aria-label={t("cc.feed.challenges.bonusCredits", { count: credits })}>
      <img src={studioArtUrl("coin.webp")} alt="" width={14} height={14} draggable={false} />
      +{credits}
    </span>
  );
}

function InviteWay({ invite }: { readonly invite: EarnInvite }) {
  const { t } = useI18n();
  const { copied, copy } = useCopyFeedback();
  const link = inviteLink(invite.code);

  async function copyLink(): Promise<void> {
    if (!await copy(link)) {
      showToast(t("cc.aiSetup.clipboardFallback"), { tone: "error" });
    }
  }

  return (
    <EarnWay
      wide
      picture={<img src={playdateArt} alt="" loading="lazy" draggable={false} />}
      tone="sky"
      title={t("cc.credits.earn.invite.title")}
      reward={invite.credits}
      body={t("cc.credits.earn.invite.body", { count: invite.credits })}
    >
      <div className="cc-copy-field">
        <input
          className="cc-input"
          readOnly
          value={link}
          aria-label={t("cc.credits.earn.invite.link")}
          onFocus={(event) => event.target.select()}
        />
        <Button
          variant="secondary"
          icon={copied ? <IconCheck size={15} aria-hidden="true" /> : <IconCopy size={15} aria-hidden="true" />}
          onClick={() => void copyLink()}
        >
          {copied ? t("cc.aiSetup.copied") : t("cc.credits.earn.invite.copy")}
        </Button>
      </div>
      {invite.joined > 0 && (
        <p className="cc-earn-note">
          {t("cc.credits.earn.invite.stats", { joined: invite.joined, bought: invite.bought })}
        </p>
      )}
    </EarnWay>
  );
}

function PopularPetWay({ earn, pet, onOpenStudio }: {
  readonly earn: EarnSnapshot;
  /** The user's shared pet with the most hearts. */
  readonly pet: StudioProjectSummary | null;
  readonly onOpenStudio: () => void;
}) {
  const { t } = useI18n();
  const { bestHearts, firstShare, heartMilestones, remixCredits } = earn;
  const next = heartMilestones.find((milestone) => bestHearts < milestone.hearts);

  return (
    <EarnWay
      wide
      picture={pet?.atlasUrl
        ? <SpriteFrame src={pet.atlasUrl} label={pet.name} spriteLayout={catalogV2SpriteLayout} size="thumb" />
        : <img src={heartArt} alt="" loading="lazy" draggable={false} />}
      tone={pet ? petTone(pet) : "rose"}
      title={t("cc.credits.earn.pets.title")}
      body={t("cc.credits.earn.pets.body")}
    >
      <ol className="cc-earn-steps">
        {firstShare && (
          <EarnStep
            label={t("cc.credits.earn.pets.firstShare")}
            credits={firstShare.credits}
            progress={firstShare.claimed ? 1 : 0}
          />
        )}
        {heartMilestones.map(({ hearts, credits }) => (
          <EarnStep
            key={hearts}
            label={(
              <span role="img" aria-label={t("cc.credits.earn.pets.hearts", { count: hearts })}>
                <IconHeartFilled size={13} aria-hidden="true" />
                {hearts}
              </span>
            )}
            credits={credits}
            progress={Math.min(1, bestHearts / hearts)}
          />
        ))}
      </ol>
      {remixCredits > 0 && (
        <p className="cc-earn-remix">
          <img src={remixedArt} alt="" width={22} height={22} draggable={false} />
          {t("cc.credits.earn.pets.remix", { count: remixCredits })}
        </p>
      )}
      <div className="cc-earn-foot">
        <p className="cc-earn-note">
          {pet && next
            ? t("cc.credits.earn.pets.progress", { name: pet.name, count: bestHearts, next: next.hearts })
            : t("cc.credits.earn.pets.note")}
        </p>
        <Button variant="secondary" size="compact" onClick={onOpenStudio}>
          {t("cc.credits.earn.pets.action")}
        </Button>
      </div>
    </EarnWay>
  );
}

/** One reward on the way: a bar that fills up, what it takes, and what it pays. */
function EarnStep({ label, credits, progress }: {
  readonly label: React.ReactNode;
  readonly credits: number;
  /** From 0 to 1. */
  readonly progress: number;
}) {
  return (
    <li className={progress >= 1 ? "is-done" : undefined}>
      <span className="cc-earn-bar" aria-hidden="true">
        <span style={{ width: `${progress * 100}%` }} />
      </span>
      <span className="cc-earn-step-label">
        {label}
        {progress >= 1 && <IconCheck size={14} aria-hidden="true" />}
      </span>
      <EarnReward credits={credits} />
    </li>
  );
}

function ChallengeWay({ api, onOpenChallenge, onOpenChallenges }: {
  readonly api: ControlCenterApi;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenChallenges: () => void;
}) {
  const { t } = useI18n();
  const nowSeconds = useMinuteClock();
  const challenge = usePaidChallenge(api);
  const art = resolveChallengeArt(challenge ?? { slug: "" });

  return (
    <EarnWay
      picture={(
        <img
          className={art.kind === "picture" ? "is-picture" : undefined}
          src={art.imageUrl}
          alt=""
          loading="lazy"
          draggable={false}
        />
      )}
      tone="lilac"
      title={t("cc.credits.earn.challenge.title")}
      reward={challenge?.prizeCredits}
      body={challenge
        ? `${challenge.title} · ${formatTimeLeft(challenge.endsAt - nowSeconds, t)}`
        : t("cc.credits.earn.challenge.body")}
    >
      <Button
        variant="secondary"
        size="compact"
        onClick={challenge ? () => onOpenChallenge(challenge.slug) : onOpenChallenges}
      >
        {challenge ? t("cc.credits.earn.challenge.open") : t("cc.credits.earn.challenge.browse")}
      </Button>
    </EarnWay>
  );
}

/** The running challenge that pays credits, if there is one. */
function usePaidChallenge(api: ControlCenterApi): StudioChallengeSummary | null {
  const [challenge, setChallenge] = useState<StudioChallengeSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api.getFeedChallenges({ surface: "community" }).then((result) => {
      // Without an answer the card still leads to all challenges.
      if (cancelled || !result.ok) return;
      setChallenge(pickFeaturedActiveChallenge(result.data.active.filter((item) => item.prizeCredits > 0)));
    });
    return () => {
      cancelled = true;
    };
  }, [api]);

  return challenge;
}
