import i18next from "i18next";
import { initReactI18next } from "react-i18next";

import { resources } from "@/i18n/resources";

export const PI_DESKTOP_LOCALES = ["en-US", "zh-CN"] as const;
export type PiDesktopLocale = (typeof PI_DESKTOP_LOCALES)[number];

const storedLocale = window.localStorage.getItem("pi-desktop-locale");
const defaultLocale: PiDesktopLocale = storedLocale === "zh-CN" ? "zh-CN" : "en-US";

void i18next.use(initReactI18next).init({
  fallbackLng: "en-US",
  interpolation: { escapeValue: false },
  lng: defaultLocale,
  resources,
  supportedLngs: PI_DESKTOP_LOCALES,
});

export const i18n = i18next;
