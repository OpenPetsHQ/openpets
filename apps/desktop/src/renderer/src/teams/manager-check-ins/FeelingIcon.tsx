import {
  IconHelpCircle,
  IconMoodConfuzed,
  IconMoodEmpty,
  IconMoodSad,
  IconMoodSmile,
} from "@tabler/icons-react";

import type { ManagerCheckInFeelingCode } from "../teams-types.js";

const feelingIcons = {
  good: IconMoodSmile,
  steady: IconMoodEmpty,
  stretched: IconMoodConfuzed,
  struggling: IconMoodSad,
  need_support: IconHelpCircle,
} satisfies Record<ManagerCheckInFeelingCode, typeof IconMoodSmile>;

export function FeelingIcon({ code, size = 14 }: {
  readonly code: ManagerCheckInFeelingCode;
  readonly size?: number;
}) {
  const Icon = feelingIcons[code];
  return <Icon size={size} aria-hidden="true" />;
}
