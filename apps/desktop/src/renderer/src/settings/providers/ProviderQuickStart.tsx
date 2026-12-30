import { IconShieldCheck } from "@tabler/icons-react";

import { useI18n } from "../../i18n.js";

const quickStartProviders = [
  {
    presetId: "openai",
    name: "OpenAI",
    subtitleKey: "cc.assistant.providers.quickStart.openai",
    logo: "provider-logos/openai.svg",
    monochrome: true,
  },
  {
    presetId: "anthropic",
    name: "Anthropic",
    subtitleKey: "cc.assistant.providers.quickStart.anthropic",
    logo: "provider-logos/anthropic.svg",
    monochrome: false,
  },
  {
    presetId: "openrouter",
    name: "OpenRouter",
    subtitleKey: "cc.assistant.providers.quickStart.openrouter",
    logo: "provider-logos/openrouter.svg",
    monochrome: true,
  },
  {
    presetId: "ollama",
    name: "Ollama",
    subtitleKey: "cc.assistant.providers.quickStart.ollama",
    logo: "provider-logos/ollama.svg",
    monochrome: true,
  },
] as const;

/** First setup: pick a service and its form opens filled in. Without a preset, the form shows every service. */
export function ProviderQuickStart({ disabled = false, onPick }: {
  readonly disabled?: boolean;
  readonly onPick: (presetId?: string) => void;
}) {
  const { t } = useI18n();

  return (
    <section className="cc-provider-quickstart">
      <header>
        <h2>{t("cc.assistant.setup.title")}</h2>
        <p>{t("cc.assistant.setup.body")}</p>
      </header>
      <div className="cc-provider-quickstart-grid">
        {quickStartProviders.map((provider) => (
          <button
            key={provider.presetId}
            type="button"
            className="cc-provider-quickstart-tile"
            disabled={disabled}
            onClick={() => onPick(provider.presetId)}
          >
            <span className="cc-provider-logo" aria-hidden="true">
              <img
                src={provider.logo}
                alt=""
                className={provider.monochrome ? "is-mono" : ""}
                draggable={false}
              />
            </span>
            <span className="cc-provider-quickstart-copy">
              <strong>{provider.name}</strong>
              <small>{t(provider.subtitleKey)}</small>
            </span>
          </button>
        ))}
      </div>
      <footer>
        <span className="cc-provider-quickstart-note">
          <IconShieldCheck size={14} aria-hidden="true" />
          {t("cc.assistant.providers.keyNote")}
        </span>
        <button type="button" className="cc-link-button" disabled={disabled} onClick={() => onPick()}>
          {t("cc.assistant.providers.more")}
        </button>
      </footer>
    </section>
  );
}
