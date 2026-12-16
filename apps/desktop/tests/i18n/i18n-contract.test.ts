import assert from "node:assert/strict";
import test from "node:test";

import { LOCALE_LABELS, SUPPORTED_LOCALES, type Locale } from "../../src/i18n/catalog.js";
import { en } from "../../src/i18n/locales/en.js";
import { es419 } from "../../src/i18n/locales/es-419.js";
import { fr } from "../../src/i18n/locales/fr.js";
import { ja } from "../../src/i18n/locales/ja.js";
import { ko } from "../../src/i18n/locales/ko.js";
import { ptBR } from "../../src/i18n/locales/pt-BR.js";
import { ru } from "../../src/i18n/locales/ru.js";
import { zhHans } from "../../src/i18n/locales/zh-Hans.js";
import { zhHant } from "../../src/i18n/locales/zh-Hant.js";
import { localizedReactionMessagePools } from "../../src/i18n/reactions/index.js";
import { reactionMessagePools } from "../../src/pets/reaction-messages.js";

const localeDictionaries: Record<Locale, Record<string, string>> = {
  en,
  ja,
  ko,
  "zh-Hans": zhHans,
  "zh-Hant": zhHant,
  "pt-BR": ptBR,
  "es-419": es419,
  fr,
  ru,
};

function placeholdersOf(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1] as string).sort();
}

test("all 9 supported locales share exact UI dictionary key parity and non-empty strings", () => {
  const englishKeys = Object.keys(en).sort();
  assert.ok(englishKeys.length > 0, "en dictionary must not be empty");

  for (const locale of SUPPORTED_LOCALES) {
    assert.ok(LOCALE_LABELS[locale]?.trim(), `LOCALE_LABELS must define non-empty label for ${locale}`);
    const dictionary = localeDictionaries[locale];
    const localeKeys = Object.keys(dictionary).sort();
    const missing = englishKeys.filter((key) => !(key in dictionary));
    const extra = localeKeys.filter((key) => !(key in en));

    assert.deepEqual(missing, [], `${locale} is missing UI keys`);
    assert.deepEqual(extra, [], `${locale} has extra UI keys absent from en`);

    for (const key of englishKeys) {
      const value = dictionary[key];
      assert.equal(typeof value, "string", `${locale}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `${locale}.${key} must be non-empty`);
    }
  }
});

test("every non-English UI translation preserves exact {var} interpolation tokens from en", () => {
  for (const locale of SUPPORTED_LOCALES) {
    if (locale === "en") continue;
    const dictionary = localeDictionaries[locale];
    for (const [key, englishValue] of Object.entries(en)) {
      const translatedValue = dictionary[key] ?? "";
      assert.deepEqual(
        placeholdersOf(translatedValue),
        placeholdersOf(englishValue),
        `${locale}.${key} placeholder mismatch`,
      );
    }
  }
});

test("all non-English reaction message pools cover every OpenPetsReaction with non-empty lines", () => {
  const reactionTypes = Object.keys(reactionMessagePools).sort();
  for (const locale of SUPPORTED_LOCALES) {
    if (locale === "en") continue;
    const pool = localizedReactionMessagePools[locale];
    assert.ok(pool, `Missing localized reaction pool for ${locale}`);
    assert.deepEqual(
      Object.keys(pool).sort(),
      reactionTypes,
      `${locale} reaction keys must match English reactionMessagePools`,
    );
    for (const reaction of reactionTypes) {
      const entries = pool[reaction as keyof typeof pool];
      assert.ok(Array.isArray(entries) && entries.length > 0, `${locale} reaction "${reaction}" must be non-empty`);
      for (const line of entries) {
        assert.ok(typeof line === "string" && line.trim().length > 0, `${locale} reaction "${reaction}" has empty line`);
      }
    }
  }
});
