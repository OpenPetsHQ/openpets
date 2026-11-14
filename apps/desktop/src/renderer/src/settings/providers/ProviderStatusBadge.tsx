import { useI18n } from "../../i18n.js";
import type { ProviderStatus } from "./types.js";

const STATUS_LABEL_KEY: Record<ProviderStatus["state"], string> = {
  ready: "settings.providers.status.ready",
  "missing-secret": "cc.assistant.providers.status.needsKey",
  disabled: "settings.providers.status.off",
  unsupported: "settings.providers.status.unsupported",
  invalid: "cc.assistant.providers.status.invalid",
};

/** A role's readiness as a small tinted badge: ready, needs a key, off, or broken. */
export function ProviderStatusBadge({ status }: { readonly status: ProviderStatus }) {
  const { t } = useI18n();
  return (
    <span className={`cc-provider-status state-${status.state}`} title={status.message || undefined}>
      <span className="cc-provider-status-dot" aria-hidden="true" />
      {t(STATUS_LABEL_KEY[status.state])}
    </span>
  );
}
