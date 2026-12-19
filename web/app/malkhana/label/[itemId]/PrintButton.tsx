"use client";
import { useTr } from "../../../lib/trClient";

export default function PrintButton() {
  const { tx, rich, lang } = useTr();
  return <button type="button" className="btn-primary" onClick={() => window.print()}>{tx("Print the label")}</button>;
}
