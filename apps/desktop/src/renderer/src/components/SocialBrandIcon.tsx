import React from "react";
import {
  IconBrandDiscord,
  IconBrandGithub,
  IconBrandInstagram,
  IconBrandTiktok,
  IconBrandX,
} from "@tabler/icons-react";

import type { OpenPetsSocialId } from "../../../shared/social-links.js";

export function SocialBrandIcon({ id, size = 16 }: {
  readonly id: OpenPetsSocialId;
  readonly size?: number;
}): React.ReactElement {
  switch (id) {
    case "discord":
      return <IconBrandDiscord size={size} aria-hidden="true" />;
    case "x":
      return <IconBrandX size={size} aria-hidden="true" />;
    case "instagram":
      return <IconBrandInstagram size={size} aria-hidden="true" />;
    case "tiktok":
      return <IconBrandTiktok size={size} aria-hidden="true" />;
    case "github":
      return <IconBrandGithub size={size} aria-hidden="true" />;
  }
}
