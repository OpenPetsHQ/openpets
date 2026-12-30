import type { StudioChallengeSummary } from "../../../studio/studio-contract.js";
import { useI18n } from "../i18n.js";
import { Select, type SelectOption } from "../shell/page-kit.js";
import { resolveChallengeArt } from "./challenge-art.js";
import { prizeText } from "./ChallengePoster.js";
import { PostPickArt } from "./PostPickArt.js";
import { formatTimeLeft, useMinuteClock } from "./time-left.js";

function ChallengePicture({ challenge }: { readonly challenge: StudioChallengeSummary }) {
  const art = resolveChallengeArt(challenge);
  return (
    <span className={`cc-post-challenge-art ${art.toneClass} is-${art.kind}`}>
      <img src={art.imageUrl} alt="" />
    </span>
  );
}

/** Which running challenge, if any, a new post enters. */
export function PostChallengeSelect({ challenges, selected, disabled, onChange }: {
  readonly challenges: readonly StudioChallengeSummary[];
  readonly selected: StudioChallengeSummary | null;
  readonly disabled: boolean;
  readonly onChange: (slug: string) => void;
}) {
  const { t } = useI18n();
  const nowSeconds = useMinuteClock();

  const options: readonly SelectOption<string>[] = [
    { value: "", label: t("cc.feed.composer.challenge.none") },
    ...challenges.map((challenge) => {
      const status = challenge.myEntry
        ? t("cc.feed.composer.challenge.entered")
        : formatTimeLeft(challenge.endsAt - nowSeconds, t);
      return {
        value: challenge.slug,
        label: challenge.title,
        detail: [status, prizeText(challenge, t)].filter(Boolean).join(" · "),
        picture: <ChallengePicture challenge={challenge} />,
      };
    }),
  ];

  return (
    <Select<string>
      label={t("cc.feed.composer.challenge.label")}
      placeholder={t("cc.feed.composer.challenge.label")}
      icon={
        <PostPickArt isPicked={selected !== null}>
          {(selected ? [selected] : challenges.slice(0, 3)).map((challenge) => (
            <ChallengePicture key={challenge.slug} challenge={challenge} />
          ))}
        </PostPickArt>
      }
      value={selected?.slug ?? null}
      disabled={disabled}
      options={options}
      onChange={onChange}
    />
  );
}
