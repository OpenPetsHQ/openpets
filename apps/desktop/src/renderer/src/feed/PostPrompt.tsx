import React from "react";
import { IconPlus } from "@tabler/icons-react";

import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";

/** The bar above posts that starts a new one. */
export function PostPrompt({ avatarUrl, onPost }: { readonly avatarUrl: string | null; readonly onPost: () => void }) {
  const { t } = useI18n();
  const safeAvatar = safeStudioMediaUrl(avatarUrl ?? undefined);
  return (
    <div className="cc-feed-prompt">
      {safeAvatar && <img src={safeAvatar} alt="" className="cc-feed-avatar" />}
      <button type="button" className="cc-feed-prompt-text" onClick={onPost}>
        {t("cc.feed.prompt.text")}
      </button>
      <Button variant="primary" size="compact" icon={<IconPlus size={14} />} onClick={onPost}>
        {t("cc.feed.prompt.post")}
      </Button>
    </div>
  );
}
