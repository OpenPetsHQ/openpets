import React, { useMemo } from "react";
import { IconBug, IconCheck, IconPaw, IconPuzzle, IconSearch, IconSparkles } from "@tabler/icons-react";

import {
  FEEDBACK_LOCALES,
  feedbackLocaleLabel,
  type FeedbackCategoryFilter,
  type FeedbackLanguageMode,
  type FeedbackLocale,
  type FeedbackSort,
} from "../../../updates/feedback-contract.js";
import { useI18n } from "../i18n.js";
import { PageTabs, Select, type PageTab } from "../shell/page-kit.js";

export type FeedbackSortOption = FeedbackSort | "mine";
export type FeedbackLanguagePref = "auto" | FeedbackLanguageMode;

/** Category tabs and search/sort/language filter controls for FeedbackPage. */
export function FeedbackToolbar({
  category,
  sortOption,
  languagePref,
  showShipped,
  searchInput,
  activeAppLocale,
  onCategoryChange,
  onSortChange,
  onLanguageChange,
  onToggleShipped,
  onSearchChange,
}: {
  readonly category: FeedbackCategoryFilter;
  readonly sortOption: FeedbackSortOption;
  readonly languagePref: FeedbackLanguagePref;
  readonly showShipped: boolean;
  readonly searchInput: string;
  readonly activeAppLocale: FeedbackLocale;
  readonly onCategoryChange: (next: FeedbackCategoryFilter) => void;
  readonly onSortChange: (next: FeedbackSortOption) => void;
  readonly onLanguageChange: (next: FeedbackLanguagePref) => void;
  readonly onToggleShipped: () => void;
  readonly onSearchChange: (next: string) => void;
}) {
  const { t } = useI18n();

  const tabs: readonly PageTab<FeedbackCategoryFilter>[] = useMemo(() => [
    { id: "all", label: t("cc.feedback.tab.all") },
    { id: "pet", label: t("cc.feedback.tab.pet"), icon: <IconPaw size={15} /> },
    { id: "plugin", label: t("cc.feedback.tab.plugin"), icon: <IconPuzzle size={15} /> },
    { id: "feature", label: t("cc.feedback.tab.feature"), icon: <IconSparkles size={15} /> },
    { id: "bug", label: t("cc.feedback.tab.bug"), icon: <IconBug size={15} /> },
  ], [t]);

  const sortOptions = useMemo(() => [
    { value: "top", label: t("cc.feedback.sort.top") },
    { value: "trending", label: t("cc.feedback.sort.trending") },
    { value: "new", label: t("cc.feedback.sort.new") },
    { value: "mine", label: t("cc.feedback.sort.mine") },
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

  return (
    <>
      <div className="fb-tabs-wrap">
        <PageTabs
          label={t("cc.feedback.tabsAria")}
          tabs={tabs}
          value={category}
          onChange={onCategoryChange}
        />
      </div>

      <div className="fb-toolbar">
        <label className="cc-search">
          <IconSearch aria-hidden="true" />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t("cc.feedback.searchPlaceholder")}
            aria-label={t("cc.feedback.searchPlaceholder")}
          />
        </label>

        <Select
          label={t("cc.feedback.sortLabel")}
          options={sortOptions}
          value={sortOption}
          onChange={(value) => onSortChange(value as FeedbackSortOption)}
        />

        <Select
          label={t("cc.feedback.languageLabel")}
          options={languageOptions}
          value={languagePref}
          onChange={(value) => onLanguageChange(value as FeedbackLanguagePref)}
        />

        {sortOption !== "mine" && (
          <button
            type="button"
            className={`fb-filter-pill ${showShipped ? "active" : ""}`}
            aria-pressed={showShipped}
            onClick={onToggleShipped}
          >
            <IconCheck size={14} />
            {t("cc.feedback.filter.shipped")}
          </button>
        )}
      </div>
    </>
  );
}
