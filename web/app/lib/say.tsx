/** How a looked-up sentence is put together. Shared by lib/tr (server) and lib/trClient. */
import { Fragment, isValidElement, type ReactNode } from "react";

import { isPaired, regional, type Language } from "./i18n";

/** English -> [Hindi, Marathi]. */
export type Catalogue = Record<string, [string, string]>;
export type Part = ReactNode;

function inRegion(catalogue: Catalogue, lang: Language, en: string): string | null {
  const r = regional(lang);
  const entry = r && Object.prototype.hasOwnProperty.call(catalogue, en) ? catalogue[en] : null;
  return entry ? entry[r === "mr" ? 1 : 0] : null;
}
const shown = (part: unknown) => (part === null || part === undefined || part === false || part === true ? "" : String(part));
const fill = (text: string, parts: unknown[]) => text.replace(/\{(\d)\}/g, (_, n) => shown(parts[Number(n)]));

export function say(catalogue: Catalogue, lang: Language, en: string, parts: unknown[]): string {
  const translated = inRegion(catalogue, lang, en);
  if (!translated) return fill(en, parts);
  return isPaired(lang) ? `${fill(en, parts)} · ${fill(translated, parts)}` : fill(translated, parts);
}

/** The words inside an element, for the second half of a paired sentence: a field or a
 *  button drawn twice would be sent twice. */
function textOf(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return shown(node);
}

export function richWith(catalogue: Catalogue, lang: Language, en: string, parts: Part[]): ReactNode {
  const pieces = (text: string, of: Part[], from: number) =>
    text.split(/(\{\d\})/).map((piece, i) => {
      const n = /^\{(\d)\}$/.exec(piece);
      return <Fragment key={from + i}>{n ? of[Number(n[1])] : piece}</Fragment>;
    });
  const translated = inRegion(catalogue, lang, en);
  if (!translated) return pieces(en, parts, 0);
  if (!isPaired(lang)) return pieces(translated, parts, 0);
  return [...pieces(en, parts, 0), <Fragment key="joiner"> · </Fragment>, ...pieces(translated, parts.map(textOf), 100)];
}
