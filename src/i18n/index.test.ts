// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getSettings } = vi.hoisted(() => ({ getSettings: vi.fn() }));
vi.mock("../lib/tauri", () => ({ getSettings }));

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  getSettings.mockResolvedValue(null);
});

afterEach(() => vi.restoreAllMocks());

async function loadWithLanguages(languages: string[]) {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
  const { default: i18n, i18nReady } = await import("./index");
  await i18nReady;
  return i18n;
}

describe("Russian locale", () => {
  it.each(["ru", "ru-RU", "ru-BY"])("detects %s on first launch", async (tag) => {
    const i18n = await loadWithLanguages([tag, "en-US"]);
    expect(i18n.language).toBe("ru");
    expect(document.documentElement.lang).toBe("ru");
    expect(i18n.t("settings.language")).toBe("Язык");
    expect(localStorage.getItem("language")).toBe("ru");
  });

  it("preserves the existing choice on a Russian system", async () => {
    localStorage.setItem("language", "en");
    const i18n = await loadWithLanguages(["ru-RU"]);
    expect(i18n.language).toBe("en");
  });

  it("restores Russian from backend settings before localStorage", async () => {
    getSettings.mockResolvedValue("ru");
    localStorage.setItem("language", "en");
    const i18n = await loadWithLanguages(["en-US"]);
    expect(i18n.language).toBe("ru");
    expect(i18n.t("settings.version", { version: "1.45.0" })).toBe("Skills Manager 1.45.0");
  });

  it("does not confuse a language prefix with Russian", async () => {
    const i18n = await loadWithLanguages(["rue", "es-ES"]);
    expect(i18n.language).toBe("es");
  });

  it("falls back to English for new upstream strings", async () => {
    const i18n = await loadWithLanguages(["ru-RU"]);
    i18n.addResource("en", "translation", "upstreamNewFeature", "New feature");
    expect(i18n.t("upstreamNewFeature")).toBe("New feature");
  });

  it("updates the document language when switching languages", async () => {
    const i18n = await loadWithLanguages(["ru-RU"]);
    await i18n.changeLanguage("en");
    expect(document.documentElement.lang).toBe("en");
    await i18n.changeLanguage("ru");
    expect(document.documentElement.lang).toBe("ru");
  });
});
