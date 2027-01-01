import { describe, it, expect } from "vitest";
import { tr } from "@/locales/tr";
import { en } from "@/locales/en";
import { de } from "@/locales/de";
import { es } from "@/locales/es";
import { nl } from "@/locales/nl";
import { fr } from "@/locales/fr";
import { it as itLocale } from "@/locales/it";
import { pt } from "@/locales/pt";

const locales: Record<string, Record<string, string>> = { tr, en, de, es, nl, fr, it: itLocale, pt };
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe.each(Object.entries(locales))("locale %s", (_lang, dict) => {
  it("has exactly the same keys as English", () => {
    expect(Object.keys(dict).sort()).toEqual(Object.keys(en).sort());
  });

  it("keeps the placeholders of the export texts", () => {
    for (const key of Object.keys(en).filter((k) => /^(export|memberCheck)\./.test(k))) {
      expect(placeholders(dict[key]), key).toEqual(placeholders((en as Record<string, string>)[key]));
    }
  });

  it("has sheet names Excel accepts", () => {
    const names = Object.keys(dict).filter((k) => k.startsWith("export.sheet")).map((k) => dict[k]);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name.length).toBeLessThanOrEqual(31);
      expect(name).not.toMatch(/[:\\/?*[\]]/);
    }
  });

  it("has distinct column names (equal names would drop a column)", () => {
    const columns = Object.keys(dict).filter((k) => k.startsWith("export.col")).map((k) => dict[k]);
    expect(new Set(columns).size).toBe(columns.length);
  });
});
