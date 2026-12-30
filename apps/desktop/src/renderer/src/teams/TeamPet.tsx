const poses = {
  idle: "teams/biscuit-idle",
  drink: "teams/biscuit-drink",
  breathe: "teams/biscuit-breathe",
  listen: "teams/biscuit-listening",
  comfort: "teams/biscuit-oops",
  celebrate: "teams/biscuit-celebrate",
  talk: "teams/biscuit-speaking",
  mascot: "teams/mascot-greet",
} as const;

export type TeamPetPose = keyof typeof poses;

/**
 * Biscuit, the dog for workplaces, playing one of its own pet animations. The
 * `mascot` pose is another company's character, for showing that pets differ.
 */
export function TeamPet({ pose, className }: {
  readonly pose: TeamPetPose;
  readonly className?: string;
}) {
  return (
    <picture className={className}>
      <source media="(prefers-reduced-motion: reduce)" srcSet={`${poses[pose]}-still.webp`} />
      <img src={`${poses[pose]}.webp`} alt="" width={452} height={430} draggable={false} />
    </picture>
  );
}
