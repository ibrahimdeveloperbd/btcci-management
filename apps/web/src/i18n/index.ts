import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type { Locale } from "@memberhub/contracts";
import { en } from "./en";
import { bn } from "./bn";

const STORAGE_KEY = "memberhub.locale";

function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "bn") return saved;
  } catch {
    /* storage unavailable */
  }
  return navigator.language?.toLowerCase().startsWith("bn") ? "bn" : "en";
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, bn: { translation: bn } },
  lng: initialLocale(),
  fallbackLng: "en",
  interpolation: { escapeValue: false }, // React escapes output
  returnNull: false,
});

export function setLocale(locale: Locale) {
  void i18n.changeLanguage(locale);
  document.documentElement.lang = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    /* ignore */
  }
}

export function currentLocale(): Locale {
  return i18n.language === "bn" ? "bn" : "en";
}

export default i18n;
