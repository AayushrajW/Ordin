/** GET /cases/{id}/brief and GET /versions/{id}/brief (api/brief.py, ADR 0053). */
import type { CustodyItem, Reading } from "./api";

export type ExpectedClass = { doc_class: string; label: string; required: number; present: number; blocking: boolean };

export type WaitingDocument = {
  document_id: string; version_id: string;
  /** Null where the case protects an identity: files are named after people. */
  title: string | null;
  doc_class: string; drafts: number; review: "pending" | "doubtful" | null; unread: boolean; failed: boolean;
};

export type BriefEvent = {
  kind: "registered" | "filed" | "seized" | "moved" | "stage";
  at: string;
  /** A day somebody wrote down, with no time of day. */
  day_only: boolean;
  /** filed: the title. seized: the object. moved: the kind of movement. stage: the stage, if known. */
  detail: string | null;
  doc_class: string | null; document_id: string | null; item_id: string | null;
};

export type VerifiedFact = {
  document_id: string; version_id: string; field_id: string; title: string | null; doc_class: string;
  field_key: string; value: string | null; verified_by: string | null; verified_at: string | null;
};

export type CaseBriefData = {
  case_id: string; reference: string; state: string;
  /** Null when no change of stage was ever recorded. */
  state_since: string | null;
  offence_tags: string[]; names_withheld: boolean;
  documents: number; by_class: { doc_class: string; count: number }[];
  completeness: {
    /** "level": the count covers every document, and this post may not read every level. */
    withheld: "level" | null;
    policy: string;
    stages: {
      target_state: string; percent: number | null; satisfied: number; total: number;
      present: ExpectedClass[]; missing: ExpectedClass[];
    }[];
  };
  people: { person_id: string; role: string; display_name: string | null }[];
  officers: { display_name: string; title: string; since: string }[];
  objects: {
    total: number; by_state: Partial<Record<CustodyItem["state"], number>>;
    /** Null for a reader who is never told where an object is kept. */
    no_place: number | null;
  };
  waiting: {
    drafts: number; reviews_pending: number; reviews_doubtful: number; unread: number; failed: number;
    not_readable: number; not_opened: number; documents: WaitingDocument[]; documents_total: number;
  };
  timeline: BriefEvent[]; timeline_total: number;
  facts: VerifiedFact[]; facts_total: number;
  /** The documents' own words, a few sentences each. */
  story: { document_id: string; version_id: string; title: string; doc_class: string; passages: string[] }[];
  story_documents: number;
};

export type Why = {
  kind: "person" | "object" | "section" | "reference" | "date" | "account";
  written: string; char_start: number; char_end: number;
  display_name: string | null; role: string | null; item: string | null;
};

/** Pages are counted from 0, as the page viewer's address does. */
export type KeyPassage = {
  text: string; char_start: number; char_end: number; page: number | null; cut: boolean; why: Why[];
};

export type DocumentBriefData = {
  version_id: string; document_id: string; case_id: string; doc_class: string; level: number;
  version_no: number; lifecycle_state: string; is_derivative: boolean;
  filed_at: string; filed_by: string | null; page_count: number | null;
  reading: Reading;
  /** False: nothing below was looked for. Never "nothing was found". */
  was_read: boolean;
  failed: boolean; requires_manual_entry: boolean;
  withheld: "names" | null;
  fields: {
    field_id: string; field_key: string; value: string | null; status: "draft" | "verified"; source: string;
    confidence: number | null; ocr_confidence: number | null; page: number | null;
    char_start: number | null; char_end: number | null; superseded: boolean;
  }[];
  policy: string; usually_found: number;
  /** Each entry is a set of keys, any one of which would have done. */
  not_found: string[][];
  /** `person_id` null: named on the page and not recorded on the case. */
  people: { person_id: string | null; role: string; display_name: string; times: number; char_start: number; page: number | null }[];
  /** `code` and `number` are set only when the law library holds the section. */
  sections: { written: string; times: number; char_start: number; page: number | null; code: string | null; number: number | null }[];
  passages: KeyPassage[]; characters_not_searched: number;
};
