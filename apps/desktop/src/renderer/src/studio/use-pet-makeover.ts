import { useCallback, useState } from "react";

import type { GlobalStudioSession } from "../hooks/useGlobalStudioSession.js";
import { useI18n } from "../i18n.js";
import type { PetMakeoverRequest } from "./pet-makeover.js";

/** The new outfit or remix the user is filling in, asked for from any page that shows a pet. */
export function usePetMakeover({ signedIn, openSignIn }: Pick<GlobalStudioSession, "signedIn" | "openSignIn">) {
  const { t } = useI18n();
  const [request, setRequest] = useState<PetMakeoverRequest | null>(null);

  const open = useCallback((next: PetMakeoverRequest) => {
    if (signedIn) {
      setRequest(next);
      return;
    }
    openSignIn(t("cc.makeover.signIn"), () => setRequest(next));
  }, [signedIn, openSignIn, t]);

  const close = useCallback(() => setRequest(null), []);

  return { request: signedIn ? request : null, open, close };
}
