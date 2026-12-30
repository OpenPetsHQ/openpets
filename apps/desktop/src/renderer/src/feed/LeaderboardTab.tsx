import React, { useCallback, useEffect, useState } from "react";
import { IconArrowUp, IconChevronRight, IconCrownFilled, IconDownload, IconHeartFilled } from "@tabler/icons-react";

import type {
  StudioMaker,
  StudioMakerPeriod,
  StudioMakerPet,
  StudioMakersBoard,
} from "../../../studio/studio-contract.js";
import { SpriteFrame, safePetImage, safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { RowSkeletons } from "../components/ui/Loading.js";
import type { ControlCenterApi } from "../control-center-api.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useI18n } from "../i18n.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { IllustratedEmpty, LoadFailed, Segmented } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import { postBackdropUrl } from "./post-backdrop.js";
import { initialOf } from "./ProfileBanner.js";
import "./leaderboard.css";

/** This many makers stand on the stage; everyone else is in the list. */
const STAGE_PLACES = 3;
const STAGE_BACKDROP = "meadow";
const LOADING_ROWS = 6;

const studioSheetLayout = getCatalogPetSpriteLayout(2);

/** Pet makers ranked by how often people downloaded their shared pets. */
export function LeaderboardTab({
  api,
  initialPeriod,
  viewerUsername,
  refreshSignal,
  active,
  onOpenCreator,
  onOpenPet,
  onSharePet,
}: {
  readonly api: ControlCenterApi;
  readonly initialPeriod: StudioMakerPeriod;
  readonly viewerUsername: string | null;
  readonly refreshSignal: number;
  readonly active: boolean;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onSharePet: () => void;
}) {
  const { t } = useI18n();
  const requests = useLatestRequest();
  const [period, setPeriod] = useState<StudioMakerPeriod>(initialPeriod);
  const [board, setBoard] = useState<StudioMakersBoard | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadBoard = useCallback(async () => {
    const request = requests.begin();
    setError(null);
    const result = await api.getMakersBoard(period);
    if (!requests.isCurrent(request)) return;
    if (result.ok) {
      setBoard(result.data);
    } else {
      setError(result.message);
    }
  }, [api, period, requests]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard, refreshSignal]);

  // The other period's order must not be shown under this one's name.
  const shownBoard = board?.period === period ? board : null;

  useErrorToast(active && shownBoard ? error : null, {
    action: { label: t("common.retry"), onClick: () => void loadBoard() },
  });

  return (
    <div className="cc-leaderboard">
      <header className="cc-leaderboard-head">
        <div>
          <h2>{t("cc.feed.leaderboard.title")}</h2>
          <p>{t("cc.feed.leaderboard.intro")}</p>
        </div>
        <Segmented<StudioMakerPeriod>
          label={t("cc.feed.tab.leaderboard")}
          value={period}
          options={[
            { value: "week", label: t("cc.feed.leaderboard.week") },
            { value: "all", label: t("cc.feed.leaderboard.all") },
          ]}
          onChange={setPeriod}
        />
      </header>

      {shownBoard ? (
        <Standings
          board={shownBoard}
          viewerUsername={viewerUsername}
          onOpenCreator={onOpenCreator}
          onOpenPet={onOpenPet}
          onSharePet={onSharePet}
        />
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

function Standings({ board, viewerUsername, onOpenCreator, onOpenPet, onSharePet }: {
  readonly board: StudioMakersBoard;
  readonly viewerUsername: string | null;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onSharePet: () => void;
}) {
  const { t } = useI18n();
  const leaders = board.makers.slice(0, STAGE_PLACES);
  const others = board.makers.slice(STAGE_PLACES);

  if (leaders.length === 0) {
    return (
      <IllustratedEmpty
        art="empty-community"
        title={t("cc.feed.leaderboard.joinTitle")}
        body={t("cc.feed.leaderboard.joinBody")}
        actions={<Button onClick={onSharePet}>{t("cc.feed.leaderboard.joinAction")}</Button>}
      />
    );
  }

  return (
    <>
      <section className="cc-leaders">
        <img src={postBackdropUrl(STAGE_BACKDROP) ?? undefined} alt="" draggable={false} />
        <ol>
          {leaders.map((maker) => (
            <LeaderPlace key={maker.username} maker={maker} onOpenCreator={onOpenCreator} onOpenPet={onOpenPet} />
          ))}
        </ol>
      </section>

      <YourPlace board={board} onSharePet={onSharePet} />

      {others.length > 0 && (
        <ol className="cc-makers" start={STAGE_PLACES + 1}>
          {others.map((maker) => (
            <MakerRow
              key={maker.username}
              maker={maker}
              isViewer={maker.username === viewerUsername}
              onOpenCreator={onOpenCreator}
              onOpenPet={onOpenPet}
            />
          ))}
        </ol>
      )}
    </>
  );
}

/** One of the first three: their most wanted pet on the stage, and who made it below. */
function LeaderPlace({ maker, onOpenCreator, onOpenPet }: {
  readonly maker: StudioMaker;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const pet = maker.pets[0];
  return (
    <li className={`cc-leader is-place-${maker.rank}`}>
      <div className="cc-leader-stage">
        {pet && (
          <PetLink pet={{ source: "community", id: pet.id }} className="cc-leader-pet" onOpenPet={onOpenPet}>
            <SpriteFrame
              src={safePetImage(pet.atlasUrl ?? undefined)}
              stillSrc={safeStudioMediaUrl(pet.poseUrl ?? undefined)}
              label={pet.name}
              spriteLayout={studioSheetLayout}
              playing
            />
          </PetLink>
        )}
      </div>
      <button type="button" className="cc-leader-maker" onClick={() => onOpenCreator(maker.username)}>
        <span className={`cc-place is-rank-${maker.rank}`}>{maker.rank}</span>
        <strong>{maker.name}</strong>
        <MakerNumbers maker={maker} />
        <PlacesWon count={maker.climbed} />
      </button>
    </li>
  );
}

function MakerRow({ maker, isViewer, onOpenCreator, onOpenPet }: {
  readonly maker: StudioMaker;
  readonly isViewer: boolean;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const { t } = useI18n();
  return (
    <li className={`cc-maker-row ${isViewer ? "is-viewer" : ""}`}>
      <button type="button" className="cc-maker-open" onClick={() => onOpenCreator(maker.username)}>
        <span className="cc-place">{maker.rank}</span>
        <MakerPicture maker={maker} />
        <span className="cc-maker-name">
          <strong>{maker.name}</strong>
          {isViewer && <span className="cc-maker-you">{t("cc.feed.leaderboard.you")}</span>}
          <PlacesWon count={maker.climbed} />
        </span>
      </button>
      <span className="cc-maker-pets">
        {maker.pets.map((pet) => <MakerPetPicture key={pet.id} pet={pet} onOpenPet={onOpenPet} />)}
      </span>
      <MakerNumbers maker={maker} />
    </li>
  );
}

function MakerPicture({ maker }: { readonly maker: StudioMaker }) {
  const avatarUrl = safeStudioMediaUrl(maker.avatarUrl ?? undefined);
  return avatarUrl
    ? <img className="cc-maker-avatar" src={avatarUrl} alt="" loading="lazy" />
    : <span className="cc-maker-avatar" aria-hidden="true">{initialOf(maker.name)}</span>;
}

function MakerPetPicture({ pet, onOpenPet }: {
  readonly pet: StudioMakerPet;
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

/** Only places won are shown, never places lost. */
function PlacesWon({ count }: { readonly count: number }) {
  const { t } = useI18n();
  if (count === 0) return null;
  return (
    <span className="cc-maker-climbed" title={t("cc.feed.leaderboard.climbed", { count })}>
      <IconArrowUp size={13} aria-hidden="true" />
      {count}
    </span>
  );
}

/** Downloads decide the order, so they stand out. */
function MakerNumbers({ maker }: { readonly maker: StudioMaker }) {
  const { t } = useI18n();
  return (
    <span className="cc-maker-numbers">
      <span className="cc-maker-hearts" title={t("cc.feed.profile.statHearts")}>
        <IconHeartFilled size={13} aria-hidden="true" />
        {formatCompactCount(maker.hearts)}
      </span>
      <span className="cc-maker-downloads" title={t("cc.pet.about.statsDownloads")}>
        <IconDownload size={15} aria-hidden="true" />
        {formatCompactCount(maker.downloads)}
      </span>
    </span>
  );
}

/** The viewer's place with what the next one takes, or how to get a first one. */
function YourPlace({ board, onSharePet }: {
  readonly board: StudioMakersBoard;
  readonly onSharePet: () => void;
}) {
  const { t } = useI18n();
  const { me, toNext } = board;

  if (!me) {
    return (
      <div className="cc-your-place">
        <IconCrownFilled size={20} aria-hidden="true" />
        <p>
          <strong>{t("cc.feed.leaderboard.joinTitle")}</strong>
          <span>{t("cc.feed.leaderboard.joinBody")}</span>
        </p>
        <button type="button" className="cc-link-button" onClick={onSharePet}>
          {t("cc.feed.leaderboard.joinAction")}
          <IconChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="cc-your-place">
      <IconCrownFilled size={20} aria-hidden="true" />
      <p>
        <strong>{t("cc.feed.leaderboard.yourPlace", { rank: me.rank })}</strong>
        <span>
          {toNext === null
            ? t("cc.feed.leaderboard.first")
            : t("cc.feed.leaderboard.toNext", { rank: me.rank - 1, count: formatCompactCount(toNext) })}
        </span>
      </p>
    </div>
  );
}
