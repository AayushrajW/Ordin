"use client";
/** lib/tr for client components: `const { tx, rich, lang } = useTr();`. The words they use
 *  are kept apart (lib/catalogue.client.json), so a browser is not sent every screen's. */
import { createContext, useContext, useMemo, type ReactNode } from "react";

import CATALOGUE from "./catalogue.client.json";
import type { Language } from "./i18n";
import { richWith, say, type Catalogue, type Part } from "./say";

const Chosen = createContext<Language>("en");

export function LanguageProvider({ lang, children }: { lang: Language; children: ReactNode }) {
  return <Chosen.Provider value={lang}>{children}</Chosen.Provider>;
}

export const msg = (en: string): string => en;

export const sayIn = (lang: Language, en: string, parts: unknown[]): string => say(CATALOGUE as unknown as Catalogue, lang, en, parts);

export function useTr() {
  const lang = useContext(Chosen);
  return useMemo(() => ({
    lang,
    tx: (en: string, ...parts: unknown[]) => say(CATALOGUE as unknown as Catalogue, lang, en, parts),
    rich: (en: string, ...parts: Part[]) => richWith(CATALOGUE as unknown as Catalogue, lang, en, parts),
  }), [lang]);
}
