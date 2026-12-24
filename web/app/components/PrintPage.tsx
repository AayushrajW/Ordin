"use client";

/** Prints the page. The label is already in the reader's language. */
export default function PrintPage({ label }: { label: string }) {
  return <button type="button" className="btn-primary" onClick={() => window.print()}>{label}</button>;
}
