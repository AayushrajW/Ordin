/**
 * The interface's own words in the reader's language, looked up by their English.
 *
 *   tx("Filed at {0}.", name)        a string
 *   rich("Read {0} now", <b>it</b>)  the same, with elements in it
 *   msg("Nothing changed.")            marks words kept in a map; tx() them where they are shown
 *
 * Only words written in this source are ever looked up, and only where this source says so.
 * What a record holds - a title, a name, text read from a page - is never passed to tx: a
 * document called "Statement" keeps its name. The words are in lib/catalogue.json, and
 * tests/test_every_screen_is_translated.py fails if one is missing.
 *
 * For server components. The language belongs to the request: each page calls
 * `await loadLanguage()` first. Client components use lib/trClient.
 */
import { cookies } from "next/headers";
import { cache } from "react";

import CATALOGUE from "./catalogue.json";
import { parseLanguage, type Language } from "./i18n";
import { richWith, say, type Catalogue, type Part } from "./say";

const request = cache((): { lang: Language } => ({ lang: "en" }));

export async function loadLanguage(): Promise<Language> {
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  request().lang = lang;
  return lang;
}

/** The language of the request being answered; English before loadLanguage(). */
export const language = (): Language => request().lang;
export const msg = (en: string): string => en;
export const tx = (en: string, ...parts: unknown[]): string => say(CATALOGUE as unknown as Catalogue, request().lang, en, parts);
/** For a route handler, which has no page to have loaded the language. */
export const txIn = (en: string, lang: Language, ...parts: unknown[]): string => say(CATALOGUE as unknown as Catalogue, lang, en, parts);
export const rich = (en: string, ...parts: Part[]) => richWith(CATALOGUE as unknown as Catalogue, request().lang, en, parts);
