import React, { useMemo, useRef } from "react";
import {
  IconBug,
  IconCheck,
  IconLayoutGrid,
  IconPaw,
  IconPuzzle,
  IconSparkles,
  IconUser,
  IconWorld,
} from "@tabler/icons-react";

import {
  FEEDBACK_LOCALES,
  feedbackLocaleLabel,
  type FeedbackCategoryFilter,
  type FeedbackLanguageMode,
  type FeedbackLocale,
  type FeedbackSort,
} from "../../../updates/feedback-contract.js";
import { useI18n } from "../i18n.js";
import { SearchInput, Select } from "../shell/page-kit.js";

export type FeedbackLanguagePref = "auto" | FeedbackLanguageMode;

/** Compact 2-row filter chrome: flat category + Mine/Shipped chips, then Search + Sort + Language. */
export function FeedbackToolbar({
  category,
  sortOption,
  signedIn,
  mineOnly,
  languagePref,
  showShipped,
  searchInput,
  activeAppLocale,
  onCategoryChange,
  onSortChange,
  onToggleMine,
  onLanguageChange,
  onToggleShipped,
  onSearchChange,
}: {
  readonly category: FeedbackCategoryFilter;
  readonly sortOption: FeedbackSort;
  readonly signedIn: boolean;
  readonly mineOnly: boolean;
  readonly languagePref: FeedbackLanguagePref;
  readonly showShipped: boolean;
  readonly searchInput: string;
  readonly activeAppLocale: FeedbackLocale;
  readonly onCategoryChange: (next: FeedbackCategoryFilter) => void;
  readonly onSortChange: (next: FeedbackSort) => void;
  readonly onToggleMine: () => void;
  readonly onLanguageChange: (next: FeedbackLanguagePref) => void;
  readonly onToggleShipped: () => void;
  readonly onSearchChange: (next: string) => void;
}) {
  const { t } = useI18n();
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const categories = useMemo(() => [
    { id: "all" as const, label: t("cc.feedback.tab.all"), icon: <IconLayoutGrid size={14} aria-hidden="true" /> },
    { id: "pet" as const, label: t("cc.feedback.tab.pet"), icon: <IconPaw size={14} aria-hidden="true" /> },
    { id: "plugin" as const, label: t("cc.feedback.tab.plugin"), icon: <IconPuzzle size={14} aria-hidden="true" /> },
    { id: "feature" as const, label: t("cc.feedback.tab.feature"), icon: <IconSparkles size={14} aria-hidden="true" /> },
    { id: "bug" as const, label: t("cc.feedback.tab.bug"), icon: <IconBug size={14} aria-hidden="true" /> },
  ], [t]);

  const sortOptions = useMemo(() => [
    { value: "top" as const, label: t("cc.feedback.sort.top") },
    { value: "trending" as const, label: t("cc.feedback.sort.trending") },
    { value: "new" as const, label: t("cc.feedback.sort.new") },
  ], [t]);

  const languageOptions = useMemo(() => {
    const others = FEEDBACK_LOCALES.filter((code) => code !== activeAppLocale).map((code) => ({
      value: code,
      label: feedbackLocaleLabel(code),
    }));
    return [
      { value: "auto", label: t("cc.feedback.language.auto", { language: feedbackLocaleLabel(activeAppLocale) }) },
      { value: "original", label: t("cc.feedback.language.original") },
      ...others,
    ];
  }, [t, activeAppLocale]);

  function focusCategory(index: number) {
    const nextIndex = (index + categories.length) % categories.length;
    chipRefs.current[nextIndex]?.focus();
    onCategoryChange(categories[nextIndex].id);
  }

  return (
    <div className="fb-chrome">
      <div className="fb-chip-bar">
        <div className="cc-chip-row" role="radiogroup" aria-label={t("cc.feedback.tabsAria")}>
          {categories.map((item, index) => {
            const active = category === item.id;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  chipRefs.current[index] = node;
                }}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                className={`cc-chip ${active ? "active" : ""}`}
                onClick={() => onCategoryChange(item.id)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    focusCategory(index + 1);
                  } else if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    focusCategory(index - 1);
                  }
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="fb-toggle-chips">
          {signedIn && (
            <button
              type="button"
              className={`cc-chip ${mineOnly ? "active" : ""}`}
              aria-pressed={mineOnly}
              onClick={onToggleMine}
            >
              <IconUser size={14} aria-hidden="true" />
              <span>{t("cc.feedback.sort.mine")}</span>
            </button>
          )}

          <button
            type="button"
            className={`cc-chip fb-shipped-chip ${showShipped ? "active" : ""}`}
            aria-pressed={showShipped}
            onClick={onToggleShipped}
          >
            {showShipped
              ? <IconCheck size={14} aria-hidden="true" />
              : <span className="fb-shipped-dot" aria-hidden="true" />}
            <span>{t("cc.feedback.filter.shipped")}</span>
          </button>
        </div>
      </div>

      <div className="fb-toolbar">
        <SearchInput
          value={searchInput}
          placeholder={t("cc.feedback.searchPlaceholder")}
          ariaLabel={t("cc.feedback.searchPlaceholder")}
          onChange={onSearchChange}
        />

        <Select
          label={t("cc.feedback.sortLabel")}
          options={sortOptions}
          value={sortOption}
          onChange={(value) => onSortChange(value)}
        />

        <Select
          label={t("cc.feedback.languageLabel")}
          icon={<IconWorld size={14} />}
          options={languageOptions}
          value={languagePref}
          onChange={(value) => onLanguageChange(value as FeedbackLanguagePref)}
        />
      </div>
    </div>
  );
}
