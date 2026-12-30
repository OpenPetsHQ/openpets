import React, { useCallback, useEffect, useState } from "react";
import { IconArrowUp, IconChevronRight, IconCrownFilled, IconPawFilled } from "@tabler/icons-react";

import {
  STUDIO_LEADERBOARD_IDS,
  type StudioLeaderboard,
  type StudioLeaderboardId,
  type StudioLeaderboardPeriod,
  type StudioLeaderboardPet,
  type StudioLeaderboardPlace,
  type StudioLeaderboardWinner,
} from "../../../studio/studio-contract.js";
import { SpriteFrame, safePetImage, safeStudioMediaUrl } from "../components/PetSprite.js";
import { RowSkeletons } from "../components/ui/Loading.js";
import type { ControlCenterApi } from "../control-center-api.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useI18n } from "../i18n.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { LoadFailed, Segmented } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { describeCreatorBadge } from "./creator-badges.js";
import { BOARD_LOOKS, type LeaderboardView } from "./leaderboard-boards.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import { initialOf } from "./ProfileBanner.js";
import { formatTimeLeft, useMinuteClock } from "./time-left.js";
import "./leaderboard.css";

const PODIUM_RANKS = [1, 2, 3] as const;
const LOADING_ROWS = 6;

const studioSheetLayout = getCatalogPetSpriteLayout(2);

interface OpenHandlers {
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}

/** Who leads on each board, what this week's winners get, and how to get there. */
export function LeaderboardTab({
  api,
  initialView,
  viewerUsername,
  refreshSignal,
  active,
  onOpenCreator,
  onOpenPet,
  onClimb,
}: OpenHandlers & {
  readonly api: ControlCenterApi;
  readonly initialView: LeaderboardView;
  readonly viewerUsername: string | null;
  readonly refreshSignal: number;
  readonly active: boolean;
  /** Does what brings someone up on a board. */
  readonly onClimb: (board: StudioLeaderboardId) => void;
}) {
  const { t } = useI18n();
  const requests = useLatestRequest();
  const [{ board, period }, setView] = useState<LeaderboardView>(initialView);
  /** What was loaded before stays, so going back to a board shows it at once. */
  const [loaded, setLoaded] = useState<Readonly<Record<string, StudioLeaderboard>>>({});
  const [error, setError] = useState<string | null>(null);

  const viewKey = `${board}:${period}`;
  const loadBoard = useCallback(async () => {
    const request = requests.begin();
    setError(null);
    const result = await api.getLeaderboard(board, period);
    if (!requests.isCurrent(request)) return;
    if (result.ok) {
      setLoaded((boards) => ({ ...boards, [viewKey]: result.data }));
    } else {
      setError(result.message);
    }
  }, [api, board, period, requests, viewKey]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard, refreshSignal]);

  const standings = loaded[viewKey];
  useErrorToast(active && standings ? error : null, {
    action: { label: t("common.retry"), onClick: () => void loadBoard() },
  });

  return (
    <div className="cc-leaderboard">
      <div className="cc-boards" role="group" aria-label={t("cc.feed.tab.leaderboard")}>
        {STUDIO_LEADERBOARD_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className="cc-board-choice"
            aria-pressed={id === board}
            onClick={() => setView({ board: id, period: BOARD_LOOKS[id].firstPeriod })}
          >
            <img src={BOARD_LOOKS[id].trophyUrl} alt="" draggable={false} />
            <span>
              <strong>{t(BOARD_LOOKS[id].nameKey)}</strong>
              <small>{t(BOARD_LOOKS[id].introKey)}</small>
            </span>
          </button>
        ))}
      </div>

      {standings ? (
        <>
          <div className="cc-board-top">
            <section className="cc-podium-card">
              <Segmented<StudioLeaderboardPeriod>
                label={t("cc.feed.tab.leaderboard")}
                value={period}
                options={[
                  { value: "week", label: t("cc.feed.leaderboard.week") },
                  { value: "all", label: t("cc.feed.leaderboard.all") },
                ]}
                onChange={(next) => setView({ board, period: next })}
              />
              <ol className="cc-podium">
                {PODIUM_RANKS.map((rank) => (
                  <PodiumPlace
                    key={rank}
                    rank={rank}
                    board={board}
                    place={standings.places[rank - 1] ?? null}
                    onOpenCreator={onOpenCreator}
                    onOpenPet={onOpenPet}
                  />
                ))}
              </ol>
            </section>
            <WeekPrize standings={standings} onOpenCreator={onOpenCreator} />
          </div>
          <YourPlace standings={standings} onClimb={() => onClimb(board)} />
          <OtherPlaces
            standings={standings}
            viewerUsername={viewerUsername}
            onOpenCreator={onOpenCreator}
            onOpenPet={onOpenPet}
          />
        </>
      ) : error ? (
        <LoadFailed message={error} onRetry={() => void loadBoard()} />
      ) : (
        <div className="cc-list">
          <RowSkeletons count={LOADING_ROWS} label={t("cc.feed.loading")} />
        </div>
      )}
    </div>
  );
}

/** One step with the maker's pet on it, or their picture; an empty step waits for someone. */
function PodiumPlace({ rank, board, place, onOpenCreator, onOpenPet }: OpenHandlers & {
  readonly rank: number;
  readonly board: StudioLeaderboardId;
  readonly place: StudioLeaderboardPlace | null;
}) {
  const { t } = useI18n();
  const pet = place?.pets[0];
  return (
    <li className={`cc-podium-place is-place-${rank}`}>
      <div className="cc-podium-figure">
        {pet ? (
          <PetLink pet={{ source: "community", id: pet.id }} className="cc-podium-pet" onOpenPet={onOpenPet}>
            <SpriteFrame
              src={safePetImage(pet.atlasUrl ?? undefined)}
              stillSrc={safeStudioMediaUrl(pet.poseUrl ?? undefined)}
              label={pet.name}
              spriteLayout={studioSheetLayout}
              playing
            />
          </PetLink>
        ) : place ? (
          <PersonPicture person={place} />
        ) : (
          <IconPawFilled className="cc-podium-free" aria-hidden="true" />
        )}
      </div>
      <span className={`cc-podium-step is-rank-${rank}`}>{rank}</span>
      {place ? (
        <button type="button" className="cc-podium-person" onClick={() => onOpenCreator(place.username)}>
          <strong>{place.name}</strong>
          <span>
            <Score board={board} score={place.score} />
            <PlacesWon count={place.climbed} />
          </span>
        </button>
      ) : (
        <p className="cc-podium-person">{t("cc.feed.leaderboard.free")}</p>
      )}
    </li>
  );
}

/** What the first three get when the week ends, and who got it last week. */
function WeekPrize({ standings, onOpenCreator }: {
  readonly standings: StudioLeaderboard;
  readonly onOpenCreator: (username: string) => void;
}) {
  const { t } = useI18n();
  const nowSeconds = useMinuteClock();
  const { trophyUrl, badgeId } = BOARD_LOOKS[standings.board];
  const badge = describeCreatorBadge(badgeId, t);

  return (
    <aside className="cc-week-prize">
      <div className="cc-week-prize-offer">
        <span className="cc-week-prize-art">
          <img src={trophyUrl} alt="" draggable={false} />
          <img src={badge.artUrl} alt={badge.label} title={badge.label} draggable={false} />
        </span>
        <div>
          <h3>{t("cc.feed.leaderboard.prizeTitle")}</h3>
          <p>{t("cc.feed.leaderboard.prizeBody")}</p>
          <span className="cc-week-prize-time">{formatTimeLeft(standings.weekEndsAt - nowSeconds, t)}</span>
        </div>
      </div>
      {standings.lastWinners.length > 0 && (
        <div className="cc-last-winners">
          <h3>{t("cc.feed.leaderboard.lastWeek")}</h3>
          <ol>
            {standings.lastWinners.map((winner) => (
              <li key={winner.username}>
                <button type="button" onClick={() => onOpenCreator(winner.username)}>
                  <span className={`cc-medal is-rank-${winner.rank}`}>{winner.rank}</span>
                  <PersonPicture person={winner} />
                  <strong>{winner.name}</strong>
                  <Score board={standings.board} score={winner.score} />
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </aside>
  );
}

/** The viewer's place with what the next one takes, or how to get a first one. */
function YourPlace({ standings: { board, me, toNext }, onClimb }: {
  readonly standings: StudioLeaderboard;
  readonly onClimb: () => void;
}) {
  const { t } = useI18n();
  const look = BOARD_LOOKS[board];

  let title = t("cc.feed.leaderboard.joinTitle");
  let hint = t(look.joinKey);
  if (me) {
    title = t("cc.feed.leaderboard.yourPlace", { rank: me.rank });
    hint = toNext === null
      ? t("cc.feed.leaderboard.first")
      : t(look.toNextKey, { rank: me.rank - 1, count: formatCompactCount(toNext) });
  }
  return (
    <div className="cc-your-place">
      <IconCrownFilled size={20} aria-hidden="true" />
      <p>
        <strong>{title}</strong>
        <span>{hint}</span>
      </p>
      <button type="button" className="cc-link-button" onClick={onClimb}>
        {t(look.actionKey)}
        <IconChevronRight size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function OtherPlaces({ standings, viewerUsername, onOpenCreator, onOpenPet }: OpenHandlers & {
  readonly standings: StudioLeaderboard;
  readonly viewerUsername: string | null;
}) {
  const { t } = useI18n();
  const others = standings.places.slice(PODIUM_RANKS.length);
  if (others.length === 0) return null;

  return (
    <ol className="cc-places" start={PODIUM_RANKS.length + 1}>
      {others.map((place) => {
        const isViewer = place.username === viewerUsername;
        return (
          <li key={place.username} className={`cc-place-row ${isViewer ? "is-viewer" : ""}`}>
            <button type="button" className="cc-place-open" onClick={() => onOpenCreator(place.username)}>
              <span className="cc-place-rank">{place.rank}</span>
              <PersonPicture person={place} />
              <span className="cc-place-name">
                <strong>{place.name}</strong>
                {isViewer && <span className="cc-place-you">{t("cc.feed.leaderboard.you")}</span>}
                <PlacesWon count={place.climbed} />
              </span>
            </button>
            <span className="cc-place-pictures">
              {standings.board === "collectors"
                ? place.badgeIds.map((badgeId) => <BadgePicture key={badgeId} badgeId={badgeId} />)
                : place.pets.map((pet) => <PetPicture key={pet.id} pet={pet} onOpenPet={onOpenPet} />)}
            </span>
            <Score board={standings.board} score={place.score} />
          </li>
        );
      })}
    </ol>
  );
}

function PersonPicture({ person }: { readonly person: StudioLeaderboardWinner }) {
  const avatarUrl = safeStudioMediaUrl(person.avatarUrl ?? undefined);
  return avatarUrl
    ? <img className="cc-person-picture" src={avatarUrl} alt="" loading="lazy" />
    : <span className="cc-person-picture" aria-hidden="true">{initialOf(person.name)}</span>;
}

function PetPicture({ pet, onOpenPet }: {
  readonly pet: StudioLeaderboardPet;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const poseUrl = safeStudioMediaUrl(pet.poseUrl ?? undefined);
  if (!poseUrl) return null;
  return (
    <PetLink pet={{ source: "community", id: pet.id }} onOpenPet={onOpenPet}>
      <img src={poseUrl} alt={pet.name} title={pet.name} loading="lazy" />
    </PetLink>
  );
}

function BadgePicture({ badgeId }: { readonly badgeId: string }) {
  const { t } = useI18n();
  const { artUrl, label } = describeCreatorBadge(badgeId, t);
  return <img src={artUrl} alt={label} title={label} loading="lazy" />;
}

/** Only places won are shown, never places lost. */
function PlacesWon({ count }: { readonly count: number }) {
  const { t } = useI18n();
  if (count === 0) return null;
  return (
    <span className="cc-places-won" title={t("cc.feed.leaderboard.climbed", { count })}>
      <IconArrowUp size={13} aria-hidden="true" />
      {count}
    </span>
  );
}

/** The number that decides the order. */
function Score({ board, score }: { readonly board: StudioLeaderboardId; readonly score: number }) {
  const { t } = useI18n();
  const { scoreIcon: ScoreIcon, scoreKey } = BOARD_LOOKS[board];
  return (
    <span className={`cc-score is-${board}`} title={t(scoreKey)}>
      <ScoreIcon size={15} aria-hidden="true" />
      {formatCompactCount(score)}
    </span>
  );
}
