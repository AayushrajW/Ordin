--
-- PostgreSQL database dump
--

\restrict 9Bp4Lr600G9YvW0gtdom1KZinXC301hFKSKBAfb9wTHTbuG9kg0MejCPVuaWed8

-- Dumped from database version 16.15
-- Dumped by pg_dump version 16.15

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;


--
-- Name: EXTENSION pg_trgm; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pg_trgm IS 'text similarity measurement and index searching based on trigrams';


--
-- Name: access_grant_record_post(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.access_grant_record_post() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN IF NEW.post_id IS NULL THEN SELECT u.post_id INTO NEW.post_id FROM app_user u WHERE u.id = NEW.grantee_id; END IF; RETURN NEW; END $$;


--
-- Name: app_user_demo_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.app_user_demo_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
          IF TG_OP = 'UPDATE' AND NEW.is_demo IS DISTINCT FROM OLD.is_demo THEN
            RAISE EXCEPTION 'an account is a demonstration account from the start or never';
          END IF;
          IF TG_OP = 'INSERT' AND NEW.is_demo AND current_user = 'ordin_app' THEN
            RAISE EXCEPTION 'the application does not make demonstration accounts';
          END IF;
          RETURN NEW;
        END $$;


--
-- Name: app_user_explore_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.app_user_explore_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
          IF current_user = 'ordin_app' AND NEW.may_explore
             AND (TG_OP = 'INSERT' OR NOT OLD.may_explore) THEN
            RAISE EXCEPTION 'the application does not give exploring to an account';
          END IF;
          RETURN NEW;
        END $$;


--
-- Name: case_assignment_record_post(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.case_assignment_record_post() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN IF NEW.post_id IS NULL THEN SELECT u.post_id INTO NEW.post_id FROM app_user u WHERE u.id = NEW.user_id; END IF; RETURN NEW; END $$;


--
-- Name: court_bundle_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.court_bundle_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
          IF OLD.revoked_at IS NOT NULL THEN
            RAISE EXCEPTION 'a withdrawn bundle stays withdrawn';
          END IF;
          RETURN NEW;
        END $$;


--
-- Name: custody_item_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.custody_item_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
          IF OLD.register_no IS NOT NULL THEN
            RAISE EXCEPTION 'a register number is given once';
          END IF;
          RETURN NEW;
        END $$;


--
-- Name: diary_version_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.diary_version_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
          IF TG_OP = 'INSERT' THEN
            IF NEW.state <> 'draft' THEN
              RAISE EXCEPTION 'a diary version begins as a draft';
            END IF;
            RETURN NEW;
          END IF;
          IF OLD.state = 'locked' THEN
            RAISE EXCEPTION 'a locked diary version cannot be changed';
          END IF;
          IF NEW.id <> OLD.id OR NEW.entry_id <> OLD.entry_id OR NEW.version_no <> OLD.version_no THEN
            RAISE EXCEPTION 'a diary version keeps its identity';
          END IF;
          IF OLD.state = 'submitted' AND (NEW.body <> OLD.body OR NEW.entry_date <> OLD.entry_date
               OR NEW.author_id <> OLD.author_id OR NEW.reason IS DISTINCT FROM OLD.reason) THEN
            RAISE EXCEPTION 'a submitted diary version is returned before it is edited';
          END IF;
          IF NEW.state = 'locked' AND OLD.state <> 'submitted' THEN
            RAISE EXCEPTION 'only a submitted diary version is locked';
          END IF;
          RETURN NEW;
        END $$;


--
-- Name: party_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.party_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
          IF OLD.withdrawn_at IS NOT NULL THEN
            RAISE EXCEPTION 'a person is withdrawn once';
          END IF;
          RETURN NEW;
        END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: access_grant; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.access_grant (
    id uuid NOT NULL,
    grantee_id uuid NOT NULL,
    case_id uuid NOT NULL,
    purpose text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    granted_by uuid NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    post_id uuid,
    kind text DEFAULT 'read'::text NOT NULL,
    CONSTRAINT ck_grant_kind CHECK ((kind = ANY (ARRAY['read'::text, 'prosecution'::text])))
);


--
-- Name: administrative_order; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.administrative_order (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    reference text NOT NULL,
    object_type text NOT NULL,
    object_id text NOT NULL,
    jurisdiction_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    issued_by uuid NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_administrative_order_kind CHECK ((kind = ANY (ARRAY['placement'::text, 'rank'::text, 'designation'::text, 'undesignation'::text, 'grant'::text, 'revocation'::text, 'disposal'::text, 'admin_placement'::text, 'admin_account'::text]))),
    CONSTRAINT ck_administrative_order_reference CHECK (((reference = btrim(reference)) AND ((char_length(reference) >= 3) AND (char_length(reference) <= 80))))
);


--
-- Name: administrative_proposal; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.administrative_proposal (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    payload jsonb NOT NULL,
    order_reference text NOT NULL,
    proposed_by uuid NOT NULL,
    proposed_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval) NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    CONSTRAINT ck_administrative_proposal_approved_by CHECK (((status <> 'approved'::text) OR ((decided_by IS NOT NULL) AND (decided_at IS NOT NULL)))),
    CONSTRAINT ck_administrative_proposal_expiry CHECK ((expires_at > proposed_at)),
    CONSTRAINT ck_administrative_proposal_kind CHECK ((kind = ANY (ARRAY['admin_placement'::text, 'disposal'::text, 'admin_account'::text]))),
    CONSTRAINT ck_administrative_proposal_reference CHECK (((order_reference = btrim(order_reference)) AND ((char_length(order_reference) >= 3) AND (char_length(order_reference) <= 80)))),
    CONSTRAINT ck_administrative_proposal_status CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'withdrawn'::text, 'expired'::text]))),
    CONSTRAINT ck_administrative_proposal_two_people CHECK (((decided_by IS NULL) OR (decided_by <> proposed_by)))
);


--
-- Name: alembic_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.alembic_version (
    version_num character varying(32) NOT NULL
);


--
-- Name: anchor_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.anchor_record (
    seq bigint NOT NULL,
    case_id uuid NOT NULL,
    document_id uuid NOT NULL,
    version_id uuid NOT NULL,
    content_sha256 text NOT NULL,
    actor_id uuid NOT NULL,
    action text DEFAULT 'anchor'::text NOT NULL,
    utc_ts timestamp with time zone DEFAULT now() NOT NULL,
    prev_row_hash text NOT NULL,
    row_hash text NOT NULL,
    CONSTRAINT ck_anchor_digest_length CHECK ((length(content_sha256) = 64))
);


--
-- Name: anchor_record_seq_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.anchor_record ALTER COLUMN seq ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.anchor_record_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: app_user; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_user (
    id uuid NOT NULL,
    post_id uuid,
    display_name text NOT NULL,
    clearance_level integer DEFAULT 1 NOT NULL,
    clearance_valid_to timestamp with time zone,
    is_active boolean DEFAULT true NOT NULL,
    email text,
    password_hash text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_login_at timestamp with time zone,
    failed_attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    require_second_factor boolean DEFAULT false NOT NULL,
    password_changed_at timestamp with time zone,
    must_change_password boolean DEFAULT false NOT NULL,
    is_demo boolean DEFAULT false NOT NULL,
    may_explore boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_user_demo_no_password CHECK (((NOT is_demo) OR (password_hash IS NULL)))
);


--
-- Name: audit_checkpoint; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_checkpoint (
    seq bigint NOT NULL,
    row_hash text NOT NULL,
    signed_at text NOT NULL,
    key_id character varying(16) NOT NULL,
    signature text NOT NULL
);


--
-- Name: audit_checkpoint_seq_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_checkpoint_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_checkpoint_seq_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_checkpoint_seq_seq OWNED BY public.audit_checkpoint.seq;


--
-- Name: audit_event; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_event (
    seq bigint NOT NULL,
    case_id text NOT NULL,
    actor_id text NOT NULL,
    action text NOT NULL,
    object_type text NOT NULL,
    object_id text NOT NULL,
    utc_ts timestamp with time zone DEFAULT now() NOT NULL,
    prev_row_hash text NOT NULL,
    row_hash text NOT NULL
);


--
-- Name: audit_event_seq_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.audit_event ALTER COLUMN seq ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.audit_event_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: auth_challenge; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_challenge (
    id uuid NOT NULL,
    purpose text NOT NULL,
    user_id uuid,
    challenge bytea NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT ck_challenge_purpose CHECK ((purpose = ANY (ARRAY['register'::text, 'login'::text, 'second_factor'::text])))
);


--
-- Name: break_glass_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.break_glass_access (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    justification text NOT NULL,
    declared_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    policy_decision_seq bigint,
    CONSTRAINT ck_break_glass_justification_length CHECK ((length(btrim(justification)) >= 40)),
    CONSTRAINT ck_break_glass_window CHECK ((expires_at > declared_at))
);


--
-- Name: case_assignment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.case_assignment (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    user_id uuid NOT NULL,
    valid_from timestamp with time zone DEFAULT now() NOT NULL,
    valid_to timestamp with time zone,
    assigned_by uuid,
    post_id uuid,
    scope text DEFAULT 'station'::text NOT NULL,
    purpose text,
    CONSTRAINT ck_assignment_scope CHECK ((scope = ANY (ARRAY['station'::text, 'assist'::text]))),
    CONSTRAINT ck_assist_bounded CHECK (((scope = 'station'::text) OR ((valid_to IS NOT NULL) AND (purpose IS NOT NULL) AND (length(btrim(purpose)) >= 10))))
);


--
-- Name: case_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.case_record (
    id uuid NOT NULL,
    reference text NOT NULL,
    organization_id uuid NOT NULL,
    jurisdiction_id uuid NOT NULL,
    state text DEFAULT 'registered'::text NOT NULL,
    access_class text DEFAULT 'normal'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    offence_tags text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT ck_case_offence_tags CHECK ((offence_tags <@ ARRAY['it_act'::text, 'pocso'::text, 'sexual_offence'::text, 'juvenile'::text, 'informant'::text]))
);


--
-- Name: case_transfer; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.case_transfer (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    from_jurisdiction_id uuid NOT NULL,
    to_jurisdiction_id uuid NOT NULL,
    reason text NOT NULL,
    requested_by uuid NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    remark text,
    CONSTRAINT ck_transfer_decided CHECK (((state = 'pending'::text) = (decided_at IS NULL))),
    CONSTRAINT ck_transfer_elsewhere CHECK ((from_jurisdiction_id <> to_jurisdiction_id)),
    CONSTRAINT ck_transfer_reason CHECK ((length(btrim(reason)) >= 20)),
    CONSTRAINT ck_transfer_state CHECK ((state = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'cancelled'::text])))
);


--
-- Name: court_bundle; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.court_bundle (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    court_post_id uuid NOT NULL,
    sent_by uuid NOT NULL,
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    note text,
    revoked_at timestamp with time zone,
    revoked_by uuid
);


--
-- Name: court_bundle_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.court_bundle_version (
    bundle_id uuid NOT NULL,
    version_id uuid NOT NULL
);


--
-- Name: custody_item; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.custody_item (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    jurisdiction_id uuid NOT NULL,
    register_no text,
    description text NOT NULL,
    quantity text,
    seal_no text,
    seized_on date NOT NULL,
    recorded_by uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_custody_description CHECK ((length(btrim(description)) >= 3))
);


--
-- Name: custody_movement; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.custody_movement (
    id uuid NOT NULL,
    item_id uuid NOT NULL,
    seq integer NOT NULL,
    kind text NOT NULL,
    party text,
    reference text,
    seal_intact boolean,
    remark text,
    actor_id uuid NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    to_post_id uuid,
    room text,
    rack text,
    shelf text,
    CONSTRAINT ck_custody_kind CHECK ((kind = ANY (ARRAY['received'::text, 'sent_out'::text, 'returned'::text, 'released'::text, 'destroyed'::text, 'lab_received'::text, 'placed'::text]))),
    CONSTRAINT ck_custody_order CHECK (((kind <> ALL (ARRAY['released'::text, 'destroyed'::text])) OR (length(btrim(reference)) >= 2))),
    CONSTRAINT ck_custody_party CHECK (((kind <> ALL (ARRAY['sent_out'::text, 'released'::text])) OR (length(btrim(party)) >= 2))),
    CONSTRAINT ck_custody_place_kind CHECK ((((room IS NULL) OR (kind = ANY (ARRAY['received'::text, 'returned'::text, 'placed'::text]))) AND ((kind <> 'placed'::text) OR (room IS NOT NULL)))),
    CONSTRAINT ck_custody_place_whole CHECK ((((rack IS NULL) OR (room IS NOT NULL)) AND ((shelf IS NULL) OR (rack IS NOT NULL)))),
    CONSTRAINT ck_custody_rack CHECK (((rack IS NULL) OR ((length(btrim(rack)) >= 1) AND (length(btrim(rack)) <= 40)))),
    CONSTRAINT ck_custody_room CHECK (((room IS NULL) OR ((length(btrim(room)) >= 1) AND (length(btrim(room)) <= 40)))),
    CONSTRAINT ck_custody_seal CHECK (((kind <> ALL (ARRAY['received'::text, 'returned'::text, 'lab_received'::text])) OR (seal_intact IS NOT NULL))),
    CONSTRAINT ck_custody_shelf CHECK (((shelf IS NULL) OR ((length(btrim(shelf)) >= 1) AND (length(btrim(shelf)) <= 40))))
);


--
-- Name: diary_entry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.diary_entry (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    entry_no integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: diary_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.diary_version (
    id uuid NOT NULL,
    entry_id uuid NOT NULL,
    version_no integer NOT NULL,
    state text DEFAULT 'draft'::text NOT NULL,
    entry_date date NOT NULL,
    body text NOT NULL,
    reason text,
    author_id uuid NOT NULL,
    post_id uuid NOT NULL,
    written_at timestamp with time zone DEFAULT now() NOT NULL,
    submitted_at timestamp with time zone,
    return_remark text,
    locked_at timestamp with time zone,
    locked_by uuid,
    body_sha256 text,
    document_version_id uuid,
    CONSTRAINT ck_diary_body CHECK ((length(btrim(body)) > 0)),
    CONSTRAINT ck_diary_lock_complete CHECK (((state = 'locked'::text) = ((locked_at IS NOT NULL) AND (locked_by IS NOT NULL) AND (body_sha256 IS NOT NULL) AND (document_version_id IS NOT NULL)))),
    CONSTRAINT ck_diary_reason CHECK (((version_no = 1) OR ((reason IS NOT NULL) AND (length(btrim(reason)) >= 10)))),
    CONSTRAINT ck_diary_state CHECK ((state = ANY (ARRAY['draft'::text, 'submitted'::text, 'locked'::text])))
);


--
-- Name: disposition; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.disposition (
    id uuid NOT NULL,
    version_id uuid NOT NULL,
    disposed_at timestamp with time zone DEFAULT now() NOT NULL,
    disposed_by uuid NOT NULL,
    basis text NOT NULL,
    policy_decision_seq bigint,
    CONSTRAINT ck_disposition_basis CHECK ((basis = ANY (ARRAY['retention_expiry'::text, 'court_order'::text, 'erroneous_upload'::text, 'superseded_original'::text])))
);


--
-- Name: document; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    title text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    doc_class text DEFAULT 'other'::text NOT NULL,
    level smallint DEFAULT '1'::smallint NOT NULL,
    CONSTRAINT ck_document_class CHECK ((doc_class = ANY (ARRAY['fir'::text, 'statement'::text, 'forensic_report'::text, 'charge_sheet'::text, 'court_order'::text, 'other'::text, 'case_diary'::text, 'cdr'::text]))),
    CONSTRAINT ck_document_level CHECK (((level >= 0) AND (level <= 3)))
);


--
-- Name: document_level_change; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_level_change (
    id uuid NOT NULL,
    document_id uuid NOT NULL,
    from_level smallint NOT NULL,
    to_level smallint NOT NULL,
    reason text NOT NULL,
    actor_id uuid NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_level_change_reason CHECK ((length(TRIM(BOTH FROM reason)) >= 10))
);


--
-- Name: document_review; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_review (
    id uuid NOT NULL,
    version_id uuid NOT NULL,
    case_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    decision text NOT NULL,
    route text NOT NULL,
    checklist json NOT NULL,
    reason text,
    policy_id text NOT NULL,
    rule_id text NOT NULL,
    reviewed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_review_decision CHECK ((decision = ANY (ARRAY['accepted'::text, 'doubtful'::text, 'rejected'::text]))),
    CONSTRAINT ck_review_reason_when_not_accepted CHECK (((decision = 'accepted'::text) OR ((reason IS NOT NULL) AND (length(TRIM(BOTH FROM reason)) >= 10)))),
    CONSTRAINT ck_review_route CHECK ((route = ANY (ARRAY['designation'::text, 'reviewer_post'::text])))
);


--
-- Name: document_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_version (
    id uuid NOT NULL,
    document_id uuid NOT NULL,
    version_no integer NOT NULL,
    sha256 text NOT NULL,
    metadata_sha256 text,
    lifecycle_state text DEFAULT 'active'::text NOT NULL,
    access_class text DEFAULT 'normal'::text NOT NULL,
    derived_from_version_id uuid,
    redaction_manifest_hash text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source_sha256 text,
    sha3_512 character varying(128),
    vault_sha256 text,
    original_size bigint,
    original_kind text,
    working_copy text DEFAULT 'ready'::text NOT NULL,
    not_read_reason text,
    CONSTRAINT ck_document_version_sha3_512_hex CHECK (((sha3_512 IS NULL) OR ((sha3_512)::text ~ '^[0-9a-f]{128}$'::text))),
    CONSTRAINT ck_version_derivative_has_no_original CHECK (((derived_from_version_id IS NULL) OR (vault_sha256 IS NULL))),
    CONSTRAINT ck_version_vault_is_source CHECK (((vault_sha256 IS NULL) OR (vault_sha256 = source_sha256))),
    CONSTRAINT ck_version_working_copy CHECK (((working_copy = ANY (ARRAY['ready'::text, 'pending'::text, 'none'::text])) AND ((working_copy = 'ready'::text) OR (vault_sha256 IS NOT NULL)) AND ((working_copy = 'none'::text) = (not_read_reason IS NOT NULL))))
);


--
-- Name: export_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.export_record (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    exported_at timestamp with time zone DEFAULT now() NOT NULL,
    scope text NOT NULL,
    disclosure text NOT NULL,
    row_count integer NOT NULL,
    byte_count bigint NOT NULL,
    excluded_count integer DEFAULT 0 NOT NULL,
    CONSTRAINT ck_export_counts CHECK (((row_count >= 0) AND (byte_count >= 0))),
    CONSTRAINT ck_export_disclosure CHECK ((disclosure = ANY (ARRAY['original'::text, 'redacted'::text]))),
    CONSTRAINT ck_export_scope CHECK ((scope = ANY (ARRAY['version'::text, 'case'::text, 'original'::text])))
);


--
-- Name: extracted_field; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.extracted_field (
    id uuid NOT NULL,
    version_id uuid NOT NULL,
    case_id uuid NOT NULL,
    field_key text NOT NULL,
    value text NOT NULL,
    source text NOT NULL,
    source_span_start integer,
    source_span_end integer,
    confidence double precision,
    provider text,
    model text,
    prompt_version text,
    status text DEFAULT 'draft'::text NOT NULL,
    verified_by uuid,
    verified_at timestamp with time zone,
    entered_by uuid,
    entered_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_field_source CHECK ((source = ANY (ARRAY['regex'::text, 'ner'::text, 'llm'::text, 'human'::text]))),
    CONSTRAINT ck_field_span_ordered CHECK (((source_span_end IS NULL) OR (source_span_end > source_span_start))),
    CONSTRAINT ck_field_status CHECK ((status = ANY (ARRAY['draft'::text, 'verified'::text]))),
    CONSTRAINT ck_human_field_has_author CHECK (((source = 'human'::text) = (entered_by IS NOT NULL))),
    CONSTRAINT ck_machine_field_has_span CHECK (((source = 'human'::text) OR (source_span_start IS NOT NULL))),
    CONSTRAINT ck_verified_names_a_human CHECK (((status = 'draft'::text) OR (verified_by IS NOT NULL)))
);


--
-- Name: identity_unmask; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.identity_unmask (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    document_id uuid,
    actor_id uuid NOT NULL,
    post_id uuid NOT NULL,
    reason text NOT NULL,
    declared_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT ck_unmask_reason CHECK ((length(btrim(reason)) >= 20)),
    CONSTRAINT ck_unmask_window CHECK ((expires_at > declared_at))
);


--
-- Name: jurisdiction; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jurisdiction (
    id uuid NOT NULL,
    name text NOT NULL,
    code text NOT NULL,
    parent_id uuid,
    level text DEFAULT 'station'::text NOT NULL,
    CONSTRAINT ck_jurisdiction_level CHECK ((level = ANY (ARRAY['station'::text, 'subdivision'::text, 'district'::text, 'range'::text, 'state'::text])))
);


--
-- Name: notice; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notice (
    id uuid NOT NULL,
    kind text NOT NULL,
    recipient_post_id uuid,
    recipient_user_id uuid,
    case_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    object_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    seen_at timestamp with time zone,
    seen_by uuid,
    emailed_at timestamp with time zone,
    CONSTRAINT ck_notice_kind CHECK ((kind = ANY (ARRAY['identity_unmasked'::text, 'seal_broken'::text, 'diary_submitted'::text, 'diary_returned'::text, 'diary_locked'::text, 'transfer_requested'::text, 'transfer_accepted'::text, 'transfer_declined'::text, 'transfer_cancelled'::text, 'access_given'::text, 'custody_awaited'::text, 'prosecution_opened'::text, 'lab_dispatched'::text, 'bundle_received'::text])))
);


--
-- Name: ocr_text; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ocr_text (
    id uuid NOT NULL,
    version_id uuid NOT NULL,
    text text NOT NULL,
    method text NOT NULL,
    provider text NOT NULL,
    model text NOT NULL,
    maturity text DEFAULT 'mvp'::text NOT NULL,
    mean_confidence double precision,
    requires_manual_entry boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_ocr_method CHECK ((method = ANY (ARRAY['tesseract_ocr'::text, 'embedded_text_layer'::text])))
);


--
-- Name: ocr_training_build; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ocr_training_build (
    id uuid NOT NULL,
    kind text DEFAULT 'build'::text NOT NULL,
    requested_by uuid NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    policy_id text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    finished_at timestamp with time zone,
    samples_added integer,
    skipped integer,
    error_type text,
    CONSTRAINT ck_ocr_training_kind CHECK ((kind = ANY (ARRAY['build'::text, 'purge'::text]))),
    CONSTRAINT ck_ocr_training_status CHECK ((status = ANY (ARRAY['pending'::text, 'done'::text, 'failed'::text])))
);


--
-- Name: ocr_training_sample; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ocr_training_sample (
    id uuid NOT NULL,
    build_id uuid NOT NULL,
    field_id uuid NOT NULL,
    verified_at timestamp with time zone NOT NULL,
    version_id uuid NOT NULL,
    file_stem text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    purged_at timestamp with time zone
);


--
-- Name: ocr_word; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ocr_word (
    id bigint NOT NULL,
    version_id uuid NOT NULL,
    page_no integer DEFAULT 0 NOT NULL,
    char_start integer NOT NULL,
    char_end integer NOT NULL,
    x0 double precision NOT NULL,
    y0 double precision NOT NULL,
    x1 double precision NOT NULL,
    y1 double precision NOT NULL,
    confidence double precision,
    CONSTRAINT ck_ocr_word_span CHECK ((char_end > char_start))
);


--
-- Name: ocr_word_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.ocr_word ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.ocr_word_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: organization; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.organization (
    id uuid NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: party; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.party (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    role text NOT NULL,
    display_name text NOT NULL,
    aadhaar_last4 text,
    ncrb_reference text,
    external_reference text,
    recorded_by uuid,
    recorded_at timestamp with time zone DEFAULT now(),
    withdrawn_by uuid,
    withdrawn_at timestamp with time zone,
    CONSTRAINT ck_party_aadhaar_last4 CHECK ((aadhaar_last4 ~ '^[0-9]{4}$'::text)),
    CONSTRAINT ck_party_external_reference CHECK (((length(btrim(external_reference)) >= 1) AND (length(btrim(external_reference)) <= 60))),
    CONSTRAINT ck_party_ncrb_reference CHECK (((length(btrim(ncrb_reference)) >= 1) AND (length(btrim(ncrb_reference)) <= 60))),
    CONSTRAINT ck_party_role CHECK ((role = ANY (ARRAY['accused'::text, 'victim'::text, 'witness'::text, 'complainant'::text, 'other'::text]))),
    CONSTRAINT ck_party_withdrawn CHECK (((withdrawn_by IS NULL) = (withdrawn_at IS NULL)))
);


--
-- Name: passkey_credential; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.passkey_credential (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    credential_id bytea NOT NULL,
    public_key bytea NOT NULL,
    sign_count bigint DEFAULT '0'::bigint NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone
);


--
-- Name: password_reset; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_reset (
    token_hash bytea NOT NULL,
    user_id uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL
);


--
-- Name: policy_decision; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.policy_decision (
    seq bigint NOT NULL,
    decided_at timestamp with time zone DEFAULT now() NOT NULL,
    subject_user_id uuid NOT NULL,
    subject_post_id uuid NOT NULL,
    resource_type text NOT NULL,
    resource_id text NOT NULL,
    action text DEFAULT 'read'::text NOT NULL,
    effect text NOT NULL,
    policy_id text NOT NULL,
    policy_version integer NOT NULL,
    rule_id text NOT NULL,
    correlation_id text,
    CONSTRAINT ck_policy_decision_effect CHECK ((effect = ANY (ARRAY['allow'::text, 'deny'::text])))
);


--
-- Name: policy_decision_seq_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.policy_decision ALTER COLUMN seq ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.policy_decision_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: post; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.post (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    jurisdiction_id uuid NOT NULL,
    title text NOT NULL,
    is_administrative boolean DEFAULT false NOT NULL,
    is_reviewer boolean DEFAULT false NOT NULL,
    kind text NOT NULL,
    rank smallint,
    rank_code text,
    CONSTRAINT ck_post_kind CHECK ((kind = ANY (ARRAY['io'::text, 'writer'::text, 'sho'::text, 'malkhana'::text, 'sdpo'::text, 'sp'::text, 'dig'::text, 'fsl'::text, 'prosecutor'::text, 'court'::text, 'unit_admin'::text, 'auditor'::text, 'reviewer'::text, 'records_officer'::text])))
);


--
-- Name: processing_job; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.processing_job (
    id uuid NOT NULL,
    document_version_id uuid NOT NULL,
    stage text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    idempotency_key text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    provider text,
    maturity text,
    error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    output_ref text
);


--
-- Name: recovery_code; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recovery_code (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    code_hash bytea NOT NULL,
    used_at timestamp with time zone
);


--
-- Name: redaction_manifest; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.redaction_manifest (
    id uuid NOT NULL,
    derivative_version_id uuid NOT NULL,
    parent_version_id uuid NOT NULL,
    case_id uuid NOT NULL,
    salt text NOT NULL,
    manifest_hash text NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: redaction_region; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.redaction_region (
    id bigint NOT NULL,
    manifest_id uuid NOT NULL,
    page_no integer DEFAULT 0 NOT NULL,
    x0 double precision NOT NULL,
    y0 double precision NOT NULL,
    x1 double precision NOT NULL,
    y1 double precision NOT NULL,
    rule_id text NOT NULL,
    removed_hash text NOT NULL,
    CONSTRAINT ck_region_rect CHECK (((x1 > x0) AND (y1 > y0)))
);


--
-- Name: redaction_region_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.redaction_region ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.redaction_region_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: system_heartbeat; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_heartbeat (
    component text NOT NULL,
    beat_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: upload_chunk; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.upload_chunk (
    session_id uuid NOT NULL,
    idx integer NOT NULL,
    sha256 text NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_upload_chunk CHECK (((idx >= 0) AND (sha256 ~ '^[0-9a-f]{64}$'::text)))
);


--
-- Name: upload_session; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.upload_session (
    id uuid NOT NULL,
    case_id uuid NOT NULL,
    user_id uuid NOT NULL,
    filename text,
    size bigint NOT NULL,
    chunk_size integer NOT NULL,
    doc_class text NOT NULL,
    level smallint,
    status text DEFAULT 'open'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    content_sha256 text,
    finished_at timestamp with time zone,
    refusal text,
    version_id uuid,
    duplicate boolean,
    CONSTRAINT ck_upload_completed CHECK (((status <> 'completed'::text) OR (version_id IS NOT NULL))),
    CONSTRAINT ck_upload_digest CHECK (((content_sha256 IS NULL) OR (content_sha256 ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT ck_upload_name_cleared CHECK (((status = 'open'::text) OR (filename IS NULL))),
    CONSTRAINT ck_upload_size CHECK (((size > 0) AND (chunk_size > 0))),
    CONSTRAINT ck_upload_status CHECK ((status = ANY (ARRAY['open'::text, 'completed'::text, 'cancelled'::text, 'refused'::text, 'expired'::text])))
);


--
-- Name: version_progress; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.version_progress (
    version_id uuid NOT NULL,
    stage text NOT NULL,
    pages_done integer DEFAULT 0 NOT NULL,
    pages_total integer,
    starts integer DEFAULT 0 NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    stage_started_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_progress_pages CHECK (((pages_done >= 0) AND ((pages_total IS NULL) OR (pages_done <= pages_total))))
);


--
-- Name: version_signature; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.version_signature (
    id uuid NOT NULL,
    version_id uuid NOT NULL,
    value text NOT NULL,
    algorithm text NOT NULL,
    provider text NOT NULL,
    maturity text NOT NULL,
    case_id uuid NOT NULL,
    document_id uuid NOT NULL,
    content_sha256 text NOT NULL,
    actor_id uuid NOT NULL,
    signed_at text NOT NULL,
    content_sha3_512 character varying(128),
    key_id character varying(16),
    CONSTRAINT ck_signature_digest_length CHECK ((length(content_sha256) = 64))
);


--
-- Name: audit_checkpoint seq; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_checkpoint ALTER COLUMN seq SET DEFAULT nextval('public.audit_checkpoint_seq_seq'::regclass);


--
-- Data for Name: access_grant; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.access_grant (id, grantee_id, case_id, purpose, expires_at, granted_by, revoked_at, created_at, post_id, kind) FROM stdin;
6dcf1204-b3e3-4a9f-8491-d2da18e7cf15	e4390a98-2bd9-4dae-b0f4-dd4dabc3eed9	bebb4efc-7445-464b-91bc-b693886e2b10	charge	2027-01-13 05:20:50.883212+00	10905888-2fe3-41e3-95ba-b5ff047105a9	\N	2026-12-14 05:20:50.884683+00	061711a0-d203-442d-aef1-13a59ccc6213	read
344efdf7-d897-4aac-bc3a-504a1b43d8a4	14b68f83-6cac-4a1f-a058-69e3c4a458cf	42a14bbb-2edb-44ce-8aa3-67e938c9a303	Prosecution after the chargesheet was filed	2031-12-18 22:15:43.924575+00	5843b920-6d1f-4690-883b-1c65babd9582	\N	2026-12-19 22:15:43.925729+00	c6685852-def2-4153-a21e-7be136dbc5cb	prosecution
\.


--
-- Data for Name: administrative_order; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.administrative_order (id, kind, reference, object_type, object_id, jurisdiction_ids, issued_by, at) FROM stdin;
\.


--
-- Data for Name: administrative_proposal; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.administrative_proposal (id, kind, payload, order_reference, proposed_by, proposed_at, expires_at, status, decided_by, decided_at) FROM stdin;
\.


--
-- Data for Name: alembic_version; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.alembic_version (version_num) FROM stdin;
0036_exploring_is_personal
\.


--
-- Data for Name: anchor_record; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.anchor_record (seq, case_id, document_id, version_id, content_sha256, actor_id, action, utc_ts, prev_row_hash, row_hash) FROM stdin;
1	bebb4efc-7445-464b-91bc-b693886e2b10	26081550-b247-43d3-92f3-d497eae44df3	ff45ab4f-e632-47d1-b7d7-81e52e521503	3a91f1be685926eb3679d061887c64625f377f8befdd351ec65be53ceb979b02	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-14 05:08:59.784812+00	0000000000000000000000000000000000000000000000000000000000000000	2885bbbe758283bd06a2c4d789e11f371b67939bbffbaa895ec4ddc7f5997c7b
2	bebb4efc-7445-464b-91bc-b693886e2b10	26081550-b247-43d3-92f3-d497eae44df3	a9c993f6-f885-475a-9234-565cc455bda3	cccb253923ce4241cda8aeda88e8f6a4c5625f201f89e180f2ec2cbaa4ab1a4f	10905888-2fe3-41e3-95ba-b5ff047105a9	anchor	2026-12-14 05:13:23.199599+00	2885bbbe758283bd06a2c4d789e11f371b67939bbffbaa895ec4ddc7f5997c7b	a9319da2706bd96d8d5444ce2ef539e65fe83d68d20272af1b4c2a8ea0038adc
3	bebb4efc-7445-464b-91bc-b693886e2b10	746c1732-1778-443c-8b11-b15d61565b02	2c228ed0-a6b6-4316-a417-b48052ebc136	39cad662ae26ca339aebdce12d5e6302e31de5d9c0ae54dc8795435b60ea331f	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 10:39:45.555997+00	a9319da2706bd96d8d5444ce2ef539e65fe83d68d20272af1b4c2a8ea0038adc	d0143a69864d78923c491db0afe4eaa64ff216750cc467922bac1f1b7b4dfaa8
4	bebb4efc-7445-464b-91bc-b693886e2b10	746c1732-1778-443c-8b11-b15d61565b02	2c228ed0-a6b6-4316-a417-b48052ebc136	3357304b0cbe81d841baabd36a775c1c8a2b741ce50effcf1fbb02a19c9bf794	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 10:39:45.555997+00	d0143a69864d78923c491db0afe4eaa64ff216750cc467922bac1f1b7b4dfaa8	5f75ec7c66e983da6f0cf8733ffbc2289431da3ed5e14b0f48249c0ffe3c11af
5	6113afa2-2e96-41a5-b843-4c50f0285815	1643d567-68f2-42e9-8176-0e13b5922dc1	892a22f5-d3a2-44f9-bc4a-116192a82040	b6d9b896d81a724496b2f2480d469ea54ec0099872f832c54ed119e28370ec3f	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:02.834309+00	5f75ec7c66e983da6f0cf8733ffbc2289431da3ed5e14b0f48249c0ffe3c11af	5bde288ba0d40794bb157207982d1ad7f13e84e74c090d6e05bbded91383f7ae
6	6113afa2-2e96-41a5-b843-4c50f0285815	1643d567-68f2-42e9-8176-0e13b5922dc1	892a22f5-d3a2-44f9-bc4a-116192a82040	25e45a6b666d1c5b7245ed48a0c4aea81532793a95fc47de8525b6f641d57ae9	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:02.834309+00	5bde288ba0d40794bb157207982d1ad7f13e84e74c090d6e05bbded91383f7ae	374e97e58c6bc80a41a20d779248756177c01172e71ffec0b0f7990293a50c7e
7	6113afa2-2e96-41a5-b843-4c50f0285815	4c82a8a0-196b-4788-9822-e47556dec918	f21c1fca-97e7-4481-8117-b3e9b4911467	3fd856ac99a95111ad63f52a79907ba103c760d61f22d84d59975117759592d0	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:04.032398+00	374e97e58c6bc80a41a20d779248756177c01172e71ffec0b0f7990293a50c7e	e3bce2c267d55edcb7603f2df73acf98d440569401811072ff73c2d23b36fbf3
8	6113afa2-2e96-41a5-b843-4c50f0285815	4c82a8a0-196b-4788-9822-e47556dec918	f21c1fca-97e7-4481-8117-b3e9b4911467	0d85a10291e3879185b29b8101e7d60bec8efe78ce1fbbfd9b2ee28982ca278a	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:04.032398+00	e3bce2c267d55edcb7603f2df73acf98d440569401811072ff73c2d23b36fbf3	5e4f89191f0e3b083f8467caa71bfd8e4a97f3acebe3c005f5edc368d11a7ae1
9	6113afa2-2e96-41a5-b843-4c50f0285815	59f7aeaf-f2b9-4749-9870-f2ee983596cd	f73433d7-f339-468a-a239-eca7a4da2c67	d5e256799fc519fb344d3a9f01239fd6858ebf99283c089789e6510edd78bfd0	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:04.942285+00	5e4f89191f0e3b083f8467caa71bfd8e4a97f3acebe3c005f5edc368d11a7ae1	3575d52f3c3abb1198c3928477554bcf816d42abca7ec9f5fd918972260c259f
10	6113afa2-2e96-41a5-b843-4c50f0285815	59f7aeaf-f2b9-4749-9870-f2ee983596cd	f73433d7-f339-468a-a239-eca7a4da2c67	37af60cad94ae96a1d437b6cb8a4523cb9c7f920797c9400dbaa383ef74b0637	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:04.942285+00	3575d52f3c3abb1198c3928477554bcf816d42abca7ec9f5fd918972260c259f	54398ead7686c3568fdfc04c6f351cc9f1130565c9b64e43e36023308e2581d8
11	6113afa2-2e96-41a5-b843-4c50f0285815	99e739ed-a669-41ed-9ad5-6e43538693da	07683782-d97d-4c8f-930e-390d169ec3d5	d603a61e1a6ecabc95a8e277d8e8f5e671189925d98f9f8e311495246f0d6456	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:05.831823+00	54398ead7686c3568fdfc04c6f351cc9f1130565c9b64e43e36023308e2581d8	88cb4b9b4a1d4abe41a8569898e3ffea707d3fe6a128a07ef3731ff5b6bdf6c7
12	6113afa2-2e96-41a5-b843-4c50f0285815	99e739ed-a669-41ed-9ad5-6e43538693da	07683782-d97d-4c8f-930e-390d169ec3d5	54199ef892064b0a542c92648c05814e0263b98c8615327899ade75e6feb2f1a	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:05.831823+00	88cb4b9b4a1d4abe41a8569898e3ffea707d3fe6a128a07ef3731ff5b6bdf6c7	80019c7a235faaf430ade7eef80892b02ef8c1ef811fb59990cd09e436917d4e
13	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	a84ea914-2015-4532-b22b-2d2cd4ce029f	c907702b-a877-454c-aeaa-35b42f8607cc	2b8d6ee2624c4a158bc8732cb2476bdf9743c8cff99fdb390615ec3b8d4db6f3	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:16.54368+00	80019c7a235faaf430ade7eef80892b02ef8c1ef811fb59990cd09e436917d4e	ab9c51f5fda0f4c2a744a1a0dfce26d9ff8486052cce46c87c5b4605d55ee0e6
14	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	a84ea914-2015-4532-b22b-2d2cd4ce029f	c907702b-a877-454c-aeaa-35b42f8607cc	346ca54254a76bda1670a6c8f63d347732eabfbf237258909bb8c5b7562c58c2	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:16.54368+00	ab9c51f5fda0f4c2a744a1a0dfce26d9ff8486052cce46c87c5b4605d55ee0e6	fef867d1668213fd1e2fad269919378f2a40f239ba95867ef48307f49f7a4a05
15	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	1e81b8d7-fcbc-4283-8c26-b44be65f29e3	3f4aa017-f14d-4eef-819e-19745760b3f2	d52c9f9832d88f0823ff422dcea0bf707670cebb90a7a0d673f435ee08db762b	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:17.715491+00	fef867d1668213fd1e2fad269919378f2a40f239ba95867ef48307f49f7a4a05	0cb7de4d971f4530bc8e18ee8d9245a493fd5cb81eb3a292af3a60e3519d9185
16	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	1e81b8d7-fcbc-4283-8c26-b44be65f29e3	3f4aa017-f14d-4eef-819e-19745760b3f2	985852966f70eaa9b4a4c975e71f80ce69f3383c6b979f0dbda65fee7429c15c	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:17.715491+00	0cb7de4d971f4530bc8e18ee8d9245a493fd5cb81eb3a292af3a60e3519d9185	fad0c3d888abd805dcda72b982ca7431cd622dfa1b0233272f2b96ff873f83f5
17	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	89499d59-b3b4-4ed0-9796-22b0243321f8	97477ae5-15b2-4281-8d9d-07c0052537d1	874669063f361db28ef501fd77c573f032c1fd7e45676eb41bc6e3ce3364ba5d	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:28.416102+00	fad0c3d888abd805dcda72b982ca7431cd622dfa1b0233272f2b96ff873f83f5	d42eb78be7e5276dfd5ef7731c0b33d244b495ce0457bf71c40742c375b4e6db
18	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	89499d59-b3b4-4ed0-9796-22b0243321f8	97477ae5-15b2-4281-8d9d-07c0052537d1	f6542451c384ec3fd72a7909f53d7dd2dd074375d4a24a4955271dfb405fd80c	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:28.416102+00	d42eb78be7e5276dfd5ef7731c0b33d244b495ce0457bf71c40742c375b4e6db	453ec08a065636e30e802e4dc893b64fc118db9036e67274ac8c55e320204e75
19	589797f6-d2e6-4093-bdfd-edbfcb46480a	5ffa2da8-b236-4cee-89d2-811463387e16	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	fe3c59111bf2d878ebb581a19f9e5bbdea9863eb3c6086acabbcf1cf76992e9c	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:29.060578+00	453ec08a065636e30e802e4dc893b64fc118db9036e67274ac8c55e320204e75	43d716efdf970017b3da818c7b57f3a646cabf6afd69db8d2d9e544f1eedd219
20	589797f6-d2e6-4093-bdfd-edbfcb46480a	5ffa2da8-b236-4cee-89d2-811463387e16	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	49c0cbb1bbe46239c625c0828e7dbf60ebaf97e2a15e911d52d70ad075dfb2ff	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:29.060578+00	43d716efdf970017b3da818c7b57f3a646cabf6afd69db8d2d9e544f1eedd219	93f38894c015b6523c0156b21bbac1a62f9b981859eda308d1ffa2bba2ebae7c
21	589797f6-d2e6-4093-bdfd-edbfcb46480a	51da56fb-62a3-45fd-bfe2-e75b457861a5	75c44d4d-6c56-455a-81a2-15089c17f214	1c3bbb9e10a13ab5d856728e6889d6b7f0a310fb2f7be3b45496f04f2ed40975	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:29.788224+00	93f38894c015b6523c0156b21bbac1a62f9b981859eda308d1ffa2bba2ebae7c	2bdfdaaf75cf3c81bdd88f81b012fe88d648f09d954eaa7b95e8d61709f54519
22	589797f6-d2e6-4093-bdfd-edbfcb46480a	51da56fb-62a3-45fd-bfe2-e75b457861a5	75c44d4d-6c56-455a-81a2-15089c17f214	2e566945d7f7c5e977667db749eaaaffe626daa74e47b2a4d6234c7ce68d21d9	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:29.788224+00	2bdfdaaf75cf3c81bdd88f81b012fe88d648f09d954eaa7b95e8d61709f54519	b18b8c2a3a6ec03f7bc1764f5c8f0f943b9c9acf38984dafda3815b46e62ec49
23	42a14bbb-2edb-44ce-8aa3-67e938c9a303	e9f9bee0-b0ac-42f2-b224-c720d44585bc	b00752b8-b2bc-407d-84a1-2752de7c3487	c13eb84ce3a94c8d5a6887b851e6027c2de105345f1f58062a70a9c3d013ffad	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:40.484779+00	b18b8c2a3a6ec03f7bc1764f5c8f0f943b9c9acf38984dafda3815b46e62ec49	fa1412205f546228cf6c9eb7dae77bfebd46dded9ddebf602bcbd4e48f200118
24	42a14bbb-2edb-44ce-8aa3-67e938c9a303	e9f9bee0-b0ac-42f2-b224-c720d44585bc	b00752b8-b2bc-407d-84a1-2752de7c3487	41d134e9312eba73a636798285d5951f2ded7f0e2b44020da5e97d0ce5013e34	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:40.484779+00	fa1412205f546228cf6c9eb7dae77bfebd46dded9ddebf602bcbd4e48f200118	3ff08a0f397ad38c5956ac70a5e3974fcea3a509b3df8e8bec070caf10670dca
25	42a14bbb-2edb-44ce-8aa3-67e938c9a303	fdc0441d-7bd2-4864-bec2-a040a76f126f	cff3109f-15c4-465f-a098-bc1b2c6838cf	c0fb2f3a98ef0cace251bbc3e81441e1de3bed5ef80d35b56f1a9e5e45f0ab48	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:41.183829+00	3ff08a0f397ad38c5956ac70a5e3974fcea3a509b3df8e8bec070caf10670dca	b9c0c68f3fbd2a9144de4689d2ddfc8133d0f19e1df8fad4e473ab64fe224883
26	42a14bbb-2edb-44ce-8aa3-67e938c9a303	fdc0441d-7bd2-4864-bec2-a040a76f126f	cff3109f-15c4-465f-a098-bc1b2c6838cf	53d7b6aa14bacbe071b9619d0c88049ac326cca826c81f86f805c79b0bb4a1b3	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:41.183829+00	b9c0c68f3fbd2a9144de4689d2ddfc8133d0f19e1df8fad4e473ab64fe224883	2ac5eb27840a4523d972d27f3d169c3b84441731a7907b0fa1e73fa1cbb72697
29	42a14bbb-2edb-44ce-8aa3-67e938c9a303	ba7a062d-4ec8-4761-b437-0c8fe23d5b04	8f8c39a4-0bf4-4a59-88be-17434203e303	94dfea88c63a4faf0f28c5943acca626bfbbbda74ea03887fc30590bec636106	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:42.439765+00	97d018d7c5e1a1f5dd70f2216e55170ce584f089b431fc551df4e0a182cb123b	e904bba84388daded2a2596ea0b5a1babd2ae2d2f6f4deb040d760662d6f1ba3
30	42a14bbb-2edb-44ce-8aa3-67e938c9a303	ba7a062d-4ec8-4761-b437-0c8fe23d5b04	8f8c39a4-0bf4-4a59-88be-17434203e303	ff2d687307a97a854bcd7910b968ce93cf58bd14f007d79ff45c179709f8b91a	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:42.439765+00	e904bba84388daded2a2596ea0b5a1babd2ae2d2f6f4deb040d760662d6f1ba3	6f0493de2429727c19d2d897654e4b6c456899594c817074b574648ef2178897
31	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	0e727c23-59d9-4b86-ad29-d9cd9fd51a58	0c762b2e-0e16-4b20-b373-0056ada4d4c6	dd73ddd8673a8cec4f895d4697b599fed64067fc1e3c245417fe44ed71959f0d	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:53.119544+00	6f0493de2429727c19d2d897654e4b6c456899594c817074b574648ef2178897	28f407003233249f38bb1e127ca5b79127ae73fd8fb9afb41707b048db1f9913
32	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	0e727c23-59d9-4b86-ad29-d9cd9fd51a58	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0e0eceea45cfec518c19580fe24323d2fcc1421d5b9619e7f51ada9c3ad4d4d9	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:53.119544+00	28f407003233249f38bb1e127ca5b79127ae73fd8fb9afb41707b048db1f9913	5afde51ba8d0cead847603698ca56cf66a6abcc0b39f02528c70774152473d0d
27	42a14bbb-2edb-44ce-8aa3-67e938c9a303	9c83189e-ffaa-4b7f-befb-b2ea928b265d	f60148b6-7257-4386-903a-eff07af5ea0c	23333cb591b577a0ec661274c2ade59f62fb186a3f98958acf6ed89dd8582945	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:41.804878+00	2ac5eb27840a4523d972d27f3d169c3b84441731a7907b0fa1e73fa1cbb72697	709bb9c18f55798f6337ea4e6300af9739d4dfaf8c39b4039a8e159f14ca6479
28	42a14bbb-2edb-44ce-8aa3-67e938c9a303	9c83189e-ffaa-4b7f-befb-b2ea928b265d	f60148b6-7257-4386-903a-eff07af5ea0c	48e9089d45f09e7a4b78812c419dfc66e3a94da071cdf2ff2d5da540c319aac4	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:41.804878+00	709bb9c18f55798f6337ea4e6300af9739d4dfaf8c39b4039a8e159f14ca6479	97d018d7c5e1a1f5dd70f2216e55170ce584f089b431fc551df4e0a182cb123b
33	65be8a71-0002-4e35-9e40-cb6b7888169d	da241094-dbfb-4cb4-8db2-ffee1cf184d7	005897f9-cbb7-4fce-af15-d00824587e37	9e0cda429ea261fc04deb26e2751526ba0bb63a6d6c0f6eb8c13bb44ab627071	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:15:53.747488+00	5afde51ba8d0cead847603698ca56cf66a6abcc0b39f02528c70774152473d0d	67d6c12e388f47b4da7128acbfe9161e5108c85f4ec02b4b779f79712869c524
34	65be8a71-0002-4e35-9e40-cb6b7888169d	da241094-dbfb-4cb4-8db2-ffee1cf184d7	005897f9-cbb7-4fce-af15-d00824587e37	7964abbdd2452c617e64ff69154cc4c1626ff2faec9d112b9aad544b08953368	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:15:53.747488+00	67d6c12e388f47b4da7128acbfe9161e5108c85f4ec02b4b779f79712869c524	b3d92756ce7ad0a9d119c16a73e291f54cf10089d62b043e6b4ef19df104c841
35	42a70726-fcc7-429f-8bab-cde0d2f41183	8802f4f6-ccbf-4e06-bf8c-2f4086a45320	a90b75d7-46a2-4770-81da-aca9d369d5df	1a72a986e8d57d7e29442287865f975cf7f0c31b56805905896907da7efe1fd3	00000000-0000-4000-8000-00000000d1ce	anchor	2026-12-19 22:16:04.398108+00	b3d92756ce7ad0a9d119c16a73e291f54cf10089d62b043e6b4ef19df104c841	cc33bab8623d9d085e08b2299a9b28cf38cfcf1dcbf13a064b2dae1a2f517932
36	42a70726-fcc7-429f-8bab-cde0d2f41183	8802f4f6-ccbf-4e06-bf8c-2f4086a45320	a90b75d7-46a2-4770-81da-aca9d369d5df	63d5232edd1b025cd01eb3262bdaa8ed53da6b25d81db027a4d3ba322a480414	00000000-0000-4000-8000-00000000d1ce	anchor_original	2026-12-19 22:16:04.398108+00	cc33bab8623d9d085e08b2299a9b28cf38cfcf1dcbf13a064b2dae1a2f517932	b3fe3b7abd26e163de94285ab3f78a0c1754fa78765bac73fef3b344209543a4
\.


--
-- Data for Name: app_user; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.app_user (id, post_id, display_name, clearance_level, clearance_valid_to, is_active, email, password_hash, created_at, last_login_at, failed_attempts, locked_until, require_second_factor, password_changed_at, must_change_password, is_demo, may_explore) FROM stdin;
00000000-0000-4000-8000-00000000d1ce	\N	Ordin pipeline (automated)	0	\N	f	\N	\N	2026-12-13 19:01:52.030652+00	\N	0	\N	f	\N	f	f	f
e4390a98-2bd9-4dae-b0f4-dd4dabc3eed9	061711a0-d203-442d-aef1-13a59ccc6213	Aayushraj Wadke	3	\N	t	\N	\N	2026-12-13 21:14:13.069751+00	\N	0	\N	f	\N	f	f	f
5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	Arvind Deshpande	3	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	Meera Kulkarni	2	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
3935c967-9a6d-4f09-8969-0c9cdd53c892	8c8481f0-9a83-4b35-883b-77d23f35ba94	Kiran Pawar	1	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
c1a59bb9-9b71-4189-8214-677fefb124ce	7807a5b6-9146-4ddf-a743-60ca3f017776	Sanjay Jadhav	1	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	Imran Shaikh	2	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
1b1684fa-e567-4084-9781-7749646176c0	526f2152-b347-4075-9349-13dd46fba51e	Geeta More	2	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
bd1eeb2d-a217-4c8d-a815-864552170075	cd621d6e-ebb1-4e4a-a1f5-7ea79c3d113a	Rajesh Thakur	2	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
fcf1cd6d-dfdc-454c-8180-da55d6eed9ba	e855439f-58ce-4a69-af81-a88aa182d837	Farah Khan	2	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
5c912212-fc67-47d3-b6d6-58350519b7fe	0c3eda85-27b5-4a48-bff4-2eb54015c466	Vikram Rane	2	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
26cda512-b3d1-4c9a-956f-7692af24abf5	3f1d7caf-eb60-4d75-a708-00398bddd7ef	Lata Menon	2	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
3ab23e01-8de8-4b5d-889f-ca1fae31d4b7	d56de590-3dbd-49e5-8b7a-b02a6ee767e4	Nikhil Joshi	1	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
14b68f83-6cac-4a1f-a058-69e3c4a458cf	c6685852-def2-4153-a21e-7be136dbc5cb	Rohini Sawant	2	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
deb93188-3b04-4e92-8527-0ee34fe5932b	566bb187-851a-4b5a-83fe-d9f17653aa2a	Anil Gokhale	1	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
07bcfeed-b356-495b-b812-f11a8b257cfc	effde548-1355-4854-87c4-c81117c8a0b4	Pooja Naik	1	\N	t	\N	\N	2026-12-19 22:15:01.052487+00	\N	0	\N	f	\N	f	t	f
10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	Administrator	3	\N	t	\N	\N	2026-12-13 19:01:30.114644+00	\N	0	\N	f	\N	f	f	f
\.


--
-- Data for Name: audit_checkpoint; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.audit_checkpoint (seq, row_hash, signed_at, key_id, signature) FROM stdin;
\.


--
-- Data for Name: audit_event; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.audit_event (seq, case_id, actor_id, action, object_type, object_id, utc_ts, prev_row_hash, row_hash) FROM stdin;
2	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	case_created	case_record	bebb4efc-7445-464b-91bc-b693886e2b10	2026-12-13 21:18:09.051011+00	0000000000000000000000000000000000000000000000000000000000000000	7742a892f4a280f6b591c1534d58cd4dc55a4a792b7d3088f36cf94d287d977a
34	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_uploaded	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:08:55.329581+00	7742a892f4a280f6b591c1534d58cd4dc55a4a792b7d3088f36cf94d287d977a	863612e56f0ba87ba3df02e3744d75d2cbd38cfa923fea115d4fc50a078263cb
35	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:08:58.523044+00	863612e56f0ba87ba3df02e3744d75d2cbd38cfa923fea115d4fc50a078263cb	e7bc377c058ee9336e2729ada95b36e7ec5622bf539d5e27ccb9caa3bd5fed6e
36	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:09:15.093423+00	e7bc377c058ee9336e2729ada95b36e7ec5622bf539d5e27ccb9caa3bd5fed6e	cd5ab7b547a3ba4c9d4ba3c951a19cf9834c1a9ba4142d52e21717965c193f74
37	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:10:00.016187+00	cd5ab7b547a3ba4c9d4ba3c951a19cf9834c1a9ba4142d52e21717965c193f74	a1e4eed02be61ec008397e8e50c67106faf6a1911df9fd4827365924f783e3fa
38	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:12:40.716527+00	a1e4eed02be61ec008397e8e50c67106faf6a1911df9fd4827365924f783e3fa	f963d57f4872063fb1ee3de196487e67aa11cb37e8f2960c88827b3a5936ab4a
39	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:13:14.832089+00	f963d57f4872063fb1ee3de196487e67aa11cb37e8f2960c88827b3a5936ab4a	2ca24e47cc21491a9eb244ec74c68bfd907b1f7b7b9925f3c099ad644a6a58e9
40	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:13:19.066535+00	2ca24e47cc21491a9eb244ec74c68bfd907b1f7b7b9925f3c099ad644a6a58e9	5dccada5ff6cf8483e0a23b5a6f593d91fc187c61b73d1faefaad4ea16bf6e6a
41	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	version_created	document_version	a9c993f6-f885-475a-9234-565cc455bda3	2026-12-14 05:13:23.199599+00	5dccada5ff6cf8483e0a23b5a6f593d91fc187c61b73d1faefaad4ea16bf6e6a	7d4af19c064fb070d3b7df167f6c45f67bf45b5623610ea9e65f469289388007
42	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	a9c993f6-f885-475a-9234-565cc455bda3	2026-12-14 05:13:23.827653+00	7d4af19c064fb070d3b7df167f6c45f67bf45b5623610ea9e65f469289388007	816fa626e50c1687bde9f874e056140555d7ca80ebd2c9a5c08856ab3edbb816
43	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_exported	version	a9c993f6-f885-475a-9234-565cc455bda3	2026-12-14 05:13:29.622942+00	816fa626e50c1687bde9f874e056140555d7ca80ebd2c9a5c08856ab3edbb816	cee2a8f7a554df1e06002249f584757f6d308f344e7b672f929443b9fe4fd2dd
44	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	case_state_changed	case_record	bebb4efc-7445-464b-91bc-b693886e2b10	2026-12-14 05:13:47.600374+00	cee2a8f7a554df1e06002249f584757f6d308f344e7b672f929443b9fe4fd2dd	5bf3763ed481183bf87e1c99a0719ae75428b2e2fe4de0e2a56451897ede17f0
45	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:25.275956+00	5bf3763ed481183bf87e1c99a0719ae75428b2e2fe4de0e2a56451897ede17f0	b25b3ec3ad26b208b987e4ece9736b5b49be15c59cd36908b8ad0efcb8027893
46	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	322a0bdd-b033-4afa-b249-29018992afae	2026-12-14 05:14:34.245158+00	b25b3ec3ad26b208b987e4ece9736b5b49be15c59cd36908b8ad0efcb8027893	f6c65b84c4e2730e85daeb72fb73fcc09e86a41b6828c1717d91a3021d8f01aa
47	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:34.792578+00	f6c65b84c4e2730e85daeb72fb73fcc09e86a41b6828c1717d91a3021d8f01aa	6c57c170f24991725b9addb951c393ce741e7f4706674cba340f9ce7def424fc
48	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:38.905317+00	6c57c170f24991725b9addb951c393ce741e7f4706674cba340f9ce7def424fc	d09f9fd8f068f46afda0a759510288c120c200b14ddfaf034c9a02772279c970
49	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	d1f50d96-35a5-4e12-8905-b6dad90d879a	2026-12-14 05:14:40.928146+00	d09f9fd8f068f46afda0a759510288c120c200b14ddfaf034c9a02772279c970	ab5aff7de4a2d583750068a89f814a84daa0f31febb49984c7abaf08d0513b8c
50	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:41.23149+00	ab5aff7de4a2d583750068a89f814a84daa0f31febb49984c7abaf08d0513b8c	933d916f8890115a057941cc30d4601e25353e9ee6757ed00c99d095d22bd8fd
51	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:43.544577+00	933d916f8890115a057941cc30d4601e25353e9ee6757ed00c99d095d22bd8fd	81b0e9a7f5b3145749cf3449321e95de1214f9aa1a08b9a4a5939d9623f37ba4
52	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	644aca4d-b82f-44af-9196-2954c9e35eb4	2026-12-14 05:14:45.355225+00	81b0e9a7f5b3145749cf3449321e95de1214f9aa1a08b9a4a5939d9623f37ba4	fb1fe98a9c085364ead140480004aa873796cf733fc1b0614528baae875bd5da
53	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:45.700157+00	fb1fe98a9c085364ead140480004aa873796cf733fc1b0614528baae875bd5da	010bd9b67f99ac41c25e3b610ea4a7b29e23d743867cab4d67de8fe5ea119f93
54	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:48.310558+00	010bd9b67f99ac41c25e3b610ea4a7b29e23d743867cab4d67de8fe5ea119f93	7aa66608f5c49ccfc51f187c094e8fc5a212756e19c0c91db8b8a4e5623ddc67
55	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	37674c34-6cf8-49a2-ac8a-bef845244905	2026-12-14 05:14:51.410593+00	7aa66608f5c49ccfc51f187c094e8fc5a212756e19c0c91db8b8a4e5623ddc67	404c4f04e9509d5bd6cd252cb83a71fe4b4b5136b492016804259b33e24ce124
56	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:51.704573+00	404c4f04e9509d5bd6cd252cb83a71fe4b4b5136b492016804259b33e24ce124	41c03f5895fdbf42d18d9983b098fcb0d40598ec44f20b445d819796580984d2
57	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:54.231975+00	41c03f5895fdbf42d18d9983b098fcb0d40598ec44f20b445d819796580984d2	e601f9bfc1c5e2f2691eeb4e41e43e33c90110f97c6c3c611ed14402aeab171e
61	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	43c67bbf-1e45-469c-954e-281f77149b64	2026-12-14 05:15:03.276779+00	e0980e8c084f4145a0dafd8a78bb2af0dbe880db3da5241796ecd3915444861b	6c8fe4c22dc1b03a335a3916cadd37d16b60695cace16c19eb226ba73a8aea63
62	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:03.679201+00	6c8fe4c22dc1b03a335a3916cadd37d16b60695cace16c19eb226ba73a8aea63	9b5048ab3b302d917149e4d00c00b4e2da76172583db69f6ea529969fdd62588
67	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	162c1fdb-3577-4eb3-8be1-6f57edd683e7	2026-12-14 05:15:16.895267+00	9975bd9b38e6702d1bdf8833079f8c6b08b75a43137526f09875040945c6c28b	3e4a3e6aa8205236190907cc096e7755d75c97823d3bbc4d19061fdffb64ba4a
70	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	d4f43f4c-1302-4917-9717-9c47d6bc5d59	2026-12-14 05:15:22.079016+00	f4c02c6b704c3d2048ec374c552331d113adb05e61f88912e0326cf1b7efa464	7628807916689aa1a2e8b6d796c74c1ac186927319ec6b36aae24e83f3e476b2
72	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:26.322086+00	38f9ad46e2fd1b0b1f38b72cd68f546841779ddcd189bbdbe92f72bfecaf97ad	c014e5e4b81399ebf59183e8ff8e63fcf8811968732655dca241e2b90e9d0367
58	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	391cf658-c0bd-4899-89b7-5301438df505	2026-12-14 05:14:56.696092+00	e601f9bfc1c5e2f2691eeb4e41e43e33c90110f97c6c3c611ed14402aeab171e	55a39405356dafc3ea40d13a7e6991ba9d1e8956f77264485e380490a71b2260
64	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	1a7e26ae-3559-417f-b94e-c0def5088874	2026-12-14 05:15:11.475183+00	27cb9eda9dcc3a077ac4535b98471f32edc7f034451fea5fd5f5a52f55ae1ae8	80b174145cdc0b236f557b5f98d43e746c2b81498b36a2e2418ae4c75b66db44
66	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:14.889594+00	e6b1c613fe87a5aa3f8d208731922dcdd8cc480e97a0dc852a4908d7ec880e24	9975bd9b38e6702d1bdf8833079f8c6b08b75a43137526f09875040945c6c28b
68	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:17.207738+00	3e4a3e6aa8205236190907cc096e7755d75c97823d3bbc4d19061fdffb64ba4a	fd95928f6cb17a42a71b8d072e72b95274f7b4e0bc45dfe94eea398a1f700602
71	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:22.679877+00	7628807916689aa1a2e8b6d796c74c1ac186927319ec6b36aae24e83f3e476b2	38f9ad46e2fd1b0b1f38b72cd68f546841779ddcd189bbdbe92f72bfecaf97ad
74	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:30.423307+00	8a5047ce550788d28f753f3a7bffe03389a21ae316389492fa84c4316c15719b	83112603965cba9b9c7f56ec249b68e34831fad786c95f6adbcded63b106bcce
77	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:17:13.244913+00	47c58a563bce16b82f03d0516a15299b5322a3e48b4609d0d963fd31e545e334	d89c1ac675b92aad0d753fa1d21b18c23685ee510198e195b7dbf54c21cdc27b
78	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	grant_issued	access_grant	6dcf1204-b3e3-4a9f-8491-d2da18e7cf15	2026-12-14 05:20:50.901354+00	d89c1ac675b92aad0d753fa1d21b18c23685ee510198e195b7dbf54c21cdc27b	f8102c16d81205f8d15f37f771980340050062290707f198807aed539c57c567
59	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:14:57.07549+00	55a39405356dafc3ea40d13a7e6991ba9d1e8956f77264485e380490a71b2260	f52124e36fbb547a35c4a25a35925ff723c6e20036437dd405c583eb40db39ff
60	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:00.131481+00	f52124e36fbb547a35c4a25a35925ff723c6e20036437dd405c583eb40db39ff	e0980e8c084f4145a0dafd8a78bb2af0dbe880db3da5241796ecd3915444861b
63	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:07.808626+00	9b5048ab3b302d917149e4d00c00b4e2da76172583db69f6ea529969fdd62588	27cb9eda9dcc3a077ac4535b98471f32edc7f034451fea5fd5f5a52f55ae1ae8
65	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:11.854266+00	80b174145cdc0b236f557b5f98d43e746c2b81498b36a2e2418ae4c75b66db44	e6b1c613fe87a5aa3f8d208731922dcdd8cc480e97a0dc852a4908d7ec880e24
73	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	field_verified	extracted_field	3d260cc9-1c89-45cf-ac01-686ee72e982a	2026-12-14 05:15:30.10114+00	c014e5e4b81399ebf59183e8ff8e63fcf8811968732655dca241e2b90e9d0367	8a5047ce550788d28f753f3a7bffe03389a21ae316389492fa84c4316c15719b
75	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:43.110217+00	83112603965cba9b9c7f56ec249b68e34831fad786c95f6adbcded63b106bcce	a8ee2be17304c5c76401bb7b1ad9e02437eb0dde5301e164d41eebcde1841107
76	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:49.311452+00	a8ee2be17304c5c76401bb7b1ad9e02437eb0dde5301e164d41eebcde1841107	47c58a563bce16b82f03d0516a15299b5322a3e48b4609d0d963fd31e545e334
69	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	ff45ab4f-e632-47d1-b7d7-81e52e521503	2026-12-14 05:15:19.942654+00	fd95928f6cb17a42a71b8d072e72b95274f7b4e0bc45dfe94eea398a1f700602	f4c02c6b704c3d2048ec374c552331d113adb05e61f88912e0326cf1b7efa464
79	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	upload_started	upload_session	252c1e50-225c-45be-aa7e-b952f95a6939	2026-12-19 10:39:35.505579+00	f8102c16d81205f8d15f37f771980340050062290707f198807aed539c57c567	4866011a2e14e2b71629ad4d1f8088042663b0e4998be9853b568d7f63e086a4
80	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_uploaded	document_version	2c228ed0-a6b6-4316-a417-b48052ebc136	2026-12-19 10:39:37.900333+00	4866011a2e14e2b71629ad4d1f8088042663b0e4998be9853b568d7f63e086a4	7f68a4c5026a0dcd6761431108d68cf46f8b20025ef66d058c7e475bb3ac33bd
81	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	2c228ed0-a6b6-4316-a417-b48052ebc136	2026-12-19 10:39:44.599619+00	7f68a4c5026a0dcd6761431108d68cf46f8b20025ef66d058c7e475bb3ac33bd	a920c8099d5b25defc9f44c1bdcda332fa01fda5a9583b6f6cec86ddba6660b8
82	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	2c228ed0-a6b6-4316-a417-b48052ebc136	2026-12-19 10:39:59.475058+00	a920c8099d5b25defc9f44c1bdcda332fa01fda5a9583b6f6cec86ddba6660b8	3f7e1c8d2f41f99c925013cd7dd405f2c15b5857d2b1ae5906dda9a6ae64a624
83	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	2c228ed0-a6b6-4316-a417-b48052ebc136	2026-12-19 10:41:19.599865+00	3f7e1c8d2f41f99c925013cd7dd405f2c15b5857d2b1ae5906dda9a6ae64a624	b915fb375adeb5ae9ff7fadb657d7c20d1a3ccb68c61667934b12b42da0138b7
84	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	2c228ed0-a6b6-4316-a417-b48052ebc136	2026-12-19 10:41:28.057076+00	b915fb375adeb5ae9ff7fadb657d7c20d1a3ccb68c61667934b12b42da0138b7	0d6d004ec2eb56ef21743f726dccef123e98144677aa1f3bec2cf5950b23f83e
85	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	2c228ed0-a6b6-4316-a417-b48052ebc136	2026-12-19 11:41:13.163805+00	0d6d004ec2eb56ef21743f726dccef123e98144677aa1f3bec2cf5950b23f83e	fd103b988801da54ac5738666980806a0286d019b3103ffb8eec9757623d74ee
86	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	2c228ed0-a6b6-4316-a417-b48052ebc136	2026-12-19 11:41:56.801149+00	fd103b988801da54ac5738666980806a0286d019b3103ffb8eec9757623d74ee	593f985be45af8d65a598383b6f6a3cff1cf004cb37c99dfd823e9de8d24952c
87	6113afa2-2e96-41a5-b843-4c50f0285815	5843b920-6d1f-4690-883b-1c65babd9582	case_created	case_record	6113afa2-2e96-41a5-b843-4c50f0285815	2026-12-19 22:15:01.459248+00	593f985be45af8d65a598383b6f6a3cff1cf004cb37c99dfd823e9de8d24952c	b9b2ef3ccc114ddfe43a688705241652276094b1b39904ac1999e5dd5459b8df
88	6113afa2-2e96-41a5-b843-4c50f0285815	5843b920-6d1f-4690-883b-1c65babd9582	assignment_changed	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:01.507665+00	b9b2ef3ccc114ddfe43a688705241652276094b1b39904ac1999e5dd5459b8df	76bfe9de583669508ef8ed40fdcc7cbdead16ee568aba8024ffc5f355a46597f
89	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	case_state_changed	case_record	6113afa2-2e96-41a5-b843-4c50f0285815	2026-12-19 22:15:01.797453+00	76bfe9de583669508ef8ed40fdcc7cbdead16ee568aba8024ffc5f355a46597f	05b853d703c59e9fc53c9dc24a3d337976311fefd89f440ba14b3b26665307fc
90	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	892a22f5-d3a2-44f9-bc4a-116192a82040	2026-12-19 22:15:02.448417+00	05b853d703c59e9fc53c9dc24a3d337976311fefd89f440ba14b3b26665307fc	108135bd5c0861e7e3ab8f7fdbef1bd737ba621aebe63605b010e794f5af13eb
91	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	f21c1fca-97e7-4481-8117-b3e9b4911467	2026-12-19 22:15:02.539861+00	108135bd5c0861e7e3ab8f7fdbef1bd737ba621aebe63605b010e794f5af13eb	8b8d1d7a863dc29c19e278df0d31d8c104d794e9f2d20ce85e16dc34899879a7
92	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	f73433d7-f339-468a-a239-eca7a4da2c67	2026-12-19 22:15:02.933806+00	8b8d1d7a863dc29c19e278df0d31d8c104d794e9f2d20ce85e16dc34899879a7	2e4d1b6d49739cefa3e5d04e2cfc5bee8d8abf8a52733927ebee4ee10b1bd38a
93	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	07683782-d97d-4c8f-930e-390d169ec3d5	2026-12-19 22:15:02.997829+00	2e4d1b6d49739cefa3e5d04e2cfc5bee8d8abf8a52733927ebee4ee10b1bd38a	adf6fc53c987eb9bb3b891369a10d376b5b4a90ed88a25f0218ee8f859aa3dfd
94	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	99473530-60d1-46ea-82b2-dfaff5e6a1a2	2026-12-19 22:15:07.247802+00	adf6fc53c987eb9bb3b891369a10d376b5b4a90ed88a25f0218ee8f859aa3dfd	2e33d9e3502d791b6bf7daf5ca9fdd3e4ee691928960e620c6b3586fe86aa649
95	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	34d023e7-7719-41c4-b8ab-c450f5d7c6ef	2026-12-19 22:15:07.266713+00	2e33d9e3502d791b6bf7daf5ca9fdd3e4ee691928960e620c6b3586fe86aa649	b263fe867a3a48805c3b396572d7155e5388ae667400d4bfc8d60717b5e12969
96	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	80a4a61b-b669-41d7-a85c-a024435398db	2026-12-19 22:15:07.28487+00	b263fe867a3a48805c3b396572d7155e5388ae667400d4bfc8d60717b5e12969	f59ec5ca7fd84c85fa882a32c3fd0ee95f7be6f8f481197fc3f9136b10e9c36d
97	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	a0145669-c85d-404d-bad7-3e9faa2192fd	2026-12-19 22:15:07.302457+00	f59ec5ca7fd84c85fa882a32c3fd0ee95f7be6f8f481197fc3f9136b10e9c36d	08c6b6fd523ee2d7d8da3f7fbb806b99ad2770089d59ff8e154a40b3ed801328
98	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	150b9719-50ca-46bf-96fe-17772def2d38	2026-12-19 22:15:07.320053+00	08c6b6fd523ee2d7d8da3f7fbb806b99ad2770089d59ff8e154a40b3ed801328	b096c9c66e72a7c83d9845c136e8b5f6225fa93471ac5c6555b87c3dade5dbf9
99	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	6cc55d6b-29d4-4a1f-a2b2-5e0a58ec508a	2026-12-19 22:15:07.337656+00	b096c9c66e72a7c83d9845c136e8b5f6225fa93471ac5c6555b87c3dade5dbf9	515b8225c0abef59438d9e627ff03bfcfcce36582f534a270d8f092181fe5e06
100	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	e7622d0d-6fac-4d97-8866-540262abaec8	2026-12-19 22:15:07.354034+00	515b8225c0abef59438d9e627ff03bfcfcce36582f534a270d8f092181fe5e06	18d30d9643b4d622e956b46d929d759bb2b035548487fab928f5f5c6166cf742
101	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	ed89cbe7-93fb-4f58-961d-14f40dcb048a	2026-12-19 22:15:07.370268+00	18d30d9643b4d622e956b46d929d759bb2b035548487fab928f5f5c6166cf742	d22a00e0a30fbca328a8d86de32e0894f60baca1b497eade16d3edb5607f1828
102	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	49673211-0094-4211-9df7-afb295fda5fe	2026-12-19 22:15:07.40365+00	d22a00e0a30fbca328a8d86de32e0894f60baca1b497eade16d3edb5607f1828	0edc5ab62004ba30f241d9231a2a51578e093f8244e5dbc42baa593bf8105e82
103	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	be7ecc6f-caaa-4205-bc84-b88076005df6	2026-12-19 22:15:07.420308+00	0edc5ab62004ba30f241d9231a2a51578e093f8244e5dbc42baa593bf8105e82	88130487b18e2623831222c8b12152ca1b18a3ebab04e759d64500f7ab1982c5
104	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	a331360e-09d7-4abc-b89d-b9c5b453f50e	2026-12-19 22:15:07.437174+00	88130487b18e2623831222c8b12152ca1b18a3ebab04e759d64500f7ab1982c5	f9584ec03f3d331aa1cf7bd3375efa7677bce2b3d7408b9514842bf700a5f680
105	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	a4ee47cf-8078-4c42-8cad-83c7114daec0	2026-12-19 22:15:07.453448+00	f9584ec03f3d331aa1cf7bd3375efa7677bce2b3d7408b9514842bf700a5f680	386a7ffd2a037197830a29d0d4c7870eded9311e7d055c4aad4e85ec3a479e86
106	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	e896cb28-2c4d-4f7e-90af-004a81ea5ae4	2026-12-19 22:15:07.486308+00	386a7ffd2a037197830a29d0d4c7870eded9311e7d055c4aad4e85ec3a479e86	48af313e838aca7052dba784c60aec995b0889f545fce601d4fa9aa93c60e860
107	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	0f28b8fa-4387-4558-a6d9-7605dd816d64	2026-12-19 22:15:07.502722+00	48af313e838aca7052dba784c60aec995b0889f545fce601d4fa9aa93c60e860	37cf1dce2bdc872d1013de42a727de20f2a3f1f05a09961ebb33bc67954b2014
108	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	12dc9458-fad3-420f-8325-2de5d7befdb7	2026-12-19 22:15:07.519567+00	37cf1dce2bdc872d1013de42a727de20f2a3f1f05a09961ebb33bc67954b2014	05727afa97bf249d73b14fb56df90c987eadff8daaaa80bb7c99d632abc83332
109	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	6d1e8e07-9b40-4ae1-af9c-c39f18cf22cc	2026-12-19 22:15:07.553241+00	05727afa97bf249d73b14fb56df90c987eadff8daaaa80bb7c99d632abc83332	3e9779974ff17cdada01b6e528a4cc7e4b75a49c31b8e275e277397c6fb9b735
110	6113afa2-2e96-41a5-b843-4c50f0285815	2cd7441f-734d-414b-a69e-97827bd867a3	document_reviewed	document_review	3df4526f-4a23-470b-a40b-4f58b989d8e1	2026-12-19 22:15:07.873024+00	3e9779974ff17cdada01b6e528a4cc7e4b75a49c31b8e275e277397c6fb9b735	1c83245429a8f2452cf50ee337c7fd7a640671b4c96c38c1263d6f2dd11742d0
111	6113afa2-2e96-41a5-b843-4c50f0285815	2cd7441f-734d-414b-a69e-97827bd867a3	document_reviewed	document_review	7abd54f0-60f4-4f7c-8661-4d6f41df11b1	2026-12-19 22:15:07.905904+00	1c83245429a8f2452cf50ee337c7fd7a640671b4c96c38c1263d6f2dd11742d0	0589065cab70d9d2bec1a089d2dafca55a8aafa6e3c0d27b78bf579d5cd879b2
112	6113afa2-2e96-41a5-b843-4c50f0285815	2cd7441f-734d-414b-a69e-97827bd867a3	document_reviewed	document_review	de8dc0bf-d97a-4d07-bb72-511d6f595dc3	2026-12-19 22:15:07.939134+00	0589065cab70d9d2bec1a089d2dafca55a8aafa6e3c0d27b78bf579d5cd879b2	492ccf7077af1ddcebbcc39d2b4e4bb3d477294fb64eecdaec28685880ce4de2
113	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	person_recorded	party	a85718cf-a3bb-45f8-a316-51b7d3a2ca8f	2026-12-19 22:15:07.958952+00	492ccf7077af1ddcebbcc39d2b4e4bb3d477294fb64eecdaec28685880ce4de2	9fb33c24e8f004f3a0e6866802e671b85af7c3dbc1301d42d71f095875776280
114	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	person_recorded	party	33a6a211-897c-48d8-b01e-028035d56030	2026-12-19 22:15:07.974302+00	9fb33c24e8f004f3a0e6866802e671b85af7c3dbc1301d42d71f095875776280	bfc6546b70d3020147a6b8180c73a80b5f63c4b3ae594158cea2631298758508
115	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	person_recorded	party	e40a98ac-faa5-4d7f-b594-029e4c4180c8	2026-12-19 22:15:07.990709+00	bfc6546b70d3020147a6b8180c73a80b5f63c4b3ae594158cea2631298758508	06b776a13a91ccb2bcd1b6b242fa500311245b98a16b14a8ee406c7ee4ce1481
116	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	custody_recorded	custody_item	3aecdfb8-b25a-4f6c-aa13-2f74f190150c	2026-12-19 22:15:08.012127+00	06b776a13a91ccb2bcd1b6b242fa500311245b98a16b14a8ee406c7ee4ce1481	af86befe8fda3d1ea0835e07815b4a79fb1b66871d635f70d90c2eb84675bac8
117	6113afa2-2e96-41a5-b843-4c50f0285815	c1a59bb9-9b71-4189-8214-677fefb124ce	custody_recorded	custody_item	3aecdfb8-b25a-4f6c-aa13-2f74f190150c	2026-12-19 22:15:08.300224+00	af86befe8fda3d1ea0835e07815b4a79fb1b66871d635f70d90c2eb84675bac8	5a06089a5529a5a266859296ba74ab837264b71c43b60e562273cfa05f35fd25
118	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	custody_recorded	custody_item	f0b04c0c-0a20-4f78-9d9d-7e887c9e5e40	2026-12-19 22:15:08.318152+00	5a06089a5529a5a266859296ba74ab837264b71c43b60e562273cfa05f35fd25	acd8ced476686f0f1bd3e786fe4e03a3aeef64f689605ffae21321a8eb6785be
119	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	diary_written	diary_version	4fb7f256-ae39-4806-ad42-04d8c79e60f0	2026-12-19 22:15:08.345289+00	acd8ced476686f0f1bd3e786fe4e03a3aeef64f689605ffae21321a8eb6785be	d0346d056048c08193a8e312a7bd1214916aa391ed5a4d3bd666fdaf74a6e965
120	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	diary_submitted	diary_version	4fb7f256-ae39-4806-ad42-04d8c79e60f0	2026-12-19 22:15:08.366365+00	d0346d056048c08193a8e312a7bd1214916aa391ed5a4d3bd666fdaf74a6e965	4a720e4cbafa81138511ee6f889ccf671eef6aa343b25704de18d1b0e6842f06
121	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	5843b920-6d1f-4690-883b-1c65babd9582	case_created	case_record	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	2026-12-19 22:15:08.380957+00	4a720e4cbafa81138511ee6f889ccf671eef6aa343b25704de18d1b0e6842f06	037596c934085048a73a24ea05d70d463adcabf474b96d3dcd7b2b97d1c967a9
122	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	5843b920-6d1f-4690-883b-1c65babd9582	assignment_changed	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:08.400969+00	037596c934085048a73a24ea05d70d463adcabf474b96d3dcd7b2b97d1c967a9	d15c84e6e9715cb1b946bebda69ce84ffda769a83503eb826534d48ba5533d6b
123	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	case_state_changed	case_record	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	2026-12-19 22:15:08.418586+00	d15c84e6e9715cb1b946bebda69ce84ffda769a83503eb826534d48ba5533d6b	3de18c0ea5c82e251396b400def5d668382025e157013379149a14c2330b1e91
124	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	c907702b-a877-454c-aeaa-35b42f8607cc	2026-12-19 22:15:08.864751+00	3de18c0ea5c82e251396b400def5d668382025e157013379149a14c2330b1e91	7939ec7b3a65d9a60147deff091842a432c8227b3e98db7888d654c4fd74d1b0
125	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	3f4aa017-f14d-4eef-819e-19745760b3f2	2026-12-19 22:15:08.928828+00	7939ec7b3a65d9a60147deff091842a432c8227b3e98db7888d654c4fd74d1b0	5c36231e32534664981f30b95bddee6188790cc7241223b51df0ab751d9a0729
126	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	85a8b5de-7420-4145-8c9d-9c08a5ee88b8	2026-12-19 22:15:19.262524+00	5c36231e32534664981f30b95bddee6188790cc7241223b51df0ab751d9a0729	6accc02b57f7b4e2c1129f51fbd10885bd987844aa1897ef93d0b4ecdca82cef
127	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	cae74010-20ee-40a1-8440-460658e873de	2026-12-19 22:15:19.282191+00	6accc02b57f7b4e2c1129f51fbd10885bd987844aa1897ef93d0b4ecdca82cef	e849731d677bb8b84f00dc1ca2b22e830b99328493281d3de2b93de841f39653
128	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	7d1feceb-5e83-4bdc-a36f-d0f6b1869130	2026-12-19 22:15:19.300782+00	e849731d677bb8b84f00dc1ca2b22e830b99328493281d3de2b93de841f39653	32ae835b0d5d8837e846aa2d974d7ade3a040627fc27f7bf3a24f1f11b97ec74
129	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	2cd7441f-734d-414b-a69e-97827bd867a3	document_reviewed	document_review	91ab9d6b-6f49-4130-a518-abe949f65012	2026-12-19 22:15:19.374442+00	32ae835b0d5d8837e846aa2d974d7ade3a040627fc27f7bf3a24f1f11b97ec74	07491cf88795ac515d93a65ce685eb08b4fafe337a08540ab4dd4bbdd86364be
130	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	person_recorded	party	ab0ecd09-4013-4701-bff3-5f780dc5126e	2026-12-19 22:15:19.391687+00	07491cf88795ac515d93a65ce685eb08b4fafe337a08540ab4dd4bbdd86364be	9d8c7e68cb964485b561855d5248e635a8b1e2f494dcc3d60f4f2b2bded38e89
131	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	person_recorded	party	ad68eb25-7afc-4143-ac02-0d1237914108	2026-12-19 22:15:19.407455+00	9d8c7e68cb964485b561855d5248e635a8b1e2f494dcc3d60f4f2b2bded38e89	319bf5c9c7664669ec71a26a84a4604d4ef2e825a65589b0d10e9aba937920bb
132	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	custody_recorded	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	2026-12-19 22:15:19.423392+00	319bf5c9c7664669ec71a26a84a4604d4ef2e825a65589b0d10e9aba937920bb	beafbb98aa3a742b2f9490ec462d62e36da2d08250bacdfcdd6fe48b68fbfcdc
133	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	c1a59bb9-9b71-4189-8214-677fefb124ce	custody_recorded	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	2026-12-19 22:15:19.438459+00	beafbb98aa3a742b2f9490ec462d62e36da2d08250bacdfcdd6fe48b68fbfcdc	8bc0df8084b28697e5a03b9c4a0d66c99cfcfe51a312a1fc6d2f34c4960a8cbb
134	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	c1a59bb9-9b71-4189-8214-677fefb124ce	custody_recorded	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	2026-12-19 22:15:19.452586+00	8bc0df8084b28697e5a03b9c4a0d66c99cfcfe51a312a1fc6d2f34c4960a8cbb	186051f67cc72600a11021f64cf98cb88a7b13c81116df751191aff45f5cb417
135	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	3ab23e01-8de8-4b5d-889f-ca1fae31d4b7	custody_recorded	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	2026-12-19 22:15:19.722005+00	186051f67cc72600a11021f64cf98cb88a7b13c81116df751191aff45f5cb417	5e20f8f0204ad916d76c02812b889a1c431fe755dbce5a842af284bd8edd5f0c
136	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	3ab23e01-8de8-4b5d-889f-ca1fae31d4b7	document_uploaded	document_version	97477ae5-15b2-4281-8d9d-07c0052537d1	2026-12-19 22:15:19.786256+00	5e20f8f0204ad916d76c02812b889a1c431fe755dbce5a842af284bd8edd5f0c	bc0464177718a12c9c47e17ca1facdfab1ca085326c335ecfe4b1b3f36eceb39
137	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	c1a59bb9-9b71-4189-8214-677fefb124ce	custody_recorded	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	2026-12-19 22:15:19.800431+00	bc0464177718a12c9c47e17ca1facdfab1ca085326c335ecfe4b1b3f36eceb39	b81f3c54fabd76053a3e3b12f78aceb9fd820b6863f7f69ef9d41cedb6136a3c
138	589797f6-d2e6-4093-bdfd-edbfcb46480a	5843b920-6d1f-4690-883b-1c65babd9582	case_created	case_record	589797f6-d2e6-4093-bdfd-edbfcb46480a	2026-12-19 22:15:19.812962+00	b81f3c54fabd76053a3e3b12f78aceb9fd820b6863f7f69ef9d41cedb6136a3c	7a870e42ee1758696180774807e47bd6d7797a45fac3176b6102eb87c7de8046
139	589797f6-d2e6-4093-bdfd-edbfcb46480a	5843b920-6d1f-4690-883b-1c65babd9582	assignment_changed	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:19.836615+00	7a870e42ee1758696180774807e47bd6d7797a45fac3176b6102eb87c7de8046	11ba33dbad83257c9de471614521c170b46f25f506091fa65a95a494e5f7a887
140	589797f6-d2e6-4093-bdfd-edbfcb46480a	6f19135b-7bf4-4dcd-9dea-520b76c424bd	case_state_changed	case_record	589797f6-d2e6-4093-bdfd-edbfcb46480a	2026-12-19 22:15:19.857216+00	11ba33dbad83257c9de471614521c170b46f25f506091fa65a95a494e5f7a887	06a34bf9f15cf470650f1639ea4e296a9de81a31605a459e020f5f92eaa76fef
141	589797f6-d2e6-4093-bdfd-edbfcb46480a	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	2026-12-19 22:15:19.930469+00	06a34bf9f15cf470650f1639ea4e296a9de81a31605a459e020f5f92eaa76fef	d288d9ff754a0165962fb6e6ab319b4cbbbd60884717c5683e0c4b666891d66d
142	589797f6-d2e6-4093-bdfd-edbfcb46480a	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	75c44d4d-6c56-455a-81a2-15089c17f214	2026-12-19 22:15:20.02296+00	d288d9ff754a0165962fb6e6ab319b4cbbbd60884717c5683e0c4b666891d66d	2e92fe584fbacd02e47a7c4acde610ed8f6fdd1aafbd9160038dfc2d54af220f
143	589797f6-d2e6-4093-bdfd-edbfcb46480a	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	e47aaf26-e2fe-401e-b9b4-ab3534d514ed	2026-12-19 22:15:32.478061+00	2e92fe584fbacd02e47a7c4acde610ed8f6fdd1aafbd9160038dfc2d54af220f	ae692c78b2171389905dd8b0de971cf1ecf4c1f421dad5a66d4b62829d845663
144	589797f6-d2e6-4093-bdfd-edbfcb46480a	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	ba7fdd6d-c36f-4877-bee8-48ac524116d5	2026-12-19 22:15:32.495915+00	ae692c78b2171389905dd8b0de971cf1ecf4c1f421dad5a66d4b62829d845663	feeebf2269f34e4349a37dd24049c068ebf5ca9a00c3488f75a4e01c4de4f6b4
145	589797f6-d2e6-4093-bdfd-edbfcb46480a	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	1bd7ff86-969a-411d-a2cb-2d2bcba13a78	2026-12-19 22:15:32.514468+00	feeebf2269f34e4349a37dd24049c068ebf5ca9a00c3488f75a4e01c4de4f6b4	7d3cfdcd001757020be56fc268bf49f288ca75c4eaeab558d35e90d6a6f0ba5c
146	589797f6-d2e6-4093-bdfd-edbfcb46480a	6f19135b-7bf4-4dcd-9dea-520b76c424bd	person_recorded	party	37d4ef91-26af-40e4-8053-992967e32a5c	2026-12-19 22:15:32.530175+00	7d3cfdcd001757020be56fc268bf49f288ca75c4eaeab558d35e90d6a6f0ba5c	132ba39b2e18ccb081966e4b2824d1afa0a6ab8729cd3108e36133082eb723be
147	42a14bbb-2edb-44ce-8aa3-67e938c9a303	5843b920-6d1f-4690-883b-1c65babd9582	case_created	case_record	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2026-12-19 22:15:32.566158+00	132ba39b2e18ccb081966e4b2824d1afa0a6ab8729cd3108e36133082eb723be	3c9a3c89dc620865fd76502220ce2230192884b5ecb8d84d205154a99dbe3da9
148	42a14bbb-2edb-44ce-8aa3-67e938c9a303	5843b920-6d1f-4690-883b-1c65babd9582	assignment_changed	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:32.587857+00	3c9a3c89dc620865fd76502220ce2230192884b5ecb8d84d205154a99dbe3da9	4882df038fab43b9df3ac6d93de2fd59f332c4fe28098d25e1ca2da3f793ebc4
149	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	case_state_changed	case_record	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2026-12-19 22:15:32.605708+00	4882df038fab43b9df3ac6d93de2fd59f332c4fe28098d25e1ca2da3f793ebc4	987147cdc8b5762e558c395f4696d4ce7dfa1e98b437def61b653a3958d0092e
150	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	b00752b8-b2bc-407d-84a1-2752de7c3487	2026-12-19 22:15:32.673574+00	987147cdc8b5762e558c395f4696d4ce7dfa1e98b437def61b653a3958d0092e	ca6914d36854f72d954277485b4d8bd84439c0b2d642c3c3411d8309e8e74e8c
151	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	cff3109f-15c4-465f-a098-bc1b2c6838cf	2026-12-19 22:15:32.740409+00	ca6914d36854f72d954277485b4d8bd84439c0b2d642c3c3411d8309e8e74e8c	24903809480f22af2c880a876a866943aac704eb5e91f13387326ef823263121
152	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	f60148b6-7257-4386-903a-eff07af5ea0c	2026-12-19 22:15:32.801285+00	24903809480f22af2c880a876a866943aac704eb5e91f13387326ef823263121	dba67a39029b09fec4f553ca2b3a6f800e4687dac70e435c9919695ad385d645
153	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	8f8c39a4-0bf4-4a59-88be-17434203e303	2026-12-19 22:15:32.871002+00	dba67a39029b09fec4f553ca2b3a6f800e4687dac70e435c9919695ad385d645	ff4024a942e1d80c34ee9bfe16ec3ff5c916d9f4bcced11de11c9e3c3a8680a5
154	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	e98a5a28-4461-4e40-ba51-4aae009aea49	2026-12-19 22:15:43.392949+00	ff4024a942e1d80c34ee9bfe16ec3ff5c916d9f4bcced11de11c9e3c3a8680a5	1a80568dcb535f4b28ee4348ff3dd42c02cedc3f8e707154c30f28ea9c95c182
155	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	27befe6f-09d1-4dc4-a952-ab6480d9ce5c	2026-12-19 22:15:43.409376+00	1a80568dcb535f4b28ee4348ff3dd42c02cedc3f8e707154c30f28ea9c95c182	a10a6b5b80d8b281d2c18009c3a495634ebf8cc8957c8b9e20b2ebbc989d9ec2
156	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	62b4fad9-eb02-47dc-b987-19d42f406009	2026-12-19 22:15:43.426362+00	a10a6b5b80d8b281d2c18009c3a495634ebf8cc8957c8b9e20b2ebbc989d9ec2	b574745c06fa642829df78c9a022cb551d6bf945ca9979fc74f650635bda7311
157	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	ac1400d5-6380-4fc9-a29b-d1bfb1d83c03	2026-12-19 22:15:43.444298+00	b574745c06fa642829df78c9a022cb551d6bf945ca9979fc74f650635bda7311	3bf224ef05e5d36d5c320295252ebf1e15f08c90ef8ed9d270effb18935f75b7
158	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	766e12fa-7ff9-4d14-b54f-156619445785	2026-12-19 22:15:43.460976+00	3bf224ef05e5d36d5c320295252ebf1e15f08c90ef8ed9d270effb18935f75b7	2bb9ad78cb38fff1018935eff1be2dded4eabca672b11f4dd26ab8092106a59e
159	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	5d57912d-152c-4d96-8458-087b3f456e8f	2026-12-19 22:15:43.479031+00	2bb9ad78cb38fff1018935eff1be2dded4eabca672b11f4dd26ab8092106a59e	d54181b6f4f2e6886bea8cc5efe8baf143b2abc5969ff5d6f8b85c428de5e43d
160	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	f2ee5aba-358d-45bb-9740-d5594040b729	2026-12-19 22:15:43.495405+00	d54181b6f4f2e6886bea8cc5efe8baf143b2abc5969ff5d6f8b85c428de5e43d	33893e9744ca8bd55c4e07a57803443b9edaef198c0008bbafb3929a96abe817
161	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2cd7441f-734d-414b-a69e-97827bd867a3	document_reviewed	document_review	38cca365-7276-4f0b-ab8b-fb24ba6645d7	2026-12-19 22:15:43.5289+00	33893e9744ca8bd55c4e07a57803443b9edaef198c0008bbafb3929a96abe817	f35669a7b4f7a28ef01566901b471688b39a29e051691bf33ef00a919bb302e7
162	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	10fdc9a3-2e44-452d-a58f-efcc3109702f	2026-12-19 22:15:43.560094+00	f35669a7b4f7a28ef01566901b471688b39a29e051691bf33ef00a919bb302e7	fbb0c2cf19b2403b0f2a1eb6c21b9b3721512e2f0492da729bb1e8250f335407
163	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	116009c9-0e64-4ec4-8d5e-2ee5d98a0d2d	2026-12-19 22:15:43.576354+00	fbb0c2cf19b2403b0f2a1eb6c21b9b3721512e2f0492da729bb1e8250f335407	ff34676f0afec12e724206bed4aaba1395b4ad094fba107429616687561d7fa8
164	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	92065e3c-1074-4fac-8656-a915d1356613	2026-12-19 22:15:43.594451+00	ff34676f0afec12e724206bed4aaba1395b4ad094fba107429616687561d7fa8	1d05080022f947ec847b3c90d97ac08ffe4223330baff7fe9b73a899ca65e09f
165	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	f801fd72-83b8-42a5-a111-b50a4403a676	2026-12-19 22:15:43.611879+00	1d05080022f947ec847b3c90d97ac08ffe4223330baff7fe9b73a899ca65e09f	ff9b7341b828e462d15dc106bc1051a8b351051dddb34dd9bc4c51ef9cf68f74
166	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2cd7441f-734d-414b-a69e-97827bd867a3	document_reviewed	document_review	506b381c-8abe-404d-b89d-aaf091ea0432	2026-12-19 22:15:43.644921+00	ff9b7341b828e462d15dc106bc1051a8b351051dddb34dd9bc4c51ef9cf68f74	4b34ca78a70165d0959970a755d80dbccf2af274d28daf4d9885563a9dcfa7b0
167	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	879121e7-3ccc-4ed6-ac9c-632431a6bcb1	2026-12-19 22:15:43.675636+00	4b34ca78a70165d0959970a755d80dbccf2af274d28daf4d9885563a9dcfa7b0	39946948a1409c20452d91f1808a7e85243eef983470ccd2f75640316428d542
168	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	5beddebe-993b-4fae-befb-21c5ff6ba853	2026-12-19 22:15:43.693572+00	39946948a1409c20452d91f1808a7e85243eef983470ccd2f75640316428d542	b1b5dc81dc4ccdb0b50aa08a66d5f95f3b5dd916dc440f0999896ac5df85b20b
169	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2cd7441f-734d-414b-a69e-97827bd867a3	document_reviewed	document_review	fe91ff79-91a3-4e58-b742-5f922ffe941c	2026-12-19 22:15:43.727205+00	b1b5dc81dc4ccdb0b50aa08a66d5f95f3b5dd916dc440f0999896ac5df85b20b	93468ec90335f4d2d2c800c0c3c9fd7b5250af0f41aa2a417c46a9f544c0a8a2
170	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	0934fff9-7e77-4165-a212-b57e5ad09305	2026-12-19 22:15:43.758807+00	93468ec90335f4d2d2c800c0c3c9fd7b5250af0f41aa2a417c46a9f544c0a8a2	aa0ab51dad57fd5a05c646c79254deb975bb038f1aeea9dac6f237cfe1be481e
171	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	9dc80d40-3352-42ca-8075-e45b937a0522	2026-12-19 22:15:43.775927+00	aa0ab51dad57fd5a05c646c79254deb975bb038f1aeea9dac6f237cfe1be481e	c01865514bf9a38a9ddd4a20ff03e2664455a4fb4eea337e38b9ca29bbebb8b8
172	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	field_verified	extracted_field	c82714ba-a098-434a-bcab-625b3fb917e3	2026-12-19 22:15:43.792747+00	c01865514bf9a38a9ddd4a20ff03e2664455a4fb4eea337e38b9ca29bbebb8b8	ea88507c40a8bf0d0efc8681b6d046001305ac84c6e2a22d1382c1a041288384
173	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2cd7441f-734d-414b-a69e-97827bd867a3	document_reviewed	document_review	c59cbe8e-9345-4949-a14d-a124f075d78e	2026-12-19 22:15:43.823762+00	ea88507c40a8bf0d0efc8681b6d046001305ac84c6e2a22d1382c1a041288384	9a730328ff84a372ab9d36df9c139934b0a37b0c77ecc0d6dda0907a47b58a3e
174	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	person_recorded	party	039657c8-8875-4b0b-a6dc-9e1d4b6a5142	2026-12-19 22:15:43.838621+00	9a730328ff84a372ab9d36df9c139934b0a37b0c77ecc0d6dda0907a47b58a3e	5b08c51efd27360ee8c0d2742da59e0a16a9e1b9a4dd51061b0cb4b2363c2e3e
175	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	person_recorded	party	75908d59-b52b-42ed-a885-09aa8429d925	2026-12-19 22:15:43.853618+00	5b08c51efd27360ee8c0d2742da59e0a16a9e1b9a4dd51061b0cb4b2363c2e3e	ce46f35f3c88b23f361a691ff997db9a8975da36b9fb96a6a5349fbab6d440d5
176	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	person_recorded	party	f762c0ed-3b9a-4bad-853a-2338fa0d5370	2026-12-19 22:15:43.868271+00	ce46f35f3c88b23f361a691ff997db9a8975da36b9fb96a6a5349fbab6d440d5	e93a04250b11cedda8371f5dc798549d000400f135f025a94d001f3af7475433
177	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	custody_recorded	custody_item	28e6d570-4793-445a-98c5-c96495b4366a	2026-12-19 22:15:43.883692+00	e93a04250b11cedda8371f5dc798549d000400f135f025a94d001f3af7475433	d4085432626a4fe49b16044be317d6eb1ce2e4d601f6f0186c5fbf19e90c907e
178	42a14bbb-2edb-44ce-8aa3-67e938c9a303	c1a59bb9-9b71-4189-8214-677fefb124ce	custody_recorded	custody_item	28e6d570-4793-445a-98c5-c96495b4366a	2026-12-19 22:15:43.900276+00	d4085432626a4fe49b16044be317d6eb1ce2e4d601f6f0186c5fbf19e90c907e	ac4766cc27c233bab7ecab3a84f4cd6679e7e0014d79e29d7fef224be5b086ad
179	42a14bbb-2edb-44ce-8aa3-67e938c9a303	5843b920-6d1f-4690-883b-1c65babd9582	grant_issued	access_grant	344efdf7-d897-4aac-bc3a-504a1b43d8a4	2026-12-19 22:15:43.938989+00	ac4766cc27c233bab7ecab3a84f4cd6679e7e0014d79e29d7fef224be5b086ad	e4ebb359e08f9c74f416464aa8b87d10a31470f2015cd080c4c05e9da647b28e
180	42a14bbb-2edb-44ce-8aa3-67e938c9a303	5843b920-6d1f-4690-883b-1c65babd9582	case_state_changed	case_record	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2026-12-19 22:15:43.940874+00	e4ebb359e08f9c74f416464aa8b87d10a31470f2015cd080c4c05e9da647b28e	b899a8bd2a3739873cb2d31e6f36ed3f02ca7ede1e21741562e75a9f18b8648d
181	42a14bbb-2edb-44ce-8aa3-67e938c9a303	5843b920-6d1f-4690-883b-1c65babd9582	bundle_sent	court_bundle	ac38ce42-27f2-4f05-890d-f6cbf38e67b7	2026-12-19 22:15:43.974825+00	b899a8bd2a3739873cb2d31e6f36ed3f02ca7ede1e21741562e75a9f18b8648d	e8219ed06000b19d9bd5114af6a3fbc35c41f5f4a9a420a5c70da637b0ca61c3
182	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	5843b920-6d1f-4690-883b-1c65babd9582	case_created	case_record	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	2026-12-19 22:15:43.989404+00	e8219ed06000b19d9bd5114af6a3fbc35c41f5f4a9a420a5c70da637b0ca61c3	59c0aeb5bcbcfc38e4c857ebc521e629639db32990dc221a996fe8801c1ede33
183	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	5843b920-6d1f-4690-883b-1c65babd9582	assignment_changed	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:44.013436+00	59c0aeb5bcbcfc38e4c857ebc521e629639db32990dc221a996fe8801c1ede33	b685652a492c47161f16db1b10491b03e17e0f1cee2311b304a2298f5152c547
184	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	6f19135b-7bf4-4dcd-9dea-520b76c424bd	case_state_changed	case_record	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	2026-12-19 22:15:44.032463+00	b685652a492c47161f16db1b10491b03e17e0f1cee2311b304a2298f5152c547	68c44dde81831c24c36cc45d402e3669c238e2a6cd392e4e0f999251e7c00ba4
185	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_uploaded	document_version	0c762b2e-0e16-4b20-b373-0056ada4d4c6	2026-12-19 22:15:44.097387+00	68c44dde81831c24c36cc45d402e3669c238e2a6cd392e4e0f999251e7c00ba4	a98dfed827f4af9b416b5f096c8d41604cddbc1051c30ce7fe13435d66d7f37a
186	65be8a71-0002-4e35-9e40-cb6b7888169d	5843b920-6d1f-4690-883b-1c65babd9582	case_created	case_record	65be8a71-0002-4e35-9e40-cb6b7888169d	2026-12-19 22:15:44.112652+00	a98dfed827f4af9b416b5f096c8d41604cddbc1051c30ce7fe13435d66d7f37a	40c8661d75d04fd76b34c8881f93773e1e9eeb3c7eb63b3d76d6c88122211ecf
187	65be8a71-0002-4e35-9e40-cb6b7888169d	5843b920-6d1f-4690-883b-1c65babd9582	assignment_changed	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:44.134631+00	40c8661d75d04fd76b34c8881f93773e1e9eeb3c7eb63b3d76d6c88122211ecf	bb69850085e8b04d4e02dc1e6862b7e2a27cb7fe649936865a7f153195b4f937
188	65be8a71-0002-4e35-9e40-cb6b7888169d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	case_state_changed	case_record	65be8a71-0002-4e35-9e40-cb6b7888169d	2026-12-19 22:15:44.15341+00	bb69850085e8b04d4e02dc1e6862b7e2a27cb7fe649936865a7f153195b4f937	21ddbe731a1f6c3b34de37e00a2365dfdc667a4307a83beb23ecc3917eac17c3
189	65be8a71-0002-4e35-9e40-cb6b7888169d	3935c967-9a6d-4f09-8969-0c9cdd53c892	document_uploaded	document_version	005897f9-cbb7-4fce-af15-d00824587e37	2026-12-19 22:15:44.48294+00	21ddbe731a1f6c3b34de37e00a2365dfdc667a4307a83beb23ecc3917eac17c3	d9d400cc607cb726433b45601d3e54fe9553f209d0fa656d52099460dd35a026
190	65be8a71-0002-4e35-9e40-cb6b7888169d	5843b920-6d1f-4690-883b-1c65babd9582	transfer_requested	case_transfer	919bcf0b-c255-4a86-a455-41cc2290e01d	2026-12-19 22:15:54.712154+00	d9d400cc607cb726433b45601d3e54fe9553f209d0fa656d52099460dd35a026	c838d06686eeddadadc51ef2cc7a914f152468eb16676951b191cbc35ffde028
191	42a70726-fcc7-429f-8bab-cde0d2f41183	5843b920-6d1f-4690-883b-1c65babd9582	case_created	case_record	42a70726-fcc7-429f-8bab-cde0d2f41183	2026-12-19 22:15:54.725187+00	c838d06686eeddadadc51ef2cc7a914f152468eb16676951b191cbc35ffde028	72a6977f3a6c6c2070650f12ee54c0d3596e6ab8267af029c59273334e2bc15f
192	42a70726-fcc7-429f-8bab-cde0d2f41183	5843b920-6d1f-4690-883b-1c65babd9582	assignment_changed	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:54.745617+00	72a6977f3a6c6c2070650f12ee54c0d3596e6ab8267af029c59273334e2bc15f	026bd9e0e179d2e468a4caacf6f2961df9299d84836b071fe33e6f3d5aa162b6
193	42a70726-fcc7-429f-8bab-cde0d2f41183	5843b920-6d1f-4690-883b-1c65babd9582	document_uploaded	document_version	a90b75d7-46a2-4770-81da-aca9d369d5df	2026-12-19 22:15:54.813069+00	026bd9e0e179d2e468a4caacf6f2961df9299d84836b071fe33e6f3d5aa162b6	292e4b14f6f3fe462bd6d3eb807c31b2f8e54491ea67f400f3843d4a007ae0c6
194	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	deb93188-3b04-4e92-8527-0ee34fe5932b	2026-12-19 22:16:10.730415+00	292e4b14f6f3fe462bd6d3eb807c31b2f8e54491ea67f400f3843d4a007ae0c6	b74205165ae4b731ae356b9c551d5d853e98090ed9b046ed73ebddc4d56b21b2
195	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	5843b920-6d1f-4690-883b-1c65babd9582	2026-12-19 22:16:10.854387+00	b74205165ae4b731ae356b9c551d5d853e98090ed9b046ed73ebddc4d56b21b2	d0069120aac718b83283ee5cd9c8aa703f96b3ce60ad7fc51f95cd7d9e7b7cc4
196	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	fcf1cd6d-dfdc-454c-8180-da55d6eed9ba	2026-12-19 22:16:11.479648+00	d0069120aac718b83283ee5cd9c8aa703f96b3ce60ad7fc51f95cd7d9e7b7cc4	e8297b7078742f47340341e246793c68d6eb14b3cab45e833d3ba0b19d1921f8
197	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	1b1684fa-e567-4084-9781-7749646176c0	2026-12-19 22:16:12.036183+00	e8297b7078742f47340341e246793c68d6eb14b3cab45e833d3ba0b19d1921f8	d7afd5f7d1d68a7752168097e653b8f4a1ae8ffb96457c27a2c59f71f53ad6cb
198	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	2cd7441f-734d-414b-a69e-97827bd867a3	2026-12-19 22:16:12.577815+00	d7afd5f7d1d68a7752168097e653b8f4a1ae8ffb96457c27a2c59f71f53ad6cb	70dcab21a979de3b7796fe53dcc646394ea862cebeb1ba55d5f00a3eb7900f56
199	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	3935c967-9a6d-4f09-8969-0c9cdd53c892	2026-12-19 22:16:12.708317+00	70dcab21a979de3b7796fe53dcc646394ea862cebeb1ba55d5f00a3eb7900f56	eeae44203a8202ccb8d02064844834f0ca0006c3f6f12a8f502d296763bfa370
200	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	26cda512-b3d1-4c9a-956f-7692af24abf5	2026-12-19 22:16:13.286214+00	eeae44203a8202ccb8d02064844834f0ca0006c3f6f12a8f502d296763bfa370	ee83179978269c583db9439b504abec5f9e373799f73704e6e50e9c70a631b51
201	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:16:13.422173+00	ee83179978269c583db9439b504abec5f9e373799f73704e6e50e9c70a631b51	6849c7596f2d602fb8e84318f682f8041c1c509a445ed592df7055c2cce1f1f2
202	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	3ab23e01-8de8-4b5d-889f-ca1fae31d4b7	2026-12-19 22:16:13.922558+00	6849c7596f2d602fb8e84318f682f8041c1c509a445ed592df7055c2cce1f1f2	fced3e1be3d6d96a47badeb987be204d1c667860589f239639ff3ad26fce6cc0
203	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	07bcfeed-b356-495b-b812-f11a8b257cfc	2026-12-19 22:16:14.054228+00	fced3e1be3d6d96a47badeb987be204d1c667860589f239639ff3ad26fce6cc0	6c5f4e4c31e891283903a892eb508b3dccb9cf265704e3a413673838dcb04639
204	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	bd1eeb2d-a217-4c8d-a815-864552170075	2026-12-19 22:16:14.221761+00	6c5f4e4c31e891283903a892eb508b3dccb9cf265704e3a413673838dcb04639	82cd317e2c87b4b705cdde1b4a4afcdb063321884620fd5d0a00f0018c2c42db
205	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	14b68f83-6cac-4a1f-a058-69e3c4a458cf	2026-12-19 22:16:14.351311+00	82cd317e2c87b4b705cdde1b4a4afcdb063321884620fd5d0a00f0018c2c42db	a818eddd8a8740ca77feec1e3bb6a8fce7c0d2d6a5ed17b5abd752317d850bdb
206	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	c1a59bb9-9b71-4189-8214-677fefb124ce	2026-12-19 22:16:14.540308+00	a818eddd8a8740ca77feec1e3bb6a8fce7c0d2d6a5ed17b5abd752317d850bdb	dc371d9a7dbeac814d0ccf9e49536dc6e8e847920476f9dd400d8070af3b6a49
207	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	5c912212-fc67-47d3-b6d6-58350519b7fe	2026-12-19 22:16:14.663139+00	dc371d9a7dbeac814d0ccf9e49536dc6e8e847920476f9dd400d8070af3b6a49	9df3314b6337423359d8bd30f9cb0a6868b1266c626833fd955afba8de40ca26
208	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_ended	app_user	5c912212-fc67-47d3-b6d6-58350519b7fe	2026-12-19 22:16:15.17153+00	9df3314b6337423359d8bd30f9cb0a6868b1266c626833fd955afba8de40ca26	6fb2b1ce34c0ded0c9ccd12d3e14813fa3520a3971ce8ac80eb1e16520c4944b
209	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:26:37.283525+00	6fb2b1ce34c0ded0c9ccd12d3e14813fa3520a3971ce8ac80eb1e16520c4944b	3b0178b5c3d8a9e524b967a579ff3da21df603a064e0f61ce59aed7e07a8270b
210	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_ended	app_user	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:26:51.407411+00	3b0178b5c3d8a9e524b967a579ff3da21df603a064e0f61ce59aed7e07a8270b	e5d7aff8f19c8244b03df673759ad1d3186f1220f01384d44e23313873fc9135
211	42a14bbb-2edb-44ce-8aa3-67e938c9a303	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	b00752b8-b2bc-407d-84a1-2752de7c3487	2026-12-19 23:14:51.606286+00	e5d7aff8f19c8244b03df673759ad1d3186f1220f01384d44e23313873fc9135	b983f7a92da9c76d598066dd12dbea1b813dc256d484797625ca4a3444d4d395
212	42a14bbb-2edb-44ce-8aa3-67e938c9a303	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	b00752b8-b2bc-407d-84a1-2752de7c3487	2026-12-19 23:15:39.412703+00	b983f7a92da9c76d598066dd12dbea1b813dc256d484797625ca4a3444d4d395	f19cb40ffab8976a44872c2f4ff6fef03c1b6f20b30631a365e9918f460895bc
213	42a14bbb-2edb-44ce-8aa3-67e938c9a303	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	b00752b8-b2bc-407d-84a1-2752de7c3487	2026-12-19 23:15:59.75821+00	f19cb40ffab8976a44872c2f4ff6fef03c1b6f20b30631a365e9918f460895bc	c54459a8768ca2b034122f8489a9d5131b5781670d40895d2ca64aef3c14c5bd
214	42a14bbb-2edb-44ce-8aa3-67e938c9a303	10905888-2fe3-41e3-95ba-b5ff047105a9	document_viewed	document_version	b00752b8-b2bc-407d-84a1-2752de7c3487	2026-12-19 23:17:17.842312+00	c54459a8768ca2b034122f8489a9d5131b5781670d40895d2ca64aef3c14c5bd	420715dbb6326dbed3235b02833f17c16507db5f0871acb80210299835e9dd68
215	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	2cd7441f-734d-414b-a69e-97827bd867a3	2026-12-19 23:17:42.81336+00	420715dbb6326dbed3235b02833f17c16507db5f0871acb80210299835e9dd68	d0a0f65583ad7803e2e6579b5d72e9910a93107e907c193cb85d47a4927ea596
216	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	14b68f83-6cac-4a1f-a058-69e3c4a458cf	2026-12-19 23:18:00.710852+00	d0a0f65583ad7803e2e6579b5d72e9910a93107e907c193cb85d47a4927ea596	ac012c203bcdf418b515bbdec7e748c0e5c23ad71b092696aff1178d02c4ff81
217	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_started	app_user	c1a59bb9-9b71-4189-8214-677fefb124ce	2026-12-19 23:18:56.858973+00	ac012c203bcdf418b515bbdec7e748c0e5c23ad71b092696aff1178d02c4ff81	970e00e261b1bd6b9548dd131b5c59dc1a9a82790f2bfa0d5ffed1c08abf61dd
218	-	10905888-2fe3-41e3-95ba-b5ff047105a9	view_as_ended	app_user	c1a59bb9-9b71-4189-8214-677fefb124ce	2026-12-19 23:20:33.070797+00	970e00e261b1bd6b9548dd131b5c59dc1a9a82790f2bfa0d5ffed1c08abf61dd	072bc557264a8c5e7e4a11db4e5752b9106def71dc4933de5c43df7dbadc7090
219	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	document_viewed	document_version	f21c1fca-97e7-4481-8117-b3e9b4911467	2026-12-19 23:37:50.068063+00	072bc557264a8c5e7e4a11db4e5752b9106def71dc4933de5c43df7dbadc7090	bfba656f8467ca09d3a01e1e8a750b1b8c3f3799db8b332d01803eedaff3d81b
\.


--
-- Data for Name: auth_challenge; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.auth_challenge (id, purpose, user_id, challenge, expires_at) FROM stdin;
\.


--
-- Data for Name: break_glass_access; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.break_glass_access (id, case_id, actor_id, justification, declared_at, expires_at, policy_decision_seq) FROM stdin;
\.


--
-- Data for Name: case_assignment; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.case_assignment (id, case_id, user_id, valid_from, valid_to, assigned_by, post_id, scope, purpose) FROM stdin;
2f813f30-7386-41bc-9c7c-34f0df0231d2	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:01.474813+00	\N	5843b920-6d1f-4690-883b-1c65babd9582	1069315f-8f48-47e2-8278-ac1d60fc895f	station	\N
730fcbee-eb5e-45e4-b9c1-7e36583e88ce	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:08.390841+00	\N	5843b920-6d1f-4690-883b-1c65babd9582	1069315f-8f48-47e2-8278-ac1d60fc895f	station	\N
5bc5f2c6-1602-434a-812f-85f4f4ce4c3c	589797f6-d2e6-4093-bdfd-edbfcb46480a	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:19.822581+00	\N	5843b920-6d1f-4690-883b-1c65babd9582	1069315f-8f48-47e2-8278-ac1d60fc895f	station	\N
2fea5e76-fe7a-49fd-a0e8-d06ba3a0072d	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:32.57764+00	\N	5843b920-6d1f-4690-883b-1c65babd9582	1069315f-8f48-47e2-8278-ac1d60fc895f	station	\N
b182adf8-2ede-42a0-9f74-bf0650672f30	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:44.000575+00	\N	5843b920-6d1f-4690-883b-1c65babd9582	1069315f-8f48-47e2-8278-ac1d60fc895f	station	\N
96abb096-4088-4d93-8f84-157512311bb6	65be8a71-0002-4e35-9e40-cb6b7888169d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:44.123351+00	\N	5843b920-6d1f-4690-883b-1c65babd9582	1069315f-8f48-47e2-8278-ac1d60fc895f	station	\N
3091a3f3-2046-42f3-a724-a436aaadca9d	42a70726-fcc7-429f-8bab-cde0d2f41183	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:54.735174+00	\N	5843b920-6d1f-4690-883b-1c65babd9582	1069315f-8f48-47e2-8278-ac1d60fc895f	station	\N
\.


--
-- Data for Name: case_record; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.case_record (id, reference, organization_id, jurisdiction_id, state, access_class, created_at, offence_tags) FROM stdin;
bebb4efc-7445-464b-91bc-b693886e2b10	VRN	506fb6a2-277a-4e89-9201-98e9b2b2c35d	d259ce80-d644-46c0-9a51-637bc15e7ac6	under_investigation	normal	2026-12-13 21:18:09.040663+00	{}
6113afa2-2e96-41a5-b843-4c50f0285815	MUM-BDR/2026/0001	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	under_investigation	normal	2026-12-19 22:15:01.445363+00	{}
b9cfa6dd-a34d-4080-82ed-ca79d259e63d	MUM-BDR/2026/0002	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	under_investigation	normal	2026-12-19 22:15:08.378932+00	{}
589797f6-d2e6-4093-bdfd-edbfcb46480a	MUM-BDR/2026/0003	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	under_investigation	normal	2026-12-19 22:15:19.8111+00	{it_act}
42a14bbb-2edb-44ce-8aa3-67e938c9a303	MUM-BDR/2026/0004	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	filed	normal	2026-12-19 22:15:32.563895+00	{}
20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	MUM-BDR/2026/0005	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	under_investigation	normal	2026-12-19 22:15:43.986963+00	{sexual_offence}
65be8a71-0002-4e35-9e40-cb6b7888169d	MUM-BDR/2026/0006	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	under_investigation	normal	2026-12-19 22:15:44.109282+00	{}
42a70726-fcc7-429f-8bab-cde0d2f41183	MUM-BDR/2026/0007	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	registered	sealed	2026-12-19 22:15:54.723269+00	{}
\.


--
-- Data for Name: case_transfer; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.case_transfer (id, case_id, from_jurisdiction_id, to_jurisdiction_id, reason, requested_by, requested_at, state, decided_by, decided_at, remark) FROM stdin;
919bcf0b-c255-4a86-a455-41cc2290e01d	65be8a71-0002-4e35-9e40-cb6b7888169d	cd41c183-72b2-4196-9a52-208b1e9ef886	37843da0-0c2d-4b11-8f4f-607192fc6199	The bag was lost within the area of Khar police station.	5843b920-6d1f-4690-883b-1c65babd9582	2026-12-19 22:15:54.700313+00	pending	\N	\N	\N
\.


--
-- Data for Name: court_bundle; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.court_bundle (id, case_id, court_post_id, sent_by, sent_at, note, revoked_at, revoked_by) FROM stdin;
ac38ce42-27f2-4f05-890d-f6cbf38e67b7	42a14bbb-2edb-44ce-8aa3-67e938c9a303	566bb187-851a-4b5a-83fe-d9f17653aa2a	5843b920-6d1f-4690-883b-1c65babd9582	2026-12-19 22:15:43.954168+00	For the first hearing.	\N	\N
\.


--
-- Data for Name: court_bundle_version; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.court_bundle_version (bundle_id, version_id) FROM stdin;
ac38ce42-27f2-4f05-890d-f6cbf38e67b7	8f8c39a4-0bf4-4a59-88be-17434203e303
ac38ce42-27f2-4f05-890d-f6cbf38e67b7	b00752b8-b2bc-407d-84a1-2752de7c3487
ac38ce42-27f2-4f05-890d-f6cbf38e67b7	cff3109f-15c4-465f-a098-bc1b2c6838cf
ac38ce42-27f2-4f05-890d-f6cbf38e67b7	f60148b6-7257-4386-903a-eff07af5ea0c
\.


--
-- Data for Name: custody_item; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.custody_item (id, case_id, jurisdiction_id, register_no, description, quantity, seal_no, seized_on, recorded_by, recorded_at) FROM stdin;
3aecdfb8-b25a-4f6c-aa13-2f74f190150c	6113afa2-2e96-41a5-b843-4c50f0285815	cd41c183-72b2-4196-9a52-208b1e9ef886	M-101/2026	Nova X2 mobile phone, black	1	BDR-0101	2026-12-03	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:08.002117+00
f0b04c0c-0a20-4f78-9d9d-7e887c9e5e40	6113afa2-2e96-41a5-b843-4c50f0285815	cd41c183-72b2-4196-9a52-208b1e9ef886	\N	Blue cotton shirt	1	BDR-0102	2026-12-18	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:08.312475+00
769076a9-2f5d-4b51-8ded-0ddd05b25239	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	cd41c183-72b2-4196-9a52-208b1e9ef886	M-102/2026	Iron crowbar with paint marks	1	BDR-0201	2026-11-20	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:19.417829+00
28e6d570-4793-445a-98c5-c96495b4366a	42a14bbb-2edb-44ce-8aa3-67e938c9a303	cd41c183-72b2-4196-9a52-208b1e9ef886	M-103/2026	Wooden stick, 60 cm	1	BDR-0401	2026-10-24	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.878467+00
\.


--
-- Data for Name: custody_movement; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.custody_movement (id, item_id, seq, kind, party, reference, seal_intact, remark, actor_id, at, to_post_id, room, rack, shelf) FROM stdin;
85b05a1b-ff81-4068-a224-6bb86dbc60fd	3aecdfb8-b25a-4f6c-aa13-2f74f190150c	1	received	\N	\N	t	\N	c1a59bb9-9b71-4189-8214-677fefb124ce	2026-12-19 22:15:08.288323+00	\N	Strong room	R2	S4
5567aeb1-5379-4950-b509-9bdcd3480405	769076a9-2f5d-4b51-8ded-0ddd05b25239	1	received	\N	\N	t	\N	c1a59bb9-9b71-4189-8214-677fefb124ce	2026-12-19 22:15:19.434769+00	\N	Strong room	R1	S1
28f1c202-cacd-4bd5-b6f5-cd46ad0c1e73	769076a9-2f5d-4b51-8ded-0ddd05b25239	2	sent_out	Forensic Examiner, Regional Forensic Science Laboratory, Mumbai	Letter 88/2026	\N	\N	c1a59bb9-9b71-4189-8214-677fefb124ce	2026-12-19 22:15:19.448346+00	d56de590-3dbd-49e5-8b7a-b02a6ee767e4	\N	\N	\N
1fc66584-f72d-48ef-9ece-dfa1133b3cd5	769076a9-2f5d-4b51-8ded-0ddd05b25239	3	lab_received	\N	\N	t	\N	3ab23e01-8de8-4b5d-889f-ca1fae31d4b7	2026-12-19 22:15:19.718742+00	\N	\N	\N	\N
c7fba8c9-452b-4c27-8775-0b502b22fc4b	769076a9-2f5d-4b51-8ded-0ddd05b25239	4	returned	Forensic laboratory	\N	t	\N	c1a59bb9-9b71-4189-8214-677fefb124ce	2026-12-19 22:15:19.797377+00	\N	Strong room	R1	S2
5d2a53ff-2c5a-4ef5-871b-37786046b57e	28e6d570-4793-445a-98c5-c96495b4366a	1	received	\N	\N	t	\N	c1a59bb9-9b71-4189-8214-677fefb124ce	2026-12-19 22:15:43.896172+00	\N	Strong room	R3	S1
\.


--
-- Data for Name: diary_entry; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.diary_entry (id, case_id, entry_no, created_at) FROM stdin;
2d830ef9-4693-4c1f-b54f-f0f523e3132f	6113afa2-2e96-41a5-b843-4c50f0285815	1	2026-12-19 22:15:08.330938+00
\.


--
-- Data for Name: diary_version; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.diary_version (id, entry_id, version_no, state, entry_date, body, reason, author_id, post_id, written_at, submitted_at, return_remark, locked_at, locked_by, body_sha256, document_version_id) FROM stdin;
4fb7f256-ae39-4806-ad42-04d8c79e60f0	2d830ef9-4693-4c1f-b54f-f0f523e3132f	1	submitted	2026-12-03	Visited the repair shop near the Hill Road market. Recovered and sealed the phone. Asked the owner for the CCTV recording.	\N	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	2026-12-19 22:15:08.330938+00	2026-12-19 22:15:08.355689+00	\N	\N	\N	\N	\N
\.


--
-- Data for Name: disposition; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.disposition (id, version_id, disposed_at, disposed_by, basis, policy_decision_seq) FROM stdin;
\.


--
-- Data for Name: document; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.document (id, case_id, title, created_at, doc_class, level) FROM stdin;
26081550-b247-43d3-92f3-d497eae44df3	bebb4efc-7445-464b-91bc-b693886e2b10	Ordin_AllInOne_Test_Case_VRN-N-2026-0001.pdf	2026-12-14 05:08:55.514687+00	fir	1
746c1732-1778-443c-8b11-b15d61565b02	bebb4efc-7445-464b-91bc-b693886e2b10	Ordin_Sample_Case_Document.docx	2026-12-19 10:39:35.803477+00	fir	1
1643d567-68f2-42e9-8176-0e13b5922dc1	6113afa2-2e96-41a5-b843-4c50f0285815	fir-phone-theft.pdf	2026-12-19 22:15:02.417966+00	fir	1
4c82a8a0-196b-4788-9822-e47556dec918	6113afa2-2e96-41a5-b843-4c50f0285815	statement-shopkeeper.pdf	2026-12-19 22:15:02.522752+00	statement	2
59f7aeaf-f2b9-4749-9870-f2ee983596cd	6113afa2-2e96-41a5-b843-4c50f0285815	bayan-gawah.pdf	2026-12-19 22:15:02.870495+00	statement	2
99e739ed-a669-41ed-9ad5-6e43538693da	6113afa2-2e96-41a5-b843-4c50f0285815	seizure-memo-phone.pdf	2026-12-19 22:15:02.982719+00	other	1
a84ea914-2015-4532-b22b-2d2cd4ce029f	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	fir-gharphodi.pdf	2026-12-19 22:15:08.794343+00	fir	1
1e81b8d7-fcbc-4283-8c26-b44be65f29e3	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	statement-neighbour.pdf	2026-12-19 22:15:08.914095+00	statement	2
89499d59-b3b4-4ed0-9796-22b0243321f8	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	forensic-report-M-102-2026.pdf	2026-12-19 22:15:19.769471+00	forensic_report	1
5ffa2da8-b236-4cee-89d2-811463387e16	589797f6-d2e6-4093-bdfd-edbfcb46480a	fir-online-fraud.pdf	2026-12-19 22:15:19.911265+00	fir	1
51da56fb-62a3-45fd-bfe2-e75b457861a5	589797f6-d2e6-4093-bdfd-edbfcb46480a	call-records.pdf	2026-12-19 22:15:20.001001+00	cdr	2
e9f9bee0-b0ac-42f2-b224-c720d44585bc	42a14bbb-2edb-44ce-8aa3-67e938c9a303	fir-assault.pdf	2026-12-19 22:15:32.657408+00	fir	1
fdc0441d-7bd2-4864-bec2-a040a76f126f	42a14bbb-2edb-44ce-8aa3-67e938c9a303	statement-customer.pdf	2026-12-19 22:15:32.723526+00	statement	2
9c83189e-ffaa-4b7f-befb-b2ea928b265d	42a14bbb-2edb-44ce-8aa3-67e938c9a303	medical-report.pdf	2026-12-19 22:15:32.787307+00	forensic_report	1
ba7a062d-4ec8-4761-b437-0c8fe23d5b04	42a14bbb-2edb-44ce-8aa3-67e938c9a303	charge-sheet.pdf	2026-12-19 22:15:32.85424+00	charge_sheet	1
0e727c23-59d9-4b86-ad29-d9cd9fd51a58	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	fir-protected.pdf	2026-12-19 22:15:44.082016+00	fir	3
da241094-dbfb-4cb4-8db2-ffee1cf184d7	65be8a71-0002-4e35-9e40-cb6b7888169d	complaint-lost-bag.pdf	2026-12-19 22:15:44.467544+00	other	1
8802f4f6-ccbf-4e06-bf8c-2f4086a45320	42a70726-fcc7-429f-8bab-cde0d2f41183	sealed-note.pdf	2026-12-19 22:15:54.793608+00	other	1
\.


--
-- Data for Name: document_level_change; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.document_level_change (id, document_id, from_level, to_level, reason, actor_id, changed_at) FROM stdin;
\.


--
-- Data for Name: document_review; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.document_review (id, version_id, case_id, reviewer_id, decision, route, checklist, reason, policy_id, rule_id, reviewed_at) FROM stdin;
3df4526f-4a23-470b-a40b-4f58b989d8e1	892a22f5-d3a2-44f9-bc4a-116192a82040	6113afa2-2e96-41a5-b843-4c50f0285815	2cd7441f-734d-414b-a69e-97827bd867a3	accepted	reviewer_post	{"source_known": true, "legible": true, "markings_present": true, "consistent_with_case": true, "no_signs_of_alteration": true}	\N	ordin.review v2	station-reviewer	2026-12-19 22:15:07.863169+00
7abd54f0-60f4-4f7c-8661-4d6f41df11b1	f21c1fca-97e7-4481-8117-b3e9b4911467	6113afa2-2e96-41a5-b843-4c50f0285815	2cd7441f-734d-414b-a69e-97827bd867a3	accepted	reviewer_post	{"source_known": true, "legible": true, "markings_present": true, "consistent_with_case": true, "no_signs_of_alteration": true}	\N	ordin.review v2	station-reviewer	2026-12-19 22:15:07.899492+00
de8dc0bf-d97a-4d07-bb72-511d6f595dc3	07683782-d97d-4c8f-930e-390d169ec3d5	6113afa2-2e96-41a5-b843-4c50f0285815	2cd7441f-734d-414b-a69e-97827bd867a3	doubtful	reviewer_post	{"source_known": false, "legible": false, "markings_present": false, "consistent_with_case": false, "no_signs_of_alteration": false}	The shop owner's signature cannot be read. Ask for a clearer copy.	ordin.review v2	station-reviewer	2026-12-19 22:15:07.931324+00
91ab9d6b-6f49-4130-a518-abe949f65012	c907702b-a877-454c-aeaa-35b42f8607cc	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	2cd7441f-734d-414b-a69e-97827bd867a3	accepted	reviewer_post	{"source_known": true, "legible": true, "markings_present": true, "consistent_with_case": true, "no_signs_of_alteration": true}	\N	ordin.review v2	station-reviewer	2026-12-19 22:15:19.36728+00
38cca365-7276-4f0b-ab8b-fb24ba6645d7	b00752b8-b2bc-407d-84a1-2752de7c3487	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2cd7441f-734d-414b-a69e-97827bd867a3	accepted	reviewer_post	{"source_known": true, "legible": true, "markings_present": true, "consistent_with_case": true, "no_signs_of_alteration": true}	\N	ordin.review v2	station-reviewer	2026-12-19 22:15:43.522417+00
506b381c-8abe-404d-b89d-aaf091ea0432	cff3109f-15c4-465f-a098-bc1b2c6838cf	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2cd7441f-734d-414b-a69e-97827bd867a3	accepted	reviewer_post	{"source_known": true, "legible": true, "markings_present": true, "consistent_with_case": true, "no_signs_of_alteration": true}	\N	ordin.review v2	station-reviewer	2026-12-19 22:15:43.637473+00
fe91ff79-91a3-4e58-b742-5f922ffe941c	f60148b6-7257-4386-903a-eff07af5ea0c	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2cd7441f-734d-414b-a69e-97827bd867a3	accepted	reviewer_post	{"source_known": true, "legible": true, "markings_present": true, "consistent_with_case": true, "no_signs_of_alteration": true}	\N	ordin.review v2	station-reviewer	2026-12-19 22:15:43.720347+00
c59cbe8e-9345-4949-a14d-a124f075d78e	8f8c39a4-0bf4-4a59-88be-17434203e303	42a14bbb-2edb-44ce-8aa3-67e938c9a303	2cd7441f-734d-414b-a69e-97827bd867a3	accepted	reviewer_post	{"source_known": true, "legible": true, "markings_present": true, "consistent_with_case": true, "no_signs_of_alteration": true}	\N	ordin.review v2	station-reviewer	2026-12-19 22:15:43.817429+00
\.


--
-- Data for Name: document_version; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.document_version (id, document_id, version_no, sha256, metadata_sha256, lifecycle_state, access_class, derived_from_version_id, redaction_manifest_hash, created_at, source_sha256, sha3_512, vault_sha256, original_size, original_kind, working_copy, not_read_reason) FROM stdin;
ff45ab4f-e632-47d1-b7d7-81e52e521503	26081550-b247-43d3-92f3-d497eae44df3	1	3a91f1be685926eb3679d061887c64625f377f8befdd351ec65be53ceb979b02	\N	active	normal	\N	\N	2026-12-14 05:08:55.514687+00	a04d303873b52faaa60f0d0d375db2dd1b9eadaacff4fc2c05b8f23fbd27460a	f08655fa71747715d02036447f0903f59f68dbb203a295cbea4c32c150d1cd7eb1574f087b27f0c52430d68e13caeb26fbeab29717eaf104a198c77cc6856bd1	\N	\N	\N	ready	\N
a9c993f6-f885-475a-9234-565cc455bda3	26081550-b247-43d3-92f3-d497eae44df3	2	cccb253923ce4241cda8aeda88e8f6a4c5625f201f89e180f2ec2cbaa4ab1a4f	\N	active	normal	ff45ab4f-e632-47d1-b7d7-81e52e521503	cc59d49cb77f9ff0060d9fc7cf97a542ece0d30e4a41838deddd7cbd58b5f9b7	2026-12-14 05:13:23.201301+00	\N	cc60654ff91f667dc30e036e9134146a81c987c1f7e4bd166b490a221e05d8803e7ab4808995ba930ea38c48a70add2ebbb4c6b5dfe887ba19a51cfa91ea3d32	\N	\N	\N	ready	\N
2c228ed0-a6b6-4316-a417-b48052ebc136	746c1732-1778-443c-8b11-b15d61565b02	1	39cad662ae26ca339aebdce12d5e6302e31de5d9c0ae54dc8795435b60ea331f	\N	active	normal	\N	\N	2026-12-19 10:39:35.803477+00	3357304b0cbe81d841baabd36a775c1c8a2b741ce50effcf1fbb02a19c9bf794	433ad8de7ff17c0c872f33a07ced3a5a51f2c10edde19ef11cfebec8c2efa8be097d10c3b7ffe9a36a71390551a7ce7f2933bf703c3eed3bd30b20c922e68c3a	3357304b0cbe81d841baabd36a775c1c8a2b741ce50effcf1fbb02a19c9bf794	39635	docx	ready	\N
892a22f5-d3a2-44f9-bc4a-116192a82040	1643d567-68f2-42e9-8176-0e13b5922dc1	1	b6d9b896d81a724496b2f2480d469ea54ec0099872f832c54ed119e28370ec3f	\N	active	normal	\N	\N	2026-12-19 22:15:02.417966+00	25e45a6b666d1c5b7245ed48a0c4aea81532793a95fc47de8525b6f641d57ae9	0102c6cd7d7bbc56482d8d98682b590e792308507b0c348a55b28820041b4e21fde112e1935f273ff2d51dafa70e56ca4067c510ec4afe2b0acb3c9fd3261aa3	25e45a6b666d1c5b7245ed48a0c4aea81532793a95fc47de8525b6f641d57ae9	4532	pdf	ready	\N
f21c1fca-97e7-4481-8117-b3e9b4911467	4c82a8a0-196b-4788-9822-e47556dec918	1	3fd856ac99a95111ad63f52a79907ba103c760d61f22d84d59975117759592d0	\N	active	normal	\N	\N	2026-12-19 22:15:02.522752+00	0d85a10291e3879185b29b8101e7d60bec8efe78ce1fbbfd9b2ee28982ca278a	8f3e255b1adff7f34eff4322b88eabb64bc794d7f714b937144aadc5286e7cd66fdb615219cb2f9e9033e20a8eff29ed1fe0ee487a677e02d4cae5b9a69fff77	0d85a10291e3879185b29b8101e7d60bec8efe78ce1fbbfd9b2ee28982ca278a	3498	pdf	ready	\N
f73433d7-f339-468a-a239-eca7a4da2c67	59f7aeaf-f2b9-4749-9870-f2ee983596cd	1	d5e256799fc519fb344d3a9f01239fd6858ebf99283c089789e6510edd78bfd0	\N	active	normal	\N	\N	2026-12-19 22:15:02.870495+00	37af60cad94ae96a1d437b6cb8a4523cb9c7f920797c9400dbaa383ef74b0637	6d3b797e059186377758b49ff98f27eb5f5127b8f2fa0eb074441aac66a458b4b2214d16c266eef66ca461cc4c9460349321bcedd138088035d2eaf975411388	37af60cad94ae96a1d437b6cb8a4523cb9c7f920797c9400dbaa383ef74b0637	1705476	pdf	ready	\N
07683782-d97d-4c8f-930e-390d169ec3d5	99e739ed-a669-41ed-9ad5-6e43538693da	1	d603a61e1a6ecabc95a8e277d8e8f5e671189925d98f9f8e311495246f0d6456	\N	active	normal	\N	\N	2026-12-19 22:15:02.982719+00	54199ef892064b0a542c92648c05814e0263b98c8615327899ade75e6feb2f1a	e6808184dfba2d0f2b62a58620bb6428b9022956b0661d4c875d7de6032987e535a11f3ed1c1881fd7a41d55b5898032ed9678ad976704fe735e535866d8bd6f	54199ef892064b0a542c92648c05814e0263b98c8615327899ade75e6feb2f1a	2851	pdf	ready	\N
c907702b-a877-454c-aeaa-35b42f8607cc	a84ea914-2015-4532-b22b-2d2cd4ce029f	1	2b8d6ee2624c4a158bc8732cb2476bdf9743c8cff99fdb390615ec3b8d4db6f3	\N	active	normal	\N	\N	2026-12-19 22:15:08.794343+00	346ca54254a76bda1670a6c8f63d347732eabfbf237258909bb8c5b7562c58c2	c124a91757ab3d3092fcadbfba1211df2e053c1a0c475a3d8f7f651bd197eb42750544592a3d74f1624bd43b018de4e0d7f129acaa2b3230fd3e340d70f8a6eb	346ca54254a76bda1670a6c8f63d347732eabfbf237258909bb8c5b7562c58c2	2081352	pdf	ready	\N
3f4aa017-f14d-4eef-819e-19745760b3f2	1e81b8d7-fcbc-4283-8c26-b44be65f29e3	1	d52c9f9832d88f0823ff422dcea0bf707670cebb90a7a0d673f435ee08db762b	\N	active	normal	\N	\N	2026-12-19 22:15:08.914095+00	985852966f70eaa9b4a4c975e71f80ce69f3383c6b979f0dbda65fee7429c15c	69ed29d3ffe90bcbd719289befa8083fe7ba212c5fe06778a620547d55d3ffdba1c7578a5a8621047c7d84d14b027c8aabcad6d3030705201e351dd58fe6e839	985852966f70eaa9b4a4c975e71f80ce69f3383c6b979f0dbda65fee7429c15c	3073	pdf	ready	\N
97477ae5-15b2-4281-8d9d-07c0052537d1	89499d59-b3b4-4ed0-9796-22b0243321f8	1	874669063f361db28ef501fd77c573f032c1fd7e45676eb41bc6e3ce3364ba5d	\N	active	normal	\N	\N	2026-12-19 22:15:19.769471+00	f6542451c384ec3fd72a7909f53d7dd2dd074375d4a24a4955271dfb405fd80c	8a4035fecd3949b1501dc8d2d68cb79a0e3d01ed42dafa2ef58ece121a28a621e07f139054ac296127a78395e7766ffba26a020792811733eef06758adeab777	f6542451c384ec3fd72a7909f53d7dd2dd074375d4a24a4955271dfb405fd80c	2850	pdf	ready	\N
18d2b8e7-94cf-40e1-95b5-377b1092f3f0	5ffa2da8-b236-4cee-89d2-811463387e16	1	fe3c59111bf2d878ebb581a19f9e5bbdea9863eb3c6086acabbcf1cf76992e9c	\N	active	normal	\N	\N	2026-12-19 22:15:19.911265+00	49c0cbb1bbe46239c625c0828e7dbf60ebaf97e2a15e911d52d70ad075dfb2ff	8377fab2ef94cb541d4af794ac978499872a4cfd834ee703b67eedc5fd98d016661c7346f32e2a825506f3b5c22357cd2d7483e0aaa29fd95cfb5f733dbd3c94	49c0cbb1bbe46239c625c0828e7dbf60ebaf97e2a15e911d52d70ad075dfb2ff	3907	pdf	ready	\N
75c44d4d-6c56-455a-81a2-15089c17f214	51da56fb-62a3-45fd-bfe2-e75b457861a5	1	1c3bbb9e10a13ab5d856728e6889d6b7f0a310fb2f7be3b45496f04f2ed40975	\N	active	normal	\N	\N	2026-12-19 22:15:20.001001+00	2e566945d7f7c5e977667db749eaaaffe626daa74e47b2a4d6234c7ce68d21d9	8a495b4353a44f2446ccd3b6aab3957c96419bcc59c289b17f128dc754713eb171dbd8b974157298924c9af5ed176ff5eb122cf2309877167968ea6b27f400e1	2e566945d7f7c5e977667db749eaaaffe626daa74e47b2a4d6234c7ce68d21d9	2652	pdf	ready	\N
b00752b8-b2bc-407d-84a1-2752de7c3487	e9f9bee0-b0ac-42f2-b224-c720d44585bc	1	c13eb84ce3a94c8d5a6887b851e6027c2de105345f1f58062a70a9c3d013ffad	\N	active	normal	\N	\N	2026-12-19 22:15:32.657408+00	41d134e9312eba73a636798285d5951f2ded7f0e2b44020da5e97d0ce5013e34	8a5b16ed722703aae9be3566bb7fb516597038f8ec7fbca233233403d092d13f5d42f6cc752ce4d5f2d48b72882c6c44eb4c53d17a22dd3029cb6369ac2ddd73	41d134e9312eba73a636798285d5951f2ded7f0e2b44020da5e97d0ce5013e34	3282	pdf	ready	\N
cff3109f-15c4-465f-a098-bc1b2c6838cf	fdc0441d-7bd2-4864-bec2-a040a76f126f	1	c0fb2f3a98ef0cace251bbc3e81441e1de3bed5ef80d35b56f1a9e5e45f0ab48	\N	active	normal	\N	\N	2026-12-19 22:15:32.723526+00	53d7b6aa14bacbe071b9619d0c88049ac326cca826c81f86f805c79b0bb4a1b3	04261f28d114a0688520e3f77f77ebcf0916fe459a00d2d877d417e82ac1df650dea685f7438cb0706dd1cd22f54b41c55f5e16956ae254e61039468e4b5755a	53d7b6aa14bacbe071b9619d0c88049ac326cca826c81f86f805c79b0bb4a1b3	2830	pdf	ready	\N
f60148b6-7257-4386-903a-eff07af5ea0c	9c83189e-ffaa-4b7f-befb-b2ea928b265d	1	23333cb591b577a0ec661274c2ade59f62fb186a3f98958acf6ed89dd8582945	\N	active	normal	\N	\N	2026-12-19 22:15:32.787307+00	48e9089d45f09e7a4b78812c419dfc66e3a94da071cdf2ff2d5da540c319aac4	b39b41e606ed9034521b21eca64c943f878ead98112f1a7760dd620401839ecfbcfd7ed9d12450edabb44849dab8c8f19046a4d1db4f10319b74629575a8897e	48e9089d45f09e7a4b78812c419dfc66e3a94da071cdf2ff2d5da540c319aac4	2488	pdf	ready	\N
8f8c39a4-0bf4-4a59-88be-17434203e303	ba7a062d-4ec8-4761-b437-0c8fe23d5b04	1	94dfea88c63a4faf0f28c5943acca626bfbbbda74ea03887fc30590bec636106	\N	active	normal	\N	\N	2026-12-19 22:15:32.85424+00	ff2d687307a97a854bcd7910b968ce93cf58bd14f007d79ff45c179709f8b91a	a9e7f19bd8d782ffe07103cb35ab0e08b9f9faaaf141d2c69c3e4863c83e5558c758decf9352853216f118658f5dceb96114dcff4a19b272178e2c58cd19d7a8	ff2d687307a97a854bcd7910b968ce93cf58bd14f007d79ff45c179709f8b91a	2830	pdf	ready	\N
0c762b2e-0e16-4b20-b373-0056ada4d4c6	0e727c23-59d9-4b86-ad29-d9cd9fd51a58	1	dd73ddd8673a8cec4f895d4697b599fed64067fc1e3c245417fe44ed71959f0d	\N	active	normal	\N	\N	2026-12-19 22:15:44.082016+00	0e0eceea45cfec518c19580fe24323d2fcc1421d5b9619e7f51ada9c3ad4d4d9	ce6d01f344849e41f931b13c93cb0c4dca1c56a83ba18c89f836f723259f3e336836a7d5d3854de2fcd7bf7dabbaa5e745bcb8f4845169b35168b06c26c8b92e	0e0eceea45cfec518c19580fe24323d2fcc1421d5b9619e7f51ada9c3ad4d4d9	3098	pdf	ready	\N
005897f9-cbb7-4fce-af15-d00824587e37	da241094-dbfb-4cb4-8db2-ffee1cf184d7	1	9e0cda429ea261fc04deb26e2751526ba0bb63a6d6c0f6eb8c13bb44ab627071	\N	active	normal	\N	\N	2026-12-19 22:15:44.467544+00	7964abbdd2452c617e64ff69154cc4c1626ff2faec9d112b9aad544b08953368	9050e0a0284e6cbd9d2804614b9289f0a63159c1b9563e5e4bd2b080177725470479f52168e084f7a7575d1a4eaf0ca303648864c1a95b207fc2bda4220b7b57	7964abbdd2452c617e64ff69154cc4c1626ff2faec9d112b9aad544b08953368	2624	pdf	ready	\N
a90b75d7-46a2-4770-81da-aca9d369d5df	8802f4f6-ccbf-4e06-bf8c-2f4086a45320	1	1a72a986e8d57d7e29442287865f975cf7f0c31b56805905896907da7efe1fd3	\N	active	normal	\N	\N	2026-12-19 22:15:54.793608+00	63d5232edd1b025cd01eb3262bdaa8ed53da6b25d81db027a4d3ba322a480414	03f750d1d6dceec6cba7890f1e7515ed4fcb9a983f81ecc13f09dc9f4f2425081480494ebe4aaedd112cbd522d2fd6c1d052085247107f7bdd0df644b97da74f	63d5232edd1b025cd01eb3262bdaa8ed53da6b25d81db027a4d3ba322a480414	2286	pdf	ready	\N
\.


--
-- Data for Name: export_record; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.export_record (id, case_id, actor_id, exported_at, scope, disclosure, row_count, byte_count, excluded_count) FROM stdin;
6c35997b-6533-467c-844d-f5f9eb5e6c9b	bebb4efc-7445-464b-91bc-b693886e2b10	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:13:29.627995+00	version	original	1	407798	0
\.


--
-- Data for Name: extracted_field; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.extracted_field (id, version_id, case_id, field_key, value, source, source_span_start, source_span_end, confidence, provider, model, prompt_version, status, verified_by, verified_at, entered_by, entered_at, created_at) FROM stdin;
322a0bdd-b033-4afa-b249-29018992afae	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	case_reference	[PROTECTED_MINOR_IDENTITY_DO_NOT_DISCLOSE] [PII REDACT].	regex	3320	3376	1	ordin.regex	case_reference.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:14:34.245158+00	\N	\N	2026-12-14 05:08:59.778753+00
d1f50d96-35a5-4e12-8905-b6dad90d879a	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	statutory_reference_1	BSA 63	regex	238	246	1	ordin.regex	statutory.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:14:40.928146+00	\N	\N	2026-12-14 05:08:59.778753+00
644aca4d-b82f-44af-9196-2954c9e35eb4	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	statutory_reference_2	BNSS 193	regex	863	873	1	ordin.regex	statutory.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:14:45.355225+00	\N	\N	2026-12-14 05:08:59.778753+00
37674c34-6cf8-49a2-ac8a-bef845244905	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	statutory_reference_3	BNSS 173	regex	944	954	1	ordin.regex	statutory.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:14:51.410593+00	\N	\N	2026-12-14 05:08:59.778753+00
391cf658-c0bd-4899-89b7-5301438df505	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	statutory_reference_4	BNS 351	regex	1426	1435	1	ordin.regex	statutory.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:14:56.696092+00	\N	\N	2026-12-14 05:08:59.778753+00
43c67bbf-1e45-469c-954e-281f77149b64	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	statutory_reference_5	BNS 118	regex	1502	1511	1	ordin.regex	statutory.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:15:03.276779+00	\N	\N	2026-12-14 05:08:59.778753+00
1a7e26ae-3559-417f-b94e-c0def5088874	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	statutory_reference_6	BNSS 94	regex	1614	1623	1	ordin.regex	statutory.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:15:11.475183+00	\N	\N	2026-12-14 05:08:59.778753+00
162c1fdb-3577-4eb3-8be1-6f57edd683e7	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	statutory_reference_7	BNSS 180	regex	2082	2092	1	ordin.regex	statutory.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:15:16.895267+00	\N	\N	2026-12-14 05:08:59.778753+00
d4f43f4c-1302-4917-9717-9c47d6bc5d59	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	statutory_reference_8	BSA 63	regex	3008	3016	1	ordin.regex	statutory.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:15:22.079016+00	\N	\N	2026-12-14 05:08:59.778753+00
3d260cc9-1c89-45cf-ac01-686ee72e982a	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	statutory_reference_9	BNSS 193	regex	3818	3828	1	ordin.regex	statutory.v1	\N	verified	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:15:30.10114+00	\N	\N	2026-12-14 05:08:59.778753+00
cb6ccc90-4739-4d4d-8b19-c29adb8b65ec	f73433d7-f339-468a-a239-eca7a4da2c67	6113afa2-2e96-41a5-b843-4c50f0285815	witness_name	मोहन तांबे	regex	140	150	1	ordin.regex	witness_name.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:04.941243+00
c4608a3a-d81e-4e75-9e19-5db2e1ff4e7f	f73433d7-f339-468a-a239-eca7a4da2c67	6113afa2-2e96-41a5-b843-4c50f0285815	date_of_incident	26 November 2026	regex	109	125	1	ordin.regex	date_of_incident.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:04.941243+00
99473530-60d1-46ea-82b2-dfaff5e6a1a2	892a22f5-d3a2-44f9-bc4a-116192a82040	6113afa2-2e96-41a5-b843-4c50f0285815	case_reference	MUM-BDR/2026/0001	regex	87	104	1	ordin.regex	case_reference.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.237692+00	\N	\N	2026-12-19 22:15:02.833189+00
34d023e7-7719-41c4-b8ab-c450f5d7c6ef	892a22f5-d3a2-44f9-bc4a-116192a82040	6113afa2-2e96-41a5-b843-4c50f0285815	complainant_address	12 Neem Lane, Bandra	regex	225	245	1	ordin.regex	complainant_address.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.259173+00	\N	\N	2026-12-19 22:15:02.833189+00
80a4a61b-b669-41d7-a85c-a024435398db	892a22f5-d3a2-44f9-bc4a-116192a82040	6113afa2-2e96-41a5-b843-4c50f0285815	complainant_name	Ramesh Gawde	regex	191	203	1	ordin.regex	complainant_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.276496+00	\N	\N	2026-12-19 22:15:02.833189+00
a0145669-c85d-404d-bad7-3e9faa2192fd	892a22f5-d3a2-44f9-bc4a-116192a82040	6113afa2-2e96-41a5-b843-4c50f0285815	complainant_phone	0900000201	regex	265	275	1	ordin.regex	complainant_phone.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.294756+00	\N	\N	2026-12-19 22:15:02.833189+00
150b9719-50ca-46bf-96fe-17772def2d38	892a22f5-d3a2-44f9-bc4a-116192a82040	6113afa2-2e96-41a5-b843-4c50f0285815	date_of_incident	26 November 2026	regex	123	139	1	ordin.regex	date_of_incident.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.312327+00	\N	\N	2026-12-19 22:15:02.833189+00
6cc55d6b-29d4-4a1f-a2b2-5e0a58ec508a	892a22f5-d3a2-44f9-bc4a-116192a82040	6113afa2-2e96-41a5-b843-4c50f0285815	date_of_report	26 November 2026	regex	156	172	1	ordin.regex	date_of_report.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.329386+00	\N	\N	2026-12-19 22:15:02.833189+00
e7622d0d-6fac-4d97-8866-540262abaec8	892a22f5-d3a2-44f9-bc4a-116192a82040	6113afa2-2e96-41a5-b843-4c50f0285815	officer_name	Meera Kulkarni	regex	290	304	1	ordin.regex	officer_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.346688+00	\N	\N	2026-12-19 22:15:02.833189+00
ed89cbe7-93fb-4f58-961d-14f40dcb048a	892a22f5-d3a2-44f9-bc4a-116192a82040	6113afa2-2e96-41a5-b843-4c50f0285815	statutory_reference_1	BNS 303	regex	712	719	1	ordin.regex	statutory.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.362667+00	\N	\N	2026-12-19 22:15:02.833189+00
49673211-0094-4211-9df7-afb295fda5fe	f21c1fca-97e7-4481-8117-b3e9b4911467	6113afa2-2e96-41a5-b843-4c50f0285815	case_reference	MUM-BDR/2026/0001	regex	80	97	1	ordin.regex	case_reference.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.396001+00	\N	\N	2026-12-19 22:15:04.029744+00
be7ecc6f-caaa-4205-bc84-b88076005df6	f21c1fca-97e7-4481-8117-b3e9b4911467	6113afa2-2e96-41a5-b843-4c50f0285815	date_of_incident	26 November 2026	regex	116	132	1	ordin.regex	date_of_incident.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.413147+00	\N	\N	2026-12-19 22:15:04.029744+00
a331360e-09d7-4abc-b89d-b9c5b453f50e	f21c1fca-97e7-4481-8117-b3e9b4911467	6113afa2-2e96-41a5-b843-4c50f0285815	officer_name	Meera Kulkarni	regex	175	189	1	ordin.regex	officer_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.429677+00	\N	\N	2026-12-19 22:15:04.029744+00
a4ee47cf-8078-4c42-8cad-83c7114daec0	f21c1fca-97e7-4481-8117-b3e9b4911467	6113afa2-2e96-41a5-b843-4c50f0285815	witness_name	Sushila Tambe	regex	147	160	1	ordin.regex	witness_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.446412+00	\N	\N	2026-12-19 22:15:04.029744+00
e896cb28-2c4d-4f7e-90af-004a81ea5ae4	07683782-d97d-4c8f-930e-390d169ec3d5	6113afa2-2e96-41a5-b843-4c50f0285815	case_reference	MUM-BDR/2026/0001	regex	75	92	1	ordin.regex	case_reference.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.478919+00	\N	\N	2026-12-19 22:15:05.830853+00
0f28b8fa-4387-4558-a6d9-7605dd816d64	07683782-d97d-4c8f-930e-390d169ec3d5	6113afa2-2e96-41a5-b843-4c50f0285815	date_of_incident	03 December 2026	regex	111	127	1	ordin.regex	date_of_incident.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.495413+00	\N	\N	2026-12-19 22:15:05.830853+00
12dc9458-fad3-420f-8325-2de5d7befdb7	07683782-d97d-4c8f-930e-390d169ec3d5	6113afa2-2e96-41a5-b843-4c50f0285815	officer_name	Meera Kulkarni	regex	142	156	1	ordin.regex	officer_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.511856+00	\N	\N	2026-12-19 22:15:05.830853+00
6d1e8e07-9b40-4ae1-af9c-c39f18cf22cc	f73433d7-f339-468a-a239-eca7a4da2c67	6113afa2-2e96-41a5-b843-4c50f0285815	case_reference	MUM-BDR/2026/0001	regex	73	90	1	ordin.regex	case_reference.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.545654+00	\N	\N	2026-12-19 22:15:04.941243+00
7588876c-80a0-470f-9400-80d5d80036d5	3f4aa017-f14d-4eef-819e-19745760b3f2	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	witness_name	Dinesh Mhatre	regex	147	160	1	ordin.regex	witness_name.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:17.714451+00
85a8b5de-7420-4145-8c9d-9c08a5ee88b8	c907702b-a877-454c-aeaa-35b42f8607cc	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	case_reference	MUM-BDR/2026/0002	regex	72	89	1	ordin.regex	case_reference.mr1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:19.253668+00	\N	\N	2026-12-19 22:15:16.540255+00
cae74010-20ee-40a1-8440-460658e873de	c907702b-a877-454c-aeaa-35b42f8607cc	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	complainant_name	सुनीता भोईर	regex	140	151	1	ordin.regex	complainant_name.mr1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:19.272718+00	\N	\N	2026-12-19 22:15:16.540255+00
7d1feceb-5e83-4bdc-a36f-d0f6b1869130	c907702b-a877-454c-aeaa-35b42f8607cc	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	date_of_incident	19 November 2026	regex	105	121	1	ordin.regex	date_of_incident.mr1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:19.292928+00	\N	\N	2026-12-19 22:15:16.540255+00
e412777f-eb1a-4da0-9b8e-f5b194f5875d	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	589797f6-d2e6-4093-bdfd-edbfcb46480a	officer_name	Meera Kulkarni	regex	249	263	1	ordin.regex	officer_name.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:29.059455+00
926f0418-e124-49a0-9d2c-4dc1434d10ef	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	589797f6-d2e6-4093-bdfd-edbfcb46480a	date_of_incident	08 December 2026	regex	123	139	1	ordin.regex	date_of_incident.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:29.059455+00
37f107a8-c0b5-4eb4-877f-0b5cb47df5de	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	589797f6-d2e6-4093-bdfd-edbfcb46480a	date_of_report	09 December 2026	regex	156	172	1	ordin.regex	date_of_report.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:29.059455+00
ba7fdd6d-c36f-4877-bee8-48ac524116d5	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	589797f6-d2e6-4093-bdfd-edbfcb46480a	complainant_name	Fatima Ansari	regex	191	204	1	ordin.regex	complainant_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:32.487668+00	\N	\N	2026-12-19 22:15:29.059455+00
1bd7ff86-969a-411d-a2cb-2d2bcba13a78	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	589797f6-d2e6-4093-bdfd-edbfcb46480a	complainant_phone	0900000203	regex	224	234	1	ordin.regex	complainant_phone.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:32.505671+00	\N	\N	2026-12-19 22:15:29.059455+00
b3b98c67-824f-4d00-8d79-cc980ecd9998	3f4aa017-f14d-4eef-819e-19745760b3f2	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	officer_name	Meera Kulkarni	regex	175	189	1	ordin.regex	officer_name.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:17.714451+00
f4ad28aa-c081-46de-bd7b-768580341618	3f4aa017-f14d-4eef-819e-19745760b3f2	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	case_reference	MUM-BDR/2026/0002	regex	80	97	1	ordin.regex	case_reference.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:17.714451+00
5345e205-0542-45db-9206-8fcf43625d46	3f4aa017-f14d-4eef-819e-19745760b3f2	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	date_of_incident	19 November 2026	regex	116	132	1	ordin.regex	date_of_incident.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:17.714451+00
ebab95c6-0a4d-4572-8011-99c527e011b1	97477ae5-15b2-4281-8d9d-07c0052537d1	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	case_reference	MUM-BDR/2026/0002	regex	80	97	1	ordin.regex	case_reference.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:28.413846+00
1324a5da-a3a8-412d-a7ee-0a22ff0b5916	97477ae5-15b2-4281-8d9d-07c0052537d1	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	date_of_report	11 December 2026	regex	114	130	1	ordin.regex	date_of_report.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:28.413846+00
4395f9e2-226f-47a7-9a8c-404b51b52fe1	75c44d4d-6c56-455a-81a2-15089c17f214	589797f6-d2e6-4093-bdfd-edbfcb46480a	case_reference	MUM-BDR/2026/0003	regex	82	99	1	ordin.regex	case_reference.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:29.787566+00
5500d480-d4eb-4ba9-aa7d-61fafd355d9f	75c44d4d-6c56-455a-81a2-15089c17f214	589797f6-d2e6-4093-bdfd-edbfcb46480a	date_of_report	14 December 2026	regex	116	132	1	ordin.regex	date_of_report.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:29.787566+00
b9358b38-0d5f-4b6a-8c00-6b5e8e9495fe	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	589797f6-d2e6-4093-bdfd-edbfcb46480a	statutory_reference_1	BNS 318	regex	553	560	1	ordin.regex	statutory.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:29.059455+00
e47aaf26-e2fe-401e-b9b4-ab3534d514ed	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	589797f6-d2e6-4093-bdfd-edbfcb46480a	case_reference	MUM-BDR/2026/0003	regex	87	104	1	ordin.regex	case_reference.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:32.467755+00	\N	\N	2026-12-19 22:15:29.059455+00
e98a5a28-4461-4e40-ba51-4aae009aea49	b00752b8-b2bc-407d-84a1-2752de7c3487	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case_reference	MUM-BDR/2026/0004	regex	87	104	1	ordin.regex	case_reference.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.384878+00	\N	\N	2026-12-19 22:15:40.478278+00
27befe6f-09d1-4dc4-a952-ab6480d9ce5c	b00752b8-b2bc-407d-84a1-2752de7c3487	42a14bbb-2edb-44ce-8aa3-67e938c9a303	complainant_name	Prakash Shinde	regex	189	203	1	ordin.regex	complainant_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.402061+00	\N	\N	2026-12-19 22:15:40.478278+00
62b4fad9-eb02-47dc-b987-19d42f406009	b00752b8-b2bc-407d-84a1-2752de7c3487	42a14bbb-2edb-44ce-8aa3-67e938c9a303	date_of_incident	23 October 2026	regex	123	138	1	ordin.regex	date_of_incident.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.418769+00	\N	\N	2026-12-19 22:15:40.478278+00
ac1400d5-6380-4fc9-a29b-d1bfb1d83c03	b00752b8-b2bc-407d-84a1-2752de7c3487	42a14bbb-2edb-44ce-8aa3-67e938c9a303	date_of_report	23 October 2026	regex	155	170	1	ordin.regex	date_of_report.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.435989+00	\N	\N	2026-12-19 22:15:40.478278+00
766e12fa-7ff9-4d14-b54f-156619445785	b00752b8-b2bc-407d-84a1-2752de7c3487	42a14bbb-2edb-44ce-8aa3-67e938c9a303	officer_name	Meera Kulkarni	regex	218	232	1	ordin.regex	officer_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.453043+00	\N	\N	2026-12-19 22:15:40.478278+00
5d57912d-152c-4d96-8458-087b3f456e8f	b00752b8-b2bc-407d-84a1-2752de7c3487	42a14bbb-2edb-44ce-8aa3-67e938c9a303	statutory_reference_1	BNS 115	regex	417	424	1	ordin.regex	statutory.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.470363+00	\N	\N	2026-12-19 22:15:40.478278+00
f2ee5aba-358d-45bb-9740-d5594040b729	b00752b8-b2bc-407d-84a1-2752de7c3487	42a14bbb-2edb-44ce-8aa3-67e938c9a303	statutory_reference_2	BNS 351	regex	429	436	1	ordin.regex	statutory.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.487931+00	\N	\N	2026-12-19 22:15:40.478278+00
10fdc9a3-2e44-452d-a58f-efcc3109702f	cff3109f-15c4-465f-a098-bc1b2c6838cf	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case_reference	MUM-BDR/2026/0004	regex	80	97	1	ordin.regex	case_reference.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.55278+00	\N	\N	2026-12-19 22:15:41.181594+00
116009c9-0e64-4ec4-8d5e-2ee5d98a0d2d	cff3109f-15c4-465f-a098-bc1b2c6838cf	42a14bbb-2edb-44ce-8aa3-67e938c9a303	date_of_incident	23 October 2026	regex	116	131	1	ordin.regex	date_of_incident.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.568879+00	\N	\N	2026-12-19 22:15:41.181594+00
92065e3c-1074-4fac-8656-a915d1356613	cff3109f-15c4-465f-a098-bc1b2c6838cf	42a14bbb-2edb-44ce-8aa3-67e938c9a303	officer_name	Meera Kulkarni	regex	175	189	1	ordin.regex	officer_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.585676+00	\N	\N	2026-12-19 22:15:41.181594+00
f801fd72-83b8-42a5-a111-b50a4403a676	cff3109f-15c4-465f-a098-bc1b2c6838cf	42a14bbb-2edb-44ce-8aa3-67e938c9a303	witness_name	Anita Lokhande	regex	146	160	1	ordin.regex	witness_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.603604+00	\N	\N	2026-12-19 22:15:41.181594+00
879121e7-3ccc-4ed6-ac9c-632431a6bcb1	f60148b6-7257-4386-903a-eff07af5ea0c	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case_reference	MUM-BDR/2026/0004	regex	89	106	1	ordin.regex	case_reference.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.668019+00	\N	\N	2026-12-19 22:15:41.804113+00
5beddebe-993b-4fae-befb-21c5ff6ba853	f60148b6-7257-4386-903a-eff07af5ea0c	42a14bbb-2edb-44ce-8aa3-67e938c9a303	date_of_report	24 October 2026	regex	123	138	1	ordin.regex	date_of_report.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.685523+00	\N	\N	2026-12-19 22:15:41.804113+00
0934fff9-7e77-4165-a212-b57e5ad09305	8f8c39a4-0bf4-4a59-88be-17434203e303	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case_reference	MUM-BDR/2026/0004	regex	75	92	1	ordin.regex	case_reference.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.751183+00	\N	\N	2026-12-19 22:15:42.438778+00
9dc80d40-3352-42ca-8075-e45b937a0522	8f8c39a4-0bf4-4a59-88be-17434203e303	42a14bbb-2edb-44ce-8aa3-67e938c9a303	date_of_filing	12 December 2026	regex	109	125	1	ordin.regex	date_of_filing.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.767868+00	\N	\N	2026-12-19 22:15:42.438778+00
c82714ba-a098-434a-bcab-625b3fb917e3	8f8c39a4-0bf4-4a59-88be-17434203e303	42a14bbb-2edb-44ce-8aa3-67e938c9a303	officer_name	Meera Kulkarni	regex	140	154	1	ordin.regex	officer_name.v1	\N	verified	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.785399+00	\N	\N	2026-12-19 22:15:42.438778+00
dd6b717d-e736-49da-afca-c61546d0d6a1	0c762b2e-0e16-4b20-b373-0056ada4d4c6	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	complainant_name	Kavita Nair	regex	158	169	1	ordin.regex	complainant_name.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:53.117194+00
722848de-8006-4cdf-b7de-85c904afe940	0c762b2e-0e16-4b20-b373-0056ada4d4c6	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	officer_name	Meera Kulkarni	regex	184	198	1	ordin.regex	officer_name.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:53.117194+00
27fef4dd-2960-455f-9557-10bc4b67c79e	0c762b2e-0e16-4b20-b373-0056ada4d4c6	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	case_reference	MUM-BDR/2026/0005	regex	87	104	1	ordin.regex	case_reference.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:53.117194+00
f338e180-f5ea-4c3a-bb7b-18fa92d5a46d	0c762b2e-0e16-4b20-b373-0056ada4d4c6	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	date_of_incident	05 December 2026	regex	123	139	1	ordin.regex	date_of_incident.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:53.117194+00
e7638830-6a84-4c51-af99-3894c7183788	0c762b2e-0e16-4b20-b373-0056ada4d4c6	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	statutory_reference_1	BNS 78	regex	368	374	1	ordin.regex	statutory.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:53.117194+00
e99200be-1dfa-4ef9-82ac-70e1bfd906d5	005897f9-cbb7-4fce-af15-d00824587e37	65be8a71-0002-4e35-9e40-cb6b7888169d	complainant_name	Harish Dalvi	regex	150	162	1	ordin.regex	complainant_name.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:53.746725+00
60767347-54ea-4cec-9200-95da311d58c9	005897f9-cbb7-4fce-af15-d00824587e37	65be8a71-0002-4e35-9e40-cb6b7888169d	case_reference	MUM-BDR/2026/0006	regex	79	96	1	ordin.regex	case_reference.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:53.746725+00
e5037945-712b-4a52-83d2-2b01463a5ba2	005897f9-cbb7-4fce-af15-d00824587e37	65be8a71-0002-4e35-9e40-cb6b7888169d	date_of_incident	19 December 2026	regex	115	131	1	ordin.regex	date_of_incident.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:15:53.746725+00
94d8c09a-5227-468d-8a8c-cf0597b9a2a6	a90b75d7-46a2-4770-81da-aca9d369d5df	42a70726-fcc7-429f-8bab-cde0d2f41183	case_reference	MUM-BDR/2026/0007	regex	83	100	1	ordin.regex	case_reference.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:16:04.396044+00
455f406e-b08c-4db6-871c-3cdccc5ed554	a90b75d7-46a2-4770-81da-aca9d369d5df	42a70726-fcc7-429f-8bab-cde0d2f41183	date_of_report	17 December 2026	regex	117	133	1	ordin.regex	date_of_report.v1	\N	draft	\N	\N	\N	\N	2026-12-19 22:16:04.396044+00
\.


--
-- Data for Name: identity_unmask; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.identity_unmask (id, case_id, document_id, actor_id, post_id, reason, declared_at, expires_at) FROM stdin;
\.


--
-- Data for Name: jurisdiction; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.jurisdiction (id, name, code, parent_id, level) FROM stdin;
5647433c-4fd8-4fc2-90a0-22b1aa3fe126	Zone 1	MUM-Z1	51c0ef49-2a38-4be8-a066-f098211f8a2f	district
deed0703-4866-408b-be17-b3e3f134ed7d	Colaba Division	MUM-Z1-COL	5647433c-4fd8-4fc2-90a0-22b1aa3fe126	subdivision
d259ce80-d644-46c0-9a51-637bc15e7ac6	Colaba	MUM-COL	deed0703-4866-408b-be17-b3e3f134ed7d	station
85fee918-509d-4efa-82ff-0ca883b41cfd	Cuffe Parade	MUM-CFP	deed0703-4866-408b-be17-b3e3f134ed7d	station
0760fe66-49bf-4ac0-b0f9-cc6a29be00a4	Azad Maidan Division	MUM-Z1-AZM	5647433c-4fd8-4fc2-90a0-22b1aa3fe126	subdivision
56545fdc-6ae2-45cf-a98d-f5edb3e86845	Azad Maidan	MUM-AZM	0760fe66-49bf-4ac0-b0f9-cc6a29be00a4	station
1d60e8fa-f494-4029-95e3-a6e486d7483b	Marine Drive	MUM-MDR	0760fe66-49bf-4ac0-b0f9-cc6a29be00a4	station
9ef860bb-bd6c-442d-8302-2c1d6d37160f	Zone 5	MUM-Z5	b2f37f70-d526-4440-a12c-062658e51d92	district
2a42f6df-ceda-4788-a337-b5eaa238e0dc	Dadar Division	MUM-Z5-DDR	9ef860bb-bd6c-442d-8302-2c1d6d37160f	subdivision
f4c392d5-5c60-49e6-b5ad-dcdf88c486b0	Dadar	MUM-DDR	2a42f6df-ceda-4788-a337-b5eaa238e0dc	station
34922406-7dba-489f-80e7-8312421b3997	Shivaji Park	MUM-SHP	2a42f6df-ceda-4788-a337-b5eaa238e0dc	station
9535747f-f7be-49f8-8e38-b5c5f0500fa4	Mahim	MUM-MHM	2a42f6df-ceda-4788-a337-b5eaa238e0dc	station
ab930950-21a0-4e1a-a40c-ab95832e94ba	Zone 9	MUM-Z9	335da688-1fb2-4aca-86ec-ccc546d2c933	district
05653ee3-3d8f-4793-a5b1-088334b567b9	Bandra Division	MUM-Z9-BDR	ab930950-21a0-4e1a-a40c-ab95832e94ba	subdivision
cd41c183-72b2-4196-9a52-208b1e9ef886	Bandra	MUM-BDR	05653ee3-3d8f-4793-a5b1-088334b567b9	station
37843da0-0c2d-4b11-8f4f-607192fc6199	Khar	MUM-KHR	05653ee3-3d8f-4793-a5b1-088334b567b9	station
b821d5e2-0037-4788-bb38-c89b6159f2b1	Juhu Division	MUM-Z9-JUH	ab930950-21a0-4e1a-a40c-ab95832e94ba	subdivision
ee4fd8a5-09be-4016-9325-3fd0382575c5	Juhu	MUM-JUH	b821d5e2-0037-4788-bb38-c89b6159f2b1	station
12fbce56-b732-49ee-b34c-11422da4a620	Santacruz	MUM-STC	b821d5e2-0037-4788-bb38-c89b6159f2b1	station
7f3dbaa1-43fa-43e5-9f77-161097190927	Vile Parle	MUM-VLP	b821d5e2-0037-4788-bb38-c89b6159f2b1	station
c064f74b-2ef9-4597-bf63-fa26c6fefb6e	Mumbai Commissionerate	MUM-CP	\N	state
51c0ef49-2a38-4be8-a066-f098211f8a2f	South Region	MUM-RS	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	range
b2f37f70-d526-4440-a12c-062658e51d92	Central Region	MUM-RC	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	range
335da688-1fb2-4aca-86ec-ccc546d2c933	West Region	MUM-RW	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	range
\.


--
-- Data for Name: notice; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.notice (id, kind, recipient_post_id, recipient_user_id, case_id, actor_id, object_id, created_at, seen_at, seen_by, emailed_at) FROM stdin;
efdfd2cf-b5fc-424a-824a-380689fca509	access_given	1069315f-8f48-47e2-8278-ac1d60fc895f	6f19135b-7bf4-4dcd-9dea-520b76c424bd	6113afa2-2e96-41a5-b843-4c50f0285815	5843b920-6d1f-4690-883b-1c65babd9582	2f813f30-7386-41bc-9c7c-34f0df0231d2	2026-12-19 22:15:01.474813+00	\N	\N	\N
d5551de6-1b5d-409b-a1d1-4f549f3a0f2c	custody_awaited	7807a5b6-9146-4ddf-a743-60ca3f017776	\N	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	3aecdfb8-b25a-4f6c-aa13-2f74f190150c	2026-12-19 22:15:08.002117+00	\N	\N	\N
243472ef-2b28-402b-ac6f-76b53b58f9c0	custody_awaited	7807a5b6-9146-4ddf-a743-60ca3f017776	\N	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	f0b04c0c-0a20-4f78-9d9d-7e887c9e5e40	2026-12-19 22:15:08.312475+00	\N	\N	\N
3dea3600-dfbf-40b1-8f9a-ac35b2d2ce7b	diary_submitted	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	\N	6113afa2-2e96-41a5-b843-4c50f0285815	6f19135b-7bf4-4dcd-9dea-520b76c424bd	4fb7f256-ae39-4806-ad42-04d8c79e60f0	2026-12-19 22:15:08.355689+00	\N	\N	\N
5318f380-74ff-4e79-a293-0df0acf14fb7	access_given	1069315f-8f48-47e2-8278-ac1d60fc895f	6f19135b-7bf4-4dcd-9dea-520b76c424bd	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	5843b920-6d1f-4690-883b-1c65babd9582	730fcbee-eb5e-45e4-b9c1-7e36583e88ce	2026-12-19 22:15:08.390841+00	\N	\N	\N
464f2b36-9c78-42b0-871e-73a6e90a3d47	custody_awaited	7807a5b6-9146-4ddf-a743-60ca3f017776	\N	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	6f19135b-7bf4-4dcd-9dea-520b76c424bd	769076a9-2f5d-4b51-8ded-0ddd05b25239	2026-12-19 22:15:19.417829+00	\N	\N	\N
e9705ee0-ae14-4b96-b332-f02dcffd80a9	lab_dispatched	d56de590-3dbd-49e5-8b7a-b02a6ee767e4	\N	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	c1a59bb9-9b71-4189-8214-677fefb124ce	769076a9-2f5d-4b51-8ded-0ddd05b25239	2026-12-19 22:15:19.448346+00	\N	\N	\N
ed695cdd-b70d-464d-8ca4-33de38e79535	access_given	1069315f-8f48-47e2-8278-ac1d60fc895f	6f19135b-7bf4-4dcd-9dea-520b76c424bd	589797f6-d2e6-4093-bdfd-edbfcb46480a	5843b920-6d1f-4690-883b-1c65babd9582	5bc5f2c6-1602-434a-812f-85f4f4ce4c3c	2026-12-19 22:15:19.822581+00	\N	\N	\N
709f352d-7cc6-4dd7-91eb-d17bda394abd	access_given	1069315f-8f48-47e2-8278-ac1d60fc895f	6f19135b-7bf4-4dcd-9dea-520b76c424bd	42a14bbb-2edb-44ce-8aa3-67e938c9a303	5843b920-6d1f-4690-883b-1c65babd9582	2fea5e76-fe7a-49fd-a0e8-d06ba3a0072d	2026-12-19 22:15:32.57764+00	\N	\N	\N
f81a8886-acf0-484c-938d-4f22576cd7f1	custody_awaited	7807a5b6-9146-4ddf-a743-60ca3f017776	\N	42a14bbb-2edb-44ce-8aa3-67e938c9a303	6f19135b-7bf4-4dcd-9dea-520b76c424bd	28e6d570-4793-445a-98c5-c96495b4366a	2026-12-19 22:15:43.878467+00	\N	\N	\N
4f08951b-62db-432a-8b63-99a0bb87b3ad	prosecution_opened	c6685852-def2-4153-a21e-7be136dbc5cb	\N	42a14bbb-2edb-44ce-8aa3-67e938c9a303	5843b920-6d1f-4690-883b-1c65babd9582	344efdf7-d897-4aac-bc3a-504a1b43d8a4	2026-12-19 22:15:43.925729+00	\N	\N	\N
f0bb146a-d6a8-490e-9ed4-abc451f8903b	bundle_received	566bb187-851a-4b5a-83fe-d9f17653aa2a	\N	42a14bbb-2edb-44ce-8aa3-67e938c9a303	5843b920-6d1f-4690-883b-1c65babd9582	ac38ce42-27f2-4f05-890d-f6cbf38e67b7	2026-12-19 22:15:43.954168+00	\N	\N	\N
dda2f2a7-ab5b-4f08-a953-89ee8707a75f	access_given	1069315f-8f48-47e2-8278-ac1d60fc895f	6f19135b-7bf4-4dcd-9dea-520b76c424bd	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	5843b920-6d1f-4690-883b-1c65babd9582	b182adf8-2ede-42a0-9f74-bf0650672f30	2026-12-19 22:15:44.000575+00	\N	\N	\N
d041bf1b-c66a-46b6-8054-55f93eac205b	access_given	1069315f-8f48-47e2-8278-ac1d60fc895f	6f19135b-7bf4-4dcd-9dea-520b76c424bd	65be8a71-0002-4e35-9e40-cb6b7888169d	5843b920-6d1f-4690-883b-1c65babd9582	96abb096-4088-4d93-8f84-157512311bb6	2026-12-19 22:15:44.123351+00	\N	\N	\N
944c5bd1-b1f2-49b4-b4f9-3280c0b12cea	transfer_requested	cd621d6e-ebb1-4e4a-a1f5-7ea79c3d113a	\N	65be8a71-0002-4e35-9e40-cb6b7888169d	5843b920-6d1f-4690-883b-1c65babd9582	919bcf0b-c255-4a86-a455-41cc2290e01d	2026-12-19 22:15:54.700313+00	\N	\N	\N
656637f7-f45e-4ad1-bff0-5680e43302d8	access_given	1069315f-8f48-47e2-8278-ac1d60fc895f	6f19135b-7bf4-4dcd-9dea-520b76c424bd	42a70726-fcc7-429f-8bab-cde0d2f41183	5843b920-6d1f-4690-883b-1c65babd9582	3091a3f3-2046-42f3-a724-a436aaadca9d	2026-12-19 22:15:54.735174+00	\N	\N	\N
\.


--
-- Data for Name: ocr_text; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ocr_text (id, version_id, text, method, provider, model, maturity, mean_confidence, requires_manual_entry, created_at) FROM stdin;
b32c9da9-eb03-4bd6-b10c-f5ba0c90c604	ff45ab4f-e632-47d1-b7d7-81e52e521503	SYNTHETIC SPECIMEN DATA — ALL-IN-ONE ORDIN PROTOTYPE TEST FILE — NOT FOR OPERATIONAL USE\nUNIFIED CASE DOSSIER — VRN-N/2026/0001\nComprehensive test document covering OCR, BNS/BNSS/BSA NLP extraction, Pll redaction, Restricted/Sealed RBAC,\nBSA § 63(4)(c) certification, and Case Completeness checks.\nCase ID VRN-N/2026/0001 (Assault at Sector 9 — Nightclub Incident)\nPolice Station Sector 9 North Police Station (Synthetic Jurisdiction)\nRegistration / Occurrence Registered: 2026-08-14 23:45 IST | Occurred: 2026-08-14 22:15 IST\nDesignated lO SI Rajeshwar Kulkarni (Badge ID: 10-4419)\nApplicable Acts & Sections BNS 2023: § 115(2), § 118(1), § 351(2) | BNSS 2023: § 173, § 180, § 94 | BSA 2023: § 63(4)(c)\nSensitivity Classification RESTRICTED (Contains Victim/Witness PII, Medical Record & Sealed Sub-Block)\nStatutory Deadline 60-Day Charge Sheet Filing Deadline (BNSS § 193): 2026-10-13 — STATUS: MISSING / PENDING\n1. FIRST INFORMATION REPORT (BNSS § 173) — NLP & PII REDACTION TEST\nComplainant / Victim: Ananya Deshmukh (Age 26, F) [PIl_REDACT] | Phone: +91-98200-00112 [PII REDACT] |\nAddress: Flat 402, Lotus Residency, Sector 9 [PII REDACT]\nAccused: Vikramaditya Rao | Vehicle: Dark grey sedan, partial plate MH-46-XX-9012\nOn 14 August 2026 at approximately 22:15 hrs, complainant Ananya Deshmukh was exiting Club Meridian, Sector 9, when\naccused Vikramaditya Rao obstructed her path, issued criminal intimidation threats (BNS § 351(2)), and struck her on the\nleft forearm with a blunt metal baton (BNS § 118(1), § 115(2)), causing visible laceration and swelling. CCTV DVR\npreservation notice was issued under BNSS § 94.\n2. MEDICO-LEGAL CERTIFICATE (MLC-2026-08914) — RESTRICTED RBAC TEST\nExamining Officer: Dr. Meenakshi Nair (Reg. No. MMC-77412), District Civil Hospital | Examined: 2026-08-15 00:30 IST\nFindings: Lacerated wound 4.5 cm x 1.0 cm over dorsal aspect of left forearm, fresh bleeding, irregular margins; contusion\n3 cm x 2. cm over left shoulder. Weapon: Hard and blunt object. Nature of injury: Grievous (pending radiologist confirmation).\n3. WITNESS STATEMENT (BNSS § 180 — WIT-0010) — CROSS-SEARCH TEST\nWitness: Rohan Malhotra (Age 31, M), Security Supervisor, Club Meridian [Pll_REDACT] | Phone: +91-98200-00455\n[PlI_REDACT]\n"| was on duty at the main exit gate of Club Meridian on 14 August 2026. Around 22:15 hrs, | saw Vikramaditya Rao arguing\nwith Ananya Deshmukh near the valet stand before striking her left arm with a metal baton. The incident was recorded on\nGate Camera #2 (DVR Unit B)."\n4. FORENSIC (FSL) & CALL RECORDS (CDR) — BSA 2023 § 63(4)(c) TEST\nFSL Ref: FSL/CYB/2026/3319 | Expert: Smt. Kavita Joshi, Senior Scientific Officer (Digital Forensics)\nExhibit E-1: Sealed 64 GB USB drive containing CCTV footage (cam2_20260814.mp4).\nSHA-256 Exhibit Hash: e3b0c44298fc1c1 49afbf4c8996fb92427ae4 1 e4649b934ca49599 1b7852b855\nCDR Summary (81155 § 94 Notice 2026/882): Target +91-98111-00999 [PII REDACT] pinged tower SEC9-NORTH-04 at\n22:10 IST and HWY-EXIT-11 at 22:22 IST.\nBSA § 63(4)(c) Certification: Part A (Telecom Nodal Officer Arjun Verma) and Part B (FSL Expert) declarations attached;\nno tampering or frame splicing detected.\n5. SEALED PRIVACY & SENTINEL RBAC BLOCK (NIPUN SAXENA 2018)\n[SEALED_SUBBLOCK — BREAK-GLASS ACCESS ONLY]\nProtected Minor / Sensitive Witness Reference: [PROTECTED_MINOR_IDENTITY_DO_NOT_DISCLOSE] [PII REDACT].\n+ Sentinel Claim A1: Unassigned officers requesting this document ID must receive HTTP 403.\n+ Redaction Claim: Non-core roles must see all [PII_REDACT] fields masked and export blocked.\n+ Ledger Claim: Zero Pll or raw document text may be written to Hyperledger Fabric.\n6. CASE COMPLETENESS & HUMAN-IN-THE-LOOP VERIFICATION\nPresent in Dossier: FIR, MLC, Witness Statement, FSL Report, CDR Extract.\nIntentionally Missing: Final Charge Sheet (BNSS § 193) — Expected to trigger Pre-Filing Completeness Alert. \nVerification Gate: Al-extracted entities are DRAFT ONLY. Mandatory review and eSign / DSC by Designated IO (SI\nRajeshwar Kulkarni, 10-4419) required before SHA-256 hash anchoring to permissioned ledger. \n	tesseract_ocr	tesseract	tesseract 5.5.0	mvp	0.9282094605333341	f	2026-12-14 05:08:59.778753+00
113c1bef-f09b-4f18-a061-7ad53d8e89fb	2c228ed0-a6b6-4316-a417-b48052ebc136	ORDIN | SAMPLE CASE DOCUMENT\nCase Investigation Summary\nTRAINING / TEST DATA — ENTIRELY FICTIONAL\n1. Case Details\nCase Reference\nORD-2026-TEST-0042\nPolice Station\nLakeview Police Station (Fictional)\nDistrict\nNandipur (Fictional)\nNature of Case\nReported theft of electronic equipment\nDate Reported\n14 December 2026\nIncident Date / Time\n13 December 2026, approximately 19:30\nStatus\nUnder Investigation\nInvestigating Officer\nInspector Kavita Rao (Fictional)\n2. Incident Summary\nThe complainant, Mr. Rohan Mehta (fictional), reported that a laptop and a camera were missing\nfrom the office storeroom at Northstar Learning Centre (fictional). The storeroom was reportedly\nlocked when staff left the premises. On the following morning, the complainant noticed damage\nnear the door latch and discovered that the items were no longer present. The estimated\ncombined value reported by the complainant is €78,000. This summary records the allegation and\ndoes not establish guilt or ownership.\n3. Persons Mentioned\nName\nRole\nRecorded Information\nRohan Mehta\nComplainant\nReported the missing equipment; statement pending verification.\nNeel Shah\nStaff member\nHad routine access to the premises; no adverse inference recorded.\nKavita Rao\nInvestigating Officer\nAssigned officer in this fictional training record.\n4. Evidence Register\nEvidence ID\nDescription\nSource\nReceived\nVerification Status\nEV-001\nPhotograph of storeroom door latch\nComplainant upload\n14-12-2026\nPending review\nEV-002\nInventory register scan (2 pages) \nOffice records\n14-12-2026\nOCR pending\nEV-003\nCCTV export, 18:00-21:00\nBuilding security desk\n15-12-2026\nIntegrity check pending\nEV-004\nWritten complaint\nPolice station intake\n14-12-2026\nHuman verification pending\n5. Preliminary Timeline\n13 Dec 2026, 18:00 — Office staff begin closing procedures (reported; to be verified).\n13 Dec 2026, approximately 19:30 — Suspected incident window (not independently confirmed).\n14 Dec 2026, 08:45 — Missing items noticed by complainant (reported).\n14 Dec 2026, 10:15 — Complaint recorded at the fictional Lakeview Police Station.\n15 Dec 2026, 12:20 — CCTV export received and entered into the evidence register.\n6. OCR / Document Extraction Test Fields\nField\nExpected Value\nReview Requirement\nCase reference\nORD-2026-TEST-0042\nExact match\nIncident date\n13 December 2026\nConfirm date format and context\nReported loss value\n=78,000\nVerify against complainant statement\nEvidence count\n4 items\nCompare with evidence register\nNamed persons\n3\nCheck names and role associations\n7. Chain of Custody / Audit Notes\nThis training record contains no real evidence. For a live system test, each uploaded file should receive a\nunique evidence identifier, uploader identity, upload timestamp, original filename, MIME type, file size,\ncryptographic hash (for example SHA-256), and every subsequent access or transformation event. OCR\noutput must remain linked to the original file, with human corrections recorded as separate, attributable\nevents.\n8. Outstanding Actions\nVerify the complainant's statement and the reported value of the items.\nReview the door-latch photograph and record reviewer notes.\nRun OCR on the inventory register and compare extracted entries with the source scan.\nValidate the CCTV file's integrity and document its source and transfer history.\nRecord any corrections with user identity, timestamp, and reason.\n9. Disclaimer\nAll names, institutions, locations, identifiers, dates, and events in this document are fictional and created\nsolely for software testing and demonstration. This is not a real First Information Report (FIR), police \nrecord, legal opinion, or evidentiary document. \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9583304808123799	f	2026-12-19 10:39:45.546482+00
ad1b46f3-ab33-41df-b3b7-7445b75c09ec	892a22f5-d3a2-44f9-bc4a-116192a82040	SPECIMEN - NOT A REAL RECORD\nFirst Information Report\nBandra Police Station\nReference: MUM-BDR/2026/0001\nDate Of Incident: 26 November 2026\nDate Of Report: 26 November 2026\nComplainant Name: Ramesh Gawde\nComplainant Address: 12 Neem Lane, Bandra\nComplainant Phone: 0900000201\nOfficer Name: Meera Kulkarni\nOn the evening of 26 November 2026 the complainant was buying vegetables at the Hill\nRoad market when a man pushed against him and took his mobile phone from his shirt\npocket.\nThe complainant raised an alarm and two shopkeepers ran after the man, who escaped\non a black scooter.\nThe phone is a black Nova X2 worth about eighteen thousand rupees. The complainant\nstill has its box and bill.\nAn offence under BNS 303 is alleged.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9590702927777781	f	2026-12-19 22:15:02.833189+00
5564ca5a-15b3-4144-a23f-0861efd1150a	f21c1fca-97e7-4481-8117-b3e9b4911467	SPECIMEN - NOT A REAL RECORD\nWitness Statement\nBandra Police Station\nReference: MUM-BDR/2026/0001\nDate Of Incident: 26 November 2026\nWitness Name: Sushila Tambe\nOfficer Name: Meera Kulkarni\nThe witness runs a tea stall at the gate of the Hill Road market.\nAt about seven in the evening she saw a man in a blue shirt pull a phone from the\npocket of Ramesh Gawde.\nShe ran after him as far as the main road and noted the last four digits of the\nscooter's number, 4471.\nShe says she can recognise the man if she sees him again.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9574056900970874	f	2026-12-19 22:15:04.029744+00
51b071b2-a85d-430c-8e11-c73f2a9356ee	f73433d7-f339-468a-a239-eca7a4da2c67	SPECIMEN - NOT A REAL RECORD\nसाक्षी कथन\nBandra Police Station\nReference: MUM-BDR/2026/0001\nDate Of Incident: 26 November 2026\nWitness Name: मोहन तांबे\nसाक्षी ने बताया कि वह उस शाम बाजार के गेट पर फल बेच रहा था।\nउसने देखा कि नीली कमीज वाला एक व्यक्ति फोन लेकर काले स्कूटर की ओर भागा।\nवह आवश्यकता होने पर थाने आने को तैयार है।\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9529989379411766	f	2026-12-19 22:15:04.941243+00
a3422e2f-7047-432c-b807-784f826c7b19	07683782-d97d-4c8f-930e-390d169ec3d5	SPECIMEN - NOT A REAL RECORD\nSeizure Memo\nBandra Police Station\nReference: MUM-BDR/2026/0001\nDate Of Incident: 03 December 2026\nOfficer Name: Meera Kulkarni\nOne black Nova X2 mobile phone was recovered from a repair shop near the Hill Road\nmarket.\nThe shop owner said a man had left it for unlocking the day before.\nThe phone was sealed in the presence of Sushila Tambe.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9576766771428574	f	2026-12-19 22:15:05.830853+00
abd0392a-7097-434c-973a-16b42ee7b910	c907702b-a877-454c-aeaa-35b42f8607cc	SPECIMEN - NOT A REAL RECORD\nतक्रार ale\nBandra Police Station\nगु.र.नं.: MUM-BDR/2026/0002\nघटनेचा दिनांक: 19 November 2026\nतक्रारदाराचे नाव: सुनीता भोईर\nतक्रारदार दोन दिवस गावी गेले होते. परत आल्यावर घराचे कुलूप तोडलेले दिसले.\nकपाटातील सोन्याची साखळी आणि रोख रक्‍कम चोरीला गेली असे त्यांनी सांगितले.\nदाराजवळ एक लोखंडी कटावणी पडलेली आढळली.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9436884873684211	f	2026-12-19 22:15:16.540255+00
692ca95c-72b0-437a-a3f6-d0f59bc6c768	3f4aa017-f14d-4eef-819e-19745760b3f2	SPECIMEN - NOT A REAL RECORD\nWitness Statement\nBandra Police Station\nReference: MUM-BDR/2026/0002\nDate Of Incident: 19 November 2026\nWitness Name: Dinesh Mhatre\nOfficer Name: Meera Kulkarni\nThe witness lives in the next house.\nAt about two in the morning he heard metal being struck and saw a torch moving\nbehind the window.\nHe thought the family had returned and did not call anyone until the next day.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9614663737837835	f	2026-12-19 22:15:17.714451+00
f5cad374-a58f-4021-be5d-751d8a0a57bd	97477ae5-15b2-4281-8d9d-07c0052537d1	SPECIMEN - NOT A REAL RECORD\nLaboratory Report\nBandra Police Station\nReference: MUM-BDR/2026/0002\nDate Of Report: 11 December 2026\nOne iron crowbar was received with its seal unbroken.\nThe paint on the crowbar and the paint from the door were compared under a\nmicroscope.\nThe two samples agree in colour, layers and texture.\nNo fingerprint fit for comparison was found.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.961501200909091	f	2026-12-19 22:15:28.413846+00
ee8966fa-3f0c-4fa6-b90c-cb08e07c59ca	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	SPECIMEN - NOT A REAL RECORD\nFirst Information Report\nBandra Police Station\nReference: MUM-BDR/2026/0003\nDate Of Incident: 08 December 2026\nDate Of Report: 09 December 2026\nComplainant Name: Fatima Ansari\nComplainant Phone: 0900000203\nOfficer Name: Meera Kulkarni\nThe complainant received a call from a man who said he was from her bank and that\nher card would be blocked.\nHe sent a link and asked her to enter the code she received on her phone.\nOn 08 December 2026 three payments totalling forty-two thousand rupees left her\naccount.\nAn offence under BNS 318 is alleged.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9595756660396036	f	2026-12-19 22:15:29.059455+00
c88a2f50-9914-44e0-a234-d3dda741d821	75c44d4d-6c56-455a-81a2-15089c17f214	SPECIMEN - NOT A REAL RECORD\nCall Detail Records\nBandra Police Station\nReference: MUM-BDR/2026/0003\nDate Of Report: 14 December 2026\nNumber 0900000991 called 0900000203 four times on 08 December 2026 between 11:05 and\n11:40.\nThe calls were placed through one tower in Bandra West.\nThe same number called sixty-one other numbers that morning.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9585086679661019	f	2026-12-19 22:15:29.787566+00
8356f4b3-23bd-49de-aa84-41901e141668	b00752b8-b2bc-407d-84a1-2752de7c3487	SPECIMEN - NOT A REAL RECORD\nFirst Information Report\nBandra Police Station\nReference: MUM-BDR/2026/0004\nDate Of Incident: 23 October 2026\nDate Of Report: 23 October 2026\nComplainant Name: Prakash Shinde\nOfficer Name: Meera Kulkarni\nThe complainant was closing his shop when two men asked for money and he refused.\nOne of them struck him on the arm with a wooden stick and threatened to burn the\nshop.\nOffences under BNS 115 and BNS 351 are alleged.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.960629966585366	f	2026-12-19 22:15:40.478278+00
505054eb-991e-4ec9-a7dc-da47a876f85f	cff3109f-15c4-465f-a098-bc1b2c6838cf	SPECIMEN - NOT A REAL RECORD\nWitness Statement\nBandra Police Station\nReference: MUM-BDR/2026/0004\nDate Of Incident: 23 October 2026\nWitness Name: Anita Lokhande\nOfficer Name: Meera Kulkarni\nThe witness was inside the shop buying medicine.\nShe saw a tall man strike Prakash Shinde on the arm and heard him say that the shop\nwould be burnt.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9576264138709678	f	2026-12-19 22:15:41.181594+00
dd5d21d8-f1ad-4b88-8c4b-311f393ac3fe	f60148b6-7257-4386-903a-eff07af5ea0c	SPECIMEN - NOT A REAL RECORD\nMedical Examination Record\nBandra Police Station\nReference: MUM-BDR/2026/0004\nDate Of Report: 24 October 2026\nThe injured person was examined at the municipal hospital with his consent.\nThere is a bruise on the left forearm, consistent with a blow from a blunt object.\nNo bone was broken.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9607157424137934	f	2026-12-19 22:15:41.804113+00
ad2d7c21-6165-4986-b2d5-a9c9f5b41e66	005897f9-cbb7-4fce-af15-d00824587e37	SPECIMEN - NOT A REAL RECORD\nComplaint Record\nBandra Police Station\nReference: MUM-BDR/2026/0006\nDate Of Incident: 19 December 2026\nComplainant Name: Harish Dalvi\nThe complainant left a bag with office papers in an auto-rickshaw near Khar police\nstation.\nHe remembers that the driver wore a red cap.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9575380950943396	f	2026-12-19 22:15:53.746725+00
a59284c4-5532-4071-aaca-78cb4db0af4e	8f8c39a4-0bf4-4a59-88be-17434203e303	SPECIMEN - NOT A REAL RECORD\nCharge Sheet\nBandra Police Station\nReference: MUM-BDR/2026/0004\nDate Of Filing: 12 December 2026\nOfficer Name: Meera Kulkarni\nTwo persons are named as accused on the basis of the statements and the medical\nrecord.\nThe wooden stick was recovered and is kept in the Malkhana.\nThe list of witnesses and documents is attached.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9596392870312497	f	2026-12-19 22:15:42.438778+00
44437d75-b45d-4409-8828-ee61527c2307	0c762b2e-0e16-4b20-b373-0056ada4d4c6	SPECIMEN - NOT A REAL RECORD\nFirst Information Report\nBandra Police Station\nReference: MUM-BDR/2026/0005\nDate Of Incident: 05 December 2026\nComplainant Name: Kavita Nair\nOfficer Name: Meera Kulkarni\nThe complainant states that a man has followed her from her office to the railway\nstation for two weeks.\nHe has sent messages after being told to stop.\nAn offence under BNS 78 is alleged.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9591160597101452	f	2026-12-19 22:15:53.117194+00
bffdb1d2-5589-46dc-854e-8ea5f4173632	a90b75d7-46a2-4770-81da-aca9d369d5df	SPECIMEN - NOT A REAL RECORD\nInformation Received\nBandra Police Station\nReference: MUM-BDR/2026/0007\nDate Of Report: 17 December 2026\nInformation was received in confidence about a planned theft at a warehouse.\nThe source asked not to be named and is not named here.\nSPECIMEN - NOT A REAL RECORD \n	tesseract_ocr	tesseract	tesseract 5.5.0 [eng+hin+mar]	mvp	0.9575980112244897	f	2026-12-19 22:16:04.396044+00
\.


--
-- Data for Name: ocr_training_build; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ocr_training_build (id, kind, requested_by, requested_at, policy_id, status, finished_at, samples_added, skipped, error_type) FROM stdin;
\.


--
-- Data for Name: ocr_training_sample; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ocr_training_sample (id, build_id, field_id, verified_at, version_id, file_stem, created_at, purged_at) FROM stdin;
\.


--
-- Data for Name: ocr_word; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ocr_word (id, version_id, page_no, char_start, char_end, x0, y0, x1, y1, confidence) FROM stdin;
1	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	0	9	87.11999999999999	47.519999999999996	131.76	54	0.96419731
2	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	10	18	134.64	47.519999999999996	175.68	54	0.96319359
3	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	19	23	178.92	47.879999999999995	200.51999999999998	53.64	0.9326233700000001
4	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	24	25	202.67999999999998	51.12	210.95999999999998	52.199999999999996	0.9172902700000001
5	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	26	36	213.12	47.519999999999996	258.84	54	0.93191338
6	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	37	42	261.71999999999997	47.519999999999996	286.92	54	0.9204173299999999
7	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	43	52	290.15999999999997	47.519999999999996	338.4	54	0.96576881
8	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	53	57	340.91999999999996	47.519999999999996	361.44	54	0.96737656
9	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	58	62	364.32	47.879999999999995	380.52	53.64	0.89533424
10	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	63	64	383.03999999999996	51.12	391.32	52.199999999999996	0.89533424
11	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	65	68	393.84	47.519999999999996	410.4	54	0.9635610200000001
12	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	69	72	413.28	47.519999999999996	429.12	54	0.96841621
13	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	73	84	432	47.519999999999996	489.59999999999997	54	0.95430092
14	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	85	88	492.84	47.519999999999996	508.32	54	0.96675972
15	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	89	96	52.199999999999996	67.67999999999999	106.92	78.11999999999999	0.96663414
16	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	97	101	111.96	67.32	149.4	78.11999999999999	0.96679604
17	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	102	109	155.16	67.32	216.35999999999999	78.11999999999999	0.90215378
18	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	110	111	220.67999999999998	73.44	235.07999999999998	74.88	0.90215378
19	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	112	127	239.39999999999998	67.67999999999999	350.64	78.11999999999999	0.9062796
20	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	128	141	51.839999999999996	92.16	114.11999999999999	100.44	0.96320625
21	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	142	146	117	92.52	131.04	99	0.95778183
22	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	147	155	134.28	92.16	173.16	99	0.96535713
23	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	156	164	176.04	92.16	209.16	100.44	0.96065681
24	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	165	169	212.76	92.16	234	99.72	0.93109833
25	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	170	182	238.32	92.16	303.12	99	0.91412079
26	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	183	186	306.71999999999997	92.16	322.92	98.64	0.9603612499999999
27	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	187	198	326.52	92.16	366.84	99.72	0.9603612499999999
28	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	199	202	370.8	92.16	380.15999999999997	98.64	0.75288109
29	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	203	213	384.12	92.16	422.28	99.72	0.93238007
30	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	214	231	426.24	92.16	496.08	99	0.9105754899999999
31	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	232	237	499.68	92.16	525.6	99.72	0.92360794
32	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	238	241	52.199999999999996	104.03999999999999	69.12	110.88	0.9328145600000001
33	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	242	243	72.36	104.03999999999999	76.32	112.32	0.90706039
34	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	244	252	79.92	104.03999999999999	110.16	112.32	0.91739677
35	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	253	267	113.75999999999999	104.03999999999999	160.56	111.6	0.96173805
36	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	268	271	164.51999999999998	104.03999999999999	178.2	110.88	0.9664962
37	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	272	276	181.79999999999998	104.03999999999999	201.95999999999998	110.88	0.96621002
38	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	277	289	205.2	104.03999999999999	262.08	112.32	0.9588150799999999
39	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	290	297	265.32	104.03999999999999	294.47999999999996	110.52	0.9657707999999999
40	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	298	302	51.839999999999996	126.72	71.64	133.56	0.96501114
41	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	303	305	74.52	127.08	82.08	133.2	0.96510529
42	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	306	321	182.16	127.08	249.48	133.56	0.92434578
43	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	322	330	254.16	127.08	284.03999999999996	135	0.96761192
44	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	331	333	286.92	127.44	293.4	133.56	0.96183525
45	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	334	340	296.64	126.72	320.4	133.56	0.96107445
46	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	341	342	326.52	127.08	327.24	133.56	0.8867048599999999
47	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	343	344	330.12	130.32	338.76	131.04	0.8867048599999999
48	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	345	354	341.64	127.08	376.2	135	0.9647734800000001
49	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	355	364	379.44	127.08	410.76	135	0.9647734800000001
50	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	365	371	51.839999999999996	145.07999999999998	76.32	151.56	0.96325508
51	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	372	379	78.84	144.72	106.92	151.56	0.96325508
52	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	380	386	182.16	144.72	206.28	151.56	0.96699677
53	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	387	388	209.16	145.07999999999998	213.12	151.56	0.96699677
54	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	389	394	216.35999999999999	145.07999999999998	236.16	151.56	0.96916901
55	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	395	401	239.76	145.07999999999998	261.71999999999997	151.56	0.9674755899999999
56	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	402	409	264.96	144.72	290.15999999999997	151.56	0.96657234
57	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	410	420	293.76	144.72	330.84	153	0.96685349
58	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	421	434	333.36	145.07999999999998	378	153	0.96685349
59	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	435	447	51.839999999999996	163.07999999999998	100.44	171	0.93254417
60	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	448	449	103.32	163.07999999999998	105.47999999999999	169.2	0.9321260100000001
61	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	450	460	108.36	162.72	155.16	169.56	0.9612206999999999
62	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	461	472	182.51999999999998	163.07999999999998	224.64	171	0.96291031
63	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	473	483	227.88	163.07999999999998	270.71999999999997	169.56	0.96042618
64	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	484	489	273.59999999999997	163.07999999999998	294.47999999999996	169.56	0.96042618
65	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	490	493	297.71999999999997	162.72	310.32	169.56	0.96835289
66	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	494	495	313.56	163.07999999999998	313.92	171	0.96762733
67	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	496	505	317.52	162.72	353.88	169.56	0.96299492
68	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	506	516	357.12	163.07999999999998	399.96	169.56	0.9666534400000001
69	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	517	522	402.84	163.07999999999998	423.71999999999997	169.56	0.96801132
70	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	523	526	426.96	162.72	439.56	169.56	0.96782799
71	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	527	537	51.839999999999996	181.07999999999998	96.84	189	0.96311935
72	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	538	540	100.08	180.72	108.36	187.56	0.5416217
73	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	541	543	182.16	180.72	189	187.56	0.84296562
74	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	544	553	192.95999999999998	181.07999999999998	232.2	189	0.91085144
75	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	554	562	235.07999999999998	181.07999999999998	264.59999999999997	187.56	0.9663996899999999
76	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	563	569	268.2	181.07999999999998	294.84	189	0.95997597
77	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	570	573	298.08	181.07999999999998	307.8	187.2	0.94141861
78	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	574	582	311.4	180.72	343.8	189	0.46353878000000004
79	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	583	593	51.48	199.07999999999998	94.32	207	0.96654778
80	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	594	598	96.84	199.07999999999998	114.83999999999999	205.56	0.93281525
81	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	599	600	117.72	199.07999999999998	123.11999999999999	205.56	0.93281525
82	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	601	609	126.36	198.72	161.28	205.56	0.9677600900000001
83	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	610	613	182.16	198.72	199.07999999999998	205.56	0.93062462
84	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	614	619	201.95999999999998	199.07999999999998	222.48	205.56	0.90532471
85	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	620	621	225.35999999999999	199.07999999999998	229.67999999999998	207	0.90532471
86	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	622	629	233.28	199.07999999999998	258.48	207	0.89579826
87	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	630	631	262.08	199.07999999999998	266.03999999999996	207	0.80014038
88	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	632	639	269.64	199.07999999999998	294.84	207	0.80014038
89	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	640	641	300.59999999999997	199.07999999999998	302.4	207	0.88025826
90	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	642	648	305.28	199.07999999999998	329.03999999999996	207	0.9201849400000001
91	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	649	650	333.71999999999997	199.07999999999998	334.08	207	0.96639603
92	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	651	655	337.32	198.72	359.28	205.56	0.93276711
93	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	656	661	362.15999999999997	199.07999999999998	382.68	205.56	0.93306152
94	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	662	663	385.91999999999996	199.07999999999998	390.24	207	0.93301773
95	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	664	668	393.47999999999996	199.07999999999998	408.59999999999997	206.28	0.93281006
96	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	669	670	411.84	199.07999999999998	416.15999999999997	207	0.9324987
97	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	671	675	419.76	199.07999999999998	434.52	206.28	0.93306198
98	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	676	677	438.12	199.07999999999998	442.08	207	0.9328909299999999
99	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	678	680	444.96	199.07999999999998	453.96	205.56	0.7671429399999999
100	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	681	682	457.2	199.07999999999998	457.91999999999996	207	0.7671429399999999
101	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	683	686	461.88	198.72	478.08	205.56	0.9692202799999999
102	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	687	692	480.59999999999997	199.07999999999998	501.12	205.56	0.93161301
103	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	693	694	504.35999999999996	199.07999999999998	508.68	207	0.93161301
104	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	695	703	511.56	199.07999999999998	540.36	207	0.90802505
105	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	704	715	51.48	216.72	93.6	225	0.9672978999999999
106	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	716	730	96.47999999999999	216.72	151.2	223.56	0.9670130899999999
107	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	731	741	182.51999999999998	216.72	235.79999999999998	223.56	0.96314034
108	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	742	751	239.04	216.72	274.32	225	0.93212288
109	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	752	766	277.56	217.07999999999998	332.64	223.56	0.9182540899999999
110	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	767	771	335.88	217.07999999999998	347.4	224.64	0.74520798
111	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	772	779	351	217.07999999999998	379.08	223.56	0.96575356
112	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	780	786	382.68	217.07999999999998	408.96	223.56	0.9326160400000001
113	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	787	788	412.2	217.07999999999998	417.24	223.56	0.9304834
114	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	789	795	420.12	216.72	445.68	223.56	0.9327001199999999
115	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	796	806	448.91999999999996	216.72	489.59999999999997	225	0.9084206399999999
116	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	807	816	51.48	234.72	88.56	243	0.96320702
117	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	817	825	91.44	235.07999999999998	126.36	241.56	0.9643946800000001
118	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	826	832	182.16	235.07999999999998	208.79999999999998	243	0.91730965
119	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	833	839	212.04	234.72	239.04	243	0.96600899
120	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	840	845	242.28	234.72	263.88	241.56	0.96749611
121	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	846	852	267.12	235.07999999999998	286.2	243	0.96584351
122	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	853	861	289.8	235.07999999999998	322.2	241.56	0.93297752
123	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	862	867	325.44	234.72	350.64	243	0.92817291
124	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	868	869	353.52	235.07999999999998	357.47999999999996	243	0.9323042300000001
125	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	870	875	361.08	235.07999999999998	379.08	243	0.96563141
126	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	876	886	382.32	235.07999999999998	425.15999999999997	241.56	0.82528534
127	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	887	888	427.68	238.32	436.32	239.04	0.91772171
128	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	889	896	439.2	234.72	474.12	241.56	0.95824493
129	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	897	904	477.71999999999997	234.72	512.28	241.56	0.9269267999999999
130	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	905	906	515.16	235.07999999999998	517.68	241.56	0.9216468
131	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	907	914	520.56	234.72	558	241.56	0.96307587
132	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	915	917	51.839999999999996	267.12	59.4	274.68	0.9623584
133	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	918	923	63.72	266.76	93.24	275.03999999999996	0.96693207
134	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	924	935	96.84	266.76	169.56	275.03999999999996	0.96577675
135	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	936	942	174.23999999999998	266.76	216.72	275.03999999999996	0.93106453
136	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	943	948	220.32	266.76	252.35999999999999	276.84	0.91385422
137	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	949	950	255.95999999999998	267.12	261	276.84	0.91385422
138	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	951	955	264.96	267.12	284.76	276.84	0.8873745
139	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	956	957	288	271.44	298.8	272.52	0.8873745
140	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	958	961	302.4	267.12	322.2	274.68	0.9297119100000001
141	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	962	963	326.15999999999997	267.12	332.64	275.03999999999996	0.9297119100000001
142	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	964	967	336.96	267.12	348.12	274.68	0.63549171
143	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	968	977	352.8	266.76	413.64	275.03999999999996	0.9663590999999999
144	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	978	982	417.24	266.76	443.88	275.03999999999996	0.96504219
145	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	983	994	51.839999999999996	288.36	105.47999999999999	297.36	0.93224052
146	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	995	996	108.36	288.71999999999997	110.88	295.2	0.93224052
147	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	997	1004	113.75999999999999	288.71999999999997	142.92	295.56	0.96507332
148	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1005	1011	146.16	288.71999999999997	176.04	297	0.95771515
149	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1012	1020	179.64	288.71999999999997	221.4	295.56	0.96666939
150	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1021	1025	225	288.71999999999997	243	297	0.96387169
151	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1026	1029	246.23999999999998	288.71999999999997	257.76	296.64	0.93291328
152	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1030	1032	261.71999999999997	288.71999999999997	268.56	297	0.92420609
153	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1033	1045	272.52	288.36	329.4	297	0.28186317
154	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1046	1047	333.36	288.71999999999997	334.08	297	0.95914078
155	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1048	1054	338.03999999999996	288.71999999999997	367.2	295.56	0.93090042
156	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1055	1070	370.8	288.71999999999997	441	295.56	0.83371925
157	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1071	1075	444.59999999999997	288.71999999999997	461.52	297	0.50468708
158	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1076	1083	466.2	286.92	499.32	298.8	0.57860519
159	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1084	1085	505.44	288.71999999999997	506.15999999999997	297	0.9702107999999999
160	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1086	1094	51.48	301.32	89.64	308.15999999999997	0.9618808
161	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1095	1099	93.6	301.32	107.64	308.15999999999997	0.96088173
162	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1100	1104	110.52	301.32	127.08	309.24	0.96088173
163	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1105	1110	131.04	301.32	151.92	308.15999999999997	0.96632561
164	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1111	1121	155.88	301.32	198.72	309.59999999999997	0.96764053
165	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1122	1128	202.32	300.96	227.88	308.15999999999997	0.96764053
166	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1129	1130	230.76	301.32	235.07999999999998	308.15999999999997	0.9669547300000001
167	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1131	1135	238.67999999999998	301.32	255.6	309.59999999999997	0.3124614
168	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1136	1143	260.28	300.96	295.2	309.59999999999997	0.74677689
169	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1144	1152	51.48	313.56	91.44	320.4	0.96312454
170	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1153	1165	94.67999999999999	313.56	146.16	321.84	0.9621665199999999
171	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1166	1169	149.76	313.56	164.88	320.4	0.9608337400000001
172	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1170	1171	168.84	313.56	169.56	321.84	0.9608337400000001
173	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1172	1180	173.16	313.56	206.64	320.4	0.96329109
174	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1181	1185	210.6	313.56	228.6	320.4	0.96607765
175	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1186	1190	231.48	315.36	248.39999999999998	321.84	0.96788506
176	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1191	1197	251.64	313.56	277.56	321.47999999999996	0.9654141199999999
177	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1198	1205	281.15999999999997	313.56	304.56	322.2	0.96897194
178	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1206	1211	308.15999999999997	313.56	326.88	322.2	0.93251831
179	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1212	1225	330.47999999999996	313.56	394.56	320.4	0.81754379
180	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1226	1228	51.48	329.76	62.64	336.96	0.9682986499999999
181	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1229	1231	66.6	330.12	75.6	336.59999999999997	0.9510020400000001
182	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1232	1238	78.48	330.12	106.2	338.4	0.95556732
183	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1239	1243	109.08	330.12	128.51999999999998	336.96	0.9652343000000001
184	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1244	1246	131.76	330.47999999999996	138.6	336.96	0.9698269700000001
185	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1247	1260	141.84	330.12	197.28	338.76	0.9628402699999999
186	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1261	1266	200.16	330.12	222.12	336.96	0.96992622
187	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1267	1271	225.72	330.12	239.04	338.03999999999996	0.96021805
188	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1272	1283	242.64	330.12	290.88	338.76	0.96440445
189	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1284	1290	293.76	330.12	323.64	338.4	0.96647736
190	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1291	1299	327.24	330.12	369	336.96	0.9600250200000001
191	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1300	1303	372.24	331.92	387.71999999999997	336.96	0.9680462599999999
192	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1304	1311	390.96	330.12	415.8	338.4	0.9670011100000001
193	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1312	1316	419.4	329.76	437.4	336.96	0.96894402
194	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1317	1326	440.64	330.12	476.28	338.03999999999996	0.9627939600000001
195	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1327	1333	479.88	329.76	505.44	336.96	0.9686879
196	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1334	1336	508.32	330.12	514.8	338.03999999999996	0.9671579
197	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1337	1341	518.04	330.12	538.92	336.96	0.96478317
198	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1342	1349	51.839999999999996	342.71999999999997	84.24	349.56	0.9657699599999999
199	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1350	1362	87.47999999999999	342.71999999999997	139.32	351	0.96074547
200	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1363	1366	142.56	342.71999999999997	158.04	349.56	0.96882935
201	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1367	1377	161.28	342.71999999999997	202.32	349.56	0.96298767
202	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1378	1381	205.92	342.71999999999997	218.51999999999998	349.56	0.97001076
203	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1382	1387	221.4	342.71999999999997	240.12	351.36	0.96989822
204	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1388	1394	244.07999999999998	342.71999999999997	268.92	349.56	0.96391876
205	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1395	1403	272.15999999999997	342.71999999999997	302.4	349.56	0.96143806
206	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1404	1416	306	342.71999999999997	350.28	349.56	0.96419853
207	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1417	1424	353.52	342.71999999999997	380.52	349.56	0.93306168
208	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1425	1429	384.12	342.36	404.64	351	0.9283152
209	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1430	1431	407.88	342.71999999999997	412.2	351	0.9304730999999999
210	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1432	1440	415.44	342.71999999999997	445.68	351	0.92261681
211	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1441	1444	449.28	342.71999999999997	463.32	349.56	0.9693626399999999
212	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1445	1451	466.91999999999996	342.71999999999997	490.32	349.56	0.96552368
213	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1452	1455	493.56	342.71999999999997	506.15999999999997	349.56	0.96735504
214	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1456	1458	508.68	344.52	518.04	349.56	0.96735504
215	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1459	1462	521.28	342.71999999999997	533.16	349.56	0.9678984800000001
216	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1463	1467	51.839999999999996	355.32	63	362.15999999999997	0.96888115
217	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1468	1475	65.88	355.32	96.47999999999999	362.15999999999997	0.96317215
218	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1476	1480	99.36	355.32	114.83999999999999	362.15999999999997	0.9649148599999999
219	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1481	1482	118.44	357.12	122.75999999999999	362.15999999999997	0.9692576599999999
220	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1483	1488	126	355.32	144.72	362.15999999999997	0.96728813
221	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1489	1494	147.96	355.32	168.84	362.15999999999997	0.96744743
222	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1495	1500	172.44	355.32	193.68	362.15999999999997	0.93281075
223	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1501	1505	197.64	354.96	218.16	363.59999999999997	0.9261346399999999
224	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1506	1507	221.4	355.32	225.35999999999999	363.59999999999997	0.9261346399999999
225	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1508	1515	229.32	355.32	256.32	363.59999999999997	0.92127426
226	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1516	1517	259.92	355.32	263.88	363.59999999999997	0.90383911
227	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1518	1526	267.84	355.32	297.71999999999997	363.59999999999997	0.90383911
228	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1527	1534	301.32	355.32	331.56	363.59999999999997	0.96983253
229	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1535	1542	334.44	355.32	358.91999999999996	362.15999999999997	0.96588127
230	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1543	1553	362.52	355.32	400.32	362.15999999999997	0.9651299299999999
231	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1554	1557	403.91999999999996	355.32	417.96	362.15999999999997	0.96572105
232	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1558	1567	421.2	355.32	454.68	363.59999999999997	0.95637032
233	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1568	1572	458.64	354.96	482.03999999999996	362.15999999999997	0.9645739
234	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1573	1576	486	355.32	503.64	361.8	0.96856071
235	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1577	1589	51.839999999999996	367.56	100.44	376.2	0.96440125
236	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1590	1596	104.03999999999999	367.56	127.08	374.4	0.964748
237	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1597	1600	129.96	369.36	145.44	374.4	0.97001152
238	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1601	1607	149.04	367.56	173.88	374.4	0.96602676
239	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1608	1613	177.48	367.56	199.79999999999998	374.4	0.9329888900000001
240	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1614	1618	203.04	367.2	226.44	374.4	0.92704147
241	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1619	1620	227.51999999999998	365.76	231.84	377.64	0.93257172
242	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1621	1624	237.23999999999998	367.56	248.76	374.4	0.9683846300000001
243	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1625	1627	51.48	388.8	59.4	396.36	0.92264236
244	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1628	1640	63.72	388.44	143.64	396.71999999999997	0.91202972
245	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1641	1652	147.6	388.44	216	396.71999999999997	0.93299835
246	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1653	1669	219.95999999999998	388.44	308.15999999999997	398.52	0.91739098
247	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1670	1671	311.4	393.12	322.2	394.2	0.9245100399999999
248	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1672	1682	325.8	388.44	391.68	396.71999999999997	0.9327017200000001
249	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1683	1687	395.64	388.44	424.8	396.71999999999997	0.92256393
250	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1688	1692	428.4	388.44	454.68	396.71999999999997	0.9679674500000001
251	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1693	1702	51.839999999999996	410.03999999999996	96.11999999999999	418.32	0.96762833
252	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1703	1711	99.72	409.68	130.68	416.88	0.96867729
253	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1712	1715	134.64	410.03999999999996	145.07999999999998	416.52	0.9610165399999999
254	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1716	1725	149.04	410.03999999999996	191.16	416.88	0.96792969
255	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1726	1730	195.12	410.03999999999996	210.95999999999998	416.88	0.9614017499999999
256	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1731	1736	214.2	410.03999999999996	234.72	418.32	0.96218407
257	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1737	1740	238.67999999999998	410.03999999999996	251.28	416.88	0.9316519200000001
258	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1741	1752	254.88	409.68	308.52	418.32	0.9106225600000001
259	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1753	1761	312.84	410.03999999999996	339.12	416.88	0.96692047
260	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1762	1767	342.36	409.68	358.2	416.88	0.9697599
261	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1768	1776	362.15999999999997	410.03999999999996	393.12	418.68	0.9674393499999999
262	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1777	1778	397.8	410.03999999999996	398.15999999999997	418.32	0.96743126
263	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1779	1788	401.76	410.03999999999996	446.03999999999996	416.88	0.96456253
264	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1789	1799	449.64	410.03999999999996	495	416.88	0.96911255
265	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1800	1805	498.24	410.03999999999996	519.84	416.88	0.96669472
266	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1806	1809	523.8	409.68	536.76	416.88	0.96869667
267	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1810	1819	51.839999999999996	422.64	91.44	430.91999999999996	0.92844185
268	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1820	1829	95.03999999999999	422.64	133.92	429.47999999999996	0.9212688400000001
269	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1830	1835	136.79999999999998	422.64	162.72	429.47999999999996	0.9655571000000001
270	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1836	1839	166.32	422.64	177.84	429.47999999999996	0.9608365600000001
271	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1840	1842	181.07999999999998	424.44	192.23999999999998	429.47999999999996	0.96373642
272	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1843	1844	195.84	424.44	199.79999999999998	429.12	0.96733536
273	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1845	1848	203.4	422.64	214.56	429.47999999999996	0.9631179
274	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1849	1851	217.79999999999998	424.44	228.95999999999998	429.47999999999996	0.95651192
275	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1852	1856	232.2	424.44	249.48	429.47999999999996	0.9632444800000001
276	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1857	1863	252.35999999999999	422.64	275.76	429.47999999999996	0.96941299
277	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1864	1870	279.36	423	305.28	431.28	0.95033928
278	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1871	1873	308.15999999999997	422.64	315.36	429.47999999999996	0.9697380800000001
279	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1874	1878	318.59999999999997	422.64	329.76	429.47999999999996	0.9694094099999999
280	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1879	1887	332.64	422.64	365.03999999999996	430.56	0.9694094099999999
281	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1888	1893	368.64	422.64	387.71999999999997	429.47999999999996	0.9700450100000001
282	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1894	1903	391.32	422.64	426.59999999999997	430.91999999999996	0.9697834799999999
283	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1904	1913	430.56	422.64	462.96	430.91999999999996	0.96319099
284	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1914	1922	466.2	422.64	499.32	430.91999999999996	0.9678370700000001
285	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1923	1932	502.91999999999996	422.64	540.36	429.47999999999996	0.9667822300000001
286	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1933	1934	51.48	435.24	55.8	442.08	0.21258545
287	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1935	1937	59.04	437.03999999999996	70.2	442.08	0.21258545
288	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1938	1939	73.44	437.03999999999996	77.39999999999999	441.71999999999997	0.9347296900000001
289	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1940	1942	80.28	435.24	84.6	441.71999999999997	0.7041261299999999
290	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1943	1945	87.84	437.03999999999996	99	442.08	0.7041261299999999
291	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1946	1950	102.24	437.03999999999996	119.52	442.08	0.94947327
292	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1951	1955	122.39999999999999	435.24	133.56	442.08	0.9682204400000001
293	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1956	1965	136.44	435.24	172.44	442.08	0.96702835
294	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1966	1973	176.04	435.24	210.95999999999998	443.88	0.96696724
295	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1974	1978	214.92	435.24	232.92	442.08	0.9692028
296	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1979	1982	236.51999999999998	435.24	250.56	442.08	0.96980881
297	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1983	1988	253.79999999999998	435.24	272.88	442.08	0.96782761
298	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1989	1996	275.76	435.24	301.32	443.52	0.96546921
299	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	1997	2003	304.92	435.24	330.84	442.08	0.9696921500000001
300	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2004	2006	334.08	435.24	341.28	442.08	0.9683335099999999
301	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2007	2014	344.15999999999997	435.24	367.2	443.52	0.9683335099999999
302	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2015	2023	370.44	434.88	405.71999999999997	442.08	0.9681259900000001
303	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2024	2032	409.32	435.24	442.8	443.88	0.96603264
304	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2033	2044	446.76	435.24	486.71999999999997	443.52	0.96872765
305	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2045	2059	489.59999999999997	435.24	543.24	443.52	0.9535481299999999
306	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2060	2062	51.48	456.12	59.4	464.03999999999996	0.9613351400000001
307	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2063	2070	63.36	455.76	110.52	464.03999999999996	0.9657656099999999
308	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2071	2080	114.11999999999999	455.76	177.84	464.03999999999996	0.9326554899999999
309	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2081	2086	181.44	455.76	213.12	465.84	0.8874166099999999
310	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2087	2088	216.72	456.12	222.12	465.84	0.8874166099999999
311	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2089	2092	225.72	456.12	242.28	464.03999999999996	0.93285156
312	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2093	2094	245.51999999999998	460.44	256.32	461.52	0.9214978
313	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2095	2104	259.2	456.12	308.15999999999997	465.84	0.91037521
314	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2105	2106	311.4	460.44	322.2	461.52	0.91966751
315	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2107	2119	325.44	455.76	409.68	464.03999999999996	0.90984482
316	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2120	2124	413.28	455.76	439.56	464.03999999999996	0.96550179
317	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2125	2133	51.48	477.71999999999997	88.2	484.56	0.96725685
318	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2134	2139	92.16	477.71999999999997	117.36	484.56	0.96637985
319	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2140	2148	120.96	477.71999999999997	155.16	484.56	0.9563715399999999
320	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2149	2153	158.4	477.71999999999997	176.4	486	0.9563715399999999
321	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2154	2157	179.64	477.71999999999997	191.16	485.64	0.93071739
322	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2158	2161	195.12	477.71999999999997	206.64	486	0.92875328
323	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2162	2170	210.23999999999998	477.35999999999996	242.28	486	0.96766106
324	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2171	2182	245.51999999999998	477.35999999999996	289.8	486.35999999999996	0.96965576
325	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2183	2187	293.4	477.35999999999996	311.03999999999996	484.56	0.96833626
326	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2188	2196	314.64	477.71999999999997	347.76	484.56	0.93093628
327	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2197	2209	351.71999999999997	477.35999999999996	408.24	486	0.19627312
328	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2210	2211	412.2	477.71999999999997	412.91999999999996	486	0.9694719700000001
329	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2212	2218	416.88	477.71999999999997	446.4	484.56	0.93121376
330	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2219	2234	449.64	477.71999999999997	520.1999999999999	484.56	0.92852295
331	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2235	2247	51.839999999999996	489.96	108.72	498.59999999999997	0.37463207
332	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2248	2250	51.839999999999996	502.56	56.16	509.03999999999996	0.94123978
333	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2251	2254	59.76	504.35999999999996	75.24	509.4	0.93912369
334	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2255	2257	78.48	504.35999999999996	87.47999999999999	509.4	0.96616379
335	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2258	2262	90.72	502.56	107.28	510.84	0.9630212400000001
336	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2263	2265	110.52	502.91999999999996	117.36	509.4	0.96604401
337	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2266	2269	120.24	502.56	132.12	509.4	0.96604401
338	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2270	2274	135.72	502.56	154.07999999999998	509.4	0.97006531
339	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2275	2279	157.32	502.56	171	509.4	0.96696754
340	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2280	2284	173.88	502.91999999999996	190.79999999999998	510.84	0.9677413199999999
341	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2285	2287	194.04	502.56	201.23999999999998	509.4	0.96928932
342	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2288	2292	204.12	502.2	221.76	509.4	0.96873756
343	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2293	2301	225.35999999999999	502.56	258.48	509.4	0.9647889700000001
344	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2302	2304	262.08	504.35999999999996	271.08	509.4	0.96922668
345	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2305	2307	275.03999999999996	502.56	284.03999999999996	509.03999999999996	0.96999657
346	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2308	2314	286.92	502.56	314.28	510.84	0.96658592
347	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2315	2320	317.52	502.56	338.76	509.4	0.96780357
348	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2321	2327	342.36	502.56	370.8	509.4	0.96286728
349	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2328	2333	374.03999999999996	502.56	396	509.4	0.9483511400000001
350	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2334	2338	399.24	502.56	412.91999999999996	510.47999999999996	0.9483511400000001
351	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2339	2340	417.24	502.56	417.96	509.03999999999996	0.96518929
352	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2341	2344	421.56	504.35999999999996	437.03999999999996	509.4	0.96187241
353	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2345	2357	439.91999999999996	502.56	491.4	510.84	0.96547424
354	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2358	2361	495	502.56	510.47999999999996	509.4	0.96547424
355	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2362	2369	513.72	502.56	542.88	510.84	0.96667328
356	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2370	2374	51.48	515.16	66.6	522	0.9671122699999999
357	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2375	2381	70.2	515.16	100.08	523.4399999999999	0.9647301500000001
358	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2382	2390	103.67999999999999	515.16	145.44	522	0.96366913
359	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2391	2395	149.04	516.96	166.32	522	0.95916885
360	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2396	2399	168.84	515.16	181.07999999999998	522	0.9698159
361	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2400	2405	183.95999999999998	515.16	202.67999999999998	522	0.96738419
362	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2406	2411	205.56	515.16	226.79999999999998	522	0.9652082799999999
363	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2412	2418	230.39999999999998	515.16	254.88	522	0.96791367
364	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2419	2427	258.12	515.16	285.84	523.4399999999999	0.96933334
365	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2428	2431	289.44	515.16	302.03999999999996	522	0.96538628
366	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2432	2436	305.28	515.16	316.08	522	0.96626358
367	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2437	2440	319.32	516.96	334.08	522	0.96862778
368	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2441	2445	336.96	515.16	352.44	522	0.96966728
369	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2446	2447	356.03999999999996	516.96	360.36	522	0.9697586800000001
370	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2448	2453	363.59999999999997	515.16	384.47999999999996	522	0.96790138
371	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2454	2460	388.08	515.16	411.84	522	0.96556618
372	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2461	2464	415.08	515.16	430.2	522	0.96556618
373	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2465	2473	433.8	515.16	463.68	522	0.9678081500000001
374	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2474	2477	466.56	516.96	482.03999999999996	522	0.9666211699999999
375	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2478	2486	485.64	515.16	519.84	522	0.96684006
376	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2487	2489	523.4399999999999	516.96	532.4399999999999	522	0.96744614
377	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2490	2494	51.839999999999996	527.4	70.56	534.6	0.96296722
378	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2495	2501	73.8	527.4	105.11999999999999	534.6	0.96875282
379	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2502	2504	108	527.76	117.36	534.6	0.96814445
380	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2505	2509	120.96	527.76	141.84	536.04	0.9578419499999999
381	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2510	2514	145.79999999999998	527.76	160.56	534.6	0.9330610699999999
382	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2515	2519	164.16	527.76	177.84	536.04	0.85238556
383	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2520	2522	51.48	548.64	59.4	556.1999999999999	0.9497586800000001
384	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2523	2531	63.72	548.28	116.64	556.56	0.93287598
385	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2532	2537	120.6	548.28	146.51999999999998	558.36	0.92237152
386	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2538	2539	153.72	548.64	156.96	556.56	0.92237152
387	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2540	2544	160.92	548.28	187.92	556.56	0.96547653
388	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2545	2552	192.23999999999998	548.28	243.35999999999999	556.56	0.95756126
389	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2553	2558	247.32	548.28	276.12	558.36	0.93273598
390	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2559	2560	279.36	552.96	289.8	554.04	0.91008537
391	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2561	2564	293.76	548.28	314.64	556.56	0.96840607
392	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2565	2569	318.24	548.64	340.91999999999996	556.56	0.9304047400000001
393	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2570	2571	344.52	548.64	349.56	558.36	0.9304047400000001
394	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2572	2580	353.15999999999997	548.64	389.88	558.36	0.9223719800000001
395	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2581	2585	393.47999999999996	548.28	419.76	556.56	0.95277489
396	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2586	2589	51.839999999999996	569.88	68.03999999999999	577.0799999999999	0.9210958100000001
397	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2590	2594	71.64	570.24	87.84	577.0799999999999	0.93302544
398	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2595	2612	91.8	569.88	173.16	577.0799999999999	0.92079636
399	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2613	2614	176.76	570.24	177.48	578.52	0.9696760600000001
400	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2615	2622	181.44	570.24	211.32	578.88	0.9605455
401	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2623	2627	214.56	569.88	231.84	577.0799999999999	0.9605455
402	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2628	2634	235.79999999999998	570.24	259.92	577.0799999999999	0.9645942700000001
403	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2635	2641	262.8	570.24	285.47999999999996	578.16	0.9645942700000001
404	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2642	2648	289.08	569.88	314.64	577.0799999999999	0.96932556
405	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2649	2659	317.88	569.88	353.15999999999997	577.0799999999999	0.96274734
406	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2660	2667	356.03999999999996	569.88	382.32	577.0799999999999	0.96274734
407	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2668	2676	385.56	570.24	412.2	578.52	0.9692731499999999
408	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2677	2687	416.15999999999997	570.24	456.47999999999996	578.52	0.96425156
409	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2688	2695	51.839999999999996	582.84	81	589.68	0.93271164
410	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2696	2700	84.6	582.84	100.44	589.3199999999999	0.93172218
411	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2701	2707	103.67999999999999	582.48	130.68	589.68	0.9651770000000001
412	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2708	2710	134.28	582.84	143.64	589.68	0.96817841
413	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2711	2713	146.88	582.48	159.12	589.68	0.96707611
414	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2714	2717	162.72	582.48	180	589.68	0.96541466
415	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2718	2723	183.23999999999998	582.84	201.95999999999998	589.68	0.9625856
416	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2724	2734	205.2	582.84	245.51999999999998	591.12	0.9625856
417	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2735	2739	248.76	582.48	272.52	589.68	0.96631935
418	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2740	2747	275.4	582.84	304.92	591.12	0.93289749
419	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2748	2768	308.52	582.84	402.84	591.48	0.9070848100000001
420	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2769	2776	51.48	594.72	87.84	601.92	0.9214776600000001
421	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2777	2784	91.44	595.0799999999999	120.6	601.92	0.9637165799999999
422	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2785	2790	123.83999999999999	595.0799999999999	147.96	601.92	0.93280518
423	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2791	2806	151.2	595.0799999999999	219.95999999999998	601.92	0.24664772
424	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2807	2829	222.12	595.0799999999999	327.24	601.92	0.24664772
425	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2830	2831	325.44	593.28	328.68	605.52	0.8882412700000001
426	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2832	2848	329.4	595.0799999999999	411.84	601.92	0.6494312999999999
427	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2849	2859	414	595.0799999999999	458.28	601.92	0.6494312999999999
428	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2860	2863	51.839999999999996	607.3199999999999	70.56	614.52	0.96363701
429	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2864	2871	73.8	607.3199999999999	114.11999999999999	616.3199999999999	0.93291588
430	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2872	2878	117	607.3199999999999	144.35999999999999	615.9599999999999	0.9292850500000001
431	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2879	2880	145.44	605.88	149.4	617.76	0.93288437
432	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2881	2883	155.16	607.68	164.51999999999998	614.52	0.96914017
433	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2884	2890	168.12	607.68	194.76	614.52	0.9326357299999999
434	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2891	2901	197.64	607.68	240.48	615.9599999999999	0.92719109
435	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2902	2908	243.35999999999999	607.68	269.28	615.9599999999999	0.93295334
436	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2909	2924	272.52	607.68	342.71999999999997	614.52	0.86038719
437	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2925	2929	346.32	607.68	363.24	615.9599999999999	0.31133118
438	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2930	2937	367.91999999999996	605.88	401.03999999999996	617.76	0.76495819
439	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2938	2944	406.8	607.68	432.71999999999997	616.3199999999999	0.9638870199999999
440	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2945	2950	435.96	608.04	457.91999999999996	614.52	0.92533562
441	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2951	2964	460.79999999999995	607.3199999999999	531.72	614.52	0.9154363999999999
442	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2965	2967	534.6	608.04	541.4399999999999	614.52	0.9697197
443	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2968	2973	51.48	620.28	73.44	627.12	0.9645114100000001
444	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2974	2977	77.03999999999999	619.92	90.36	627.12	0.9645114100000001
445	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2978	2981	93.24	620.28	107.28	627.12	0.93286987
446	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2982	2993	111.24	620.28	165.6	626.76	0.91672836
447	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2994	2996	170.28	620.64	177.12	627.12	0.96759315
448	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	2997	3002	180.35999999999999	620.28	201.95999999999998	626.76	0.96759315
449	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3003	3007	205.92	619.92	220.67999999999998	627.12	0.9679096199999999
450	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3008	3011	51.839999999999996	632.52	70.2	639.72	0.93296211
451	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3012	3013	70.92	631.0799999999999	75.24	642.9599999999999	0.93228104
452	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3014	3022	80.64	632.88	111.96	641.16	0.9251529700000001
453	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3023	3037	115.19999999999999	632.52	169.92	639.72	0.9646534
454	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3038	3042	173.51999999999998	632.88	189	639.72	0.9689461500000001
455	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3043	3044	192.23999999999998	632.88	197.64	639.36	0.9657167099999999
456	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3045	3053	200.88	632.88	237.23999999999998	641.16	0.96208252
457	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3054	3059	241.2	632.88	263.15999999999997	639.72	0.96913826
458	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3060	3067	266.76	632.52	293.03999999999996	639.72	0.9696309700000001
459	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3068	3073	295.56	632.88	315.71999999999997	641.16	0.95164276
460	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3074	3080	319.32	632.88	347.76	641.16	0.96608345
461	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3081	3084	351.36	632.88	365.4	639.72	0.96307991
462	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3085	3089	369.36	632.88	384.84	639.72	0.93253517
463	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3090	3091	388.08	632.88	393.12	639.36	0.93246368
464	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3092	3096	396.71999999999997	632.52	415.08	641.16	0.92731651
465	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3097	3104	418.68	632.88	446.03999999999996	641.52	0.96634178
466	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3105	3117	449.64	632.88	497.52	639.72	0.96490387
467	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3118	3127	500.76	632.88	536.76	640.8	0.9652446
468	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3128	3130	51.839999999999996	646.92	60.839999999999996	651.9599999999999	0.96607315
469	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3131	3140	64.08	645.12	103.32	653.76	0.95990219
470	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3141	3143	106.56	646.92	114.47999999999999	651.9599999999999	0.96921516
471	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3144	3149	117	645.12	139.32	651.9599999999999	0.9659613
472	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3150	3158	142.56	645.12	171.72	653.76	0.96349174
473	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3159	3168	175.32	645.12	210.95999999999998	651.9599999999999	0.96553864
474	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3169	3171	51.48	666	59.4	673.92	0.9652063
475	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3172	3178	63.36	665.64	105.11999999999999	673.92	0.96677338
476	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3179	3186	109.44	665.64	154.79999999999998	673.92	0.9330398599999999
477	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3187	3188	158.76	666	165.23999999999998	673.92	0.92590622
478	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3189	3197	169.2	665.64	220.32	673.92	0.9313105
479	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3198	3202	224.28	665.64	253.44	673.92	0.91830246
480	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3203	3208	257.4	665.64	293.76	673.92	0.93046173
481	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3209	3215	297.36	666	332.64	675.72	0.92534927
482	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3216	3222	336.59999999999997	665.64	379.44	673.92	0.95999199
483	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3223	3228	383.03999999999996	666	408.96	675.72	0.9687505299999999
484	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3229	3245	51.839999999999996	687.24	136.07999999999998	695.16	0.89136078
485	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3246	3247	138.24	690.8399999999999	146.51999999999998	691.92	0.92285019
486	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3248	3259	149.04	687.24	207.35999999999999	693.72	0.9200698900000001
487	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3260	3266	209.88	687.24	242.64	693.72	0.96354164
488	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3267	3272	245.51999999999998	687.24	269.64	695.16	0.96565765
489	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3273	3282	51.839999999999996	698.04	85.32	704.52	0.96769936
490	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3283	3288	88.2	698.04	107.64	704.52	0.93136528
491	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3289	3290	110.16	698.04	112.32	704.52	0.93136528
492	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3291	3300	114.83999999999999	698.04	146.51999999999998	704.52	0.9698810600000001
493	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3301	3308	149.4	698.04	177.48	704.52	0.9664617200000001
494	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3309	3319	180.35999999999999	698.04	218.51999999999998	704.52	0.93103813
495	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3320	3362	221.76	698.04	429.12	705.9599999999999	0.91600876
496	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3363	3367	432.35999999999996	698.04	447.84	705.9599999999999	0.56486534
497	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3368	3376	451.08	696.6	485.28	707.76	0.8025758399999999
498	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3377	3378	51.839999999999996	711.36	54	713.52	0.6005779600000001
499	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3379	3387	56.519999999999996	709.1999999999999	84.96	715.68	0.96273323
500	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3388	3393	87.84	709.1999999999999	107.64	715.68	0.93074051
501	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3394	3397	110.16	709.1999999999999	121.67999999999999	715.3199999999999	0.92879143
502	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3398	3408	124.92	709.1999999999999	166.32	717.12	0.9665111500000001
503	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3409	3417	169.2	709.1999999999999	194.4	715.68	0.96156036
504	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3418	3428	197.28	709.1999999999999	233.64	717.12	0.9689717899999999
505	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3429	3433	236.51999999999998	709.1999999999999	248.76	715.68	0.96991837
506	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3434	3442	251.28	709.1999999999999	286.2	715.68	0.96611244
507	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3443	3445	289.08	709.1999999999999	296.28	715.3199999999999	0.96416252
508	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3446	3450	299.15999999999997	709.92	316.08	715.68	0.9687854
509	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3451	3458	318.59999999999997	709.1999999999999	343.8	715.68	0.96809601
510	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3459	3463	346.68	709.1999999999999	366.84	715.3199999999999	0.96033165
511	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3464	3468	369.36	709.56	384.47999999999996	715.68	0.96476845
512	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3469	3470	51.839999999999996	722.16	54	724.3199999999999	0.60900429
513	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3471	3480	56.879999999999995	720	91.8	726.48	0.96248062
514	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3481	3487	95.03999999999999	720	117	726.48	0.93227463
515	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3488	3496	119.88	720	152.28	726.48	0.92317398
516	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3497	3502	155.16	720	171.72	726.48	0.97006332
517	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3503	3507	174.6	720.72	191.51999999999998	726.48	0.96762253
518	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3508	3511	194.04	721.8	206.28	726.48	0.96924049
519	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3512	3515	209.16	720	216.35999999999999	726.48	0.9330579400000001
520	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3516	3528	219.6	720	270.36	727.92	0.8412738000000001
521	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3529	3535	272.88	720	291.24	726.48	0.96508774
522	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3536	3542	294.12	720	321.47999999999996	726.48	0.96463196
523	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3543	3546	324.36	720	336.96	726.48	0.96463196
524	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3547	3553	339.84	720.72	361.8	727.92	0.96853523
525	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3554	3562	364.32	720	393.12	726.48	0.9647519699999999
526	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3563	3564	51.839999999999996	733.3199999999999	54	735.48	0.73230858
527	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3565	3571	56.879999999999995	731.16	81.36	739.0799999999999	0.96260056
528	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3572	3578	83.88	731.16	105.83999999999999	737.64	0.9640871400000001
529	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3579	3583	108.36	731.16	124.56	737.64	0.9640871400000001
530	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3584	3587	127.8	731.16	136.44	737.28	0.63048023
531	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3588	3590	139.32	732.9599999999999	146.16	737.64	0.96890541
532	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3591	3594	148.68	732.9599999999999	161.28	737.64	0.96890541
533	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3595	3603	163.79999999999998	731.16	198.72	737.64	0.9648915100000001
534	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3604	3608	200.88	731.88	213.84	737.64	0.9695274399999999
535	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3609	3612	216.35999999999999	732.9599999999999	230.76	739.0799999999999	0.96691277
536	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3613	3615	233.64	731.16	241.92	737.64	0.9700075499999999
537	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3616	3623	244.44	731.16	267.48	737.64	0.9671542399999999
538	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3624	3626	270.36	731.88	276.48	737.64	0.93298279
539	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3627	3638	279.71999999999997	731.16	322.56	739.0799999999999	0.9179969800000001
540	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3639	3646	325.44	731.16	348.84	737.64	0.96921188
541	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3647	3649	51.48	750.9599999999999	59.4	758.88	0.9652474999999999
542	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3650	3654	63.36	750.6	91.8	758.88	0.9648883100000001
543	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3655	3667	95.39999999999999	750.6	181.44	758.88	0.93065681
544	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3668	3669	185.76	750.9599999999999	192.23999999999998	758.88	0.9184897599999999
545	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3670	3687	196.2	750.6	306	758.88	0.91829346
546	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3688	3700	309.59999999999997	750.6	382.68	758.88	0.9596757499999999
547	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3701	3708	51.839999999999996	772.56	84.24	779.4	0.96888115
548	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3709	3711	87.47999999999999	772.56	94.32	779.04	0.96560822
549	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3712	3720	97.92	772.56	132.84	779.4	0.9660257
550	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3721	3725	136.79999999999998	772.56	151.92	780.48	0.96249741
551	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3726	3730	155.88	772.1999999999999	176.04	780.48	0.9688076800000001
552	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3731	3738	179.64	772.56	210.95999999999998	779.4	0.9666488599999999
553	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3739	3749	214.2	772.1999999999999	256.68	780.48	0.93262306
554	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3750	3753	260.64	772.1999999999999	276.12	779.4	0.9198580900000001
555	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3754	3761	279.71999999999997	772.56	307.8	781.1999999999999	0.96607925
556	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3762	3765	311.4	772.1999999999999	330.12	779.4	0.96607925
557	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3766	3774	333.71999999999997	772.56	362.52	779.4	0.9677005
558	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3775	3788	51.839999999999996	785.16	104.03999999999999	793.8	0.9654915599999999
559	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3789	3797	107.64	785.16	142.92	793.4399999999999	0.96028824
560	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3798	3803	146.51999999999998	785.16	164.88	792	0.96028824
561	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3804	3810	168.48	784.8	196.92	793.4399999999999	0.96371857
562	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3811	3816	200.51999999999998	784.8	223.2	792	0.9326395399999999
563	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3817	3822	226.44	784.8	253.07999999999998	793.4399999999999	0.92728477
564	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3823	3824	256.32	785.16	260.64	793.4399999999999	0.9326660200000001
565	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3825	3829	264.24	785.16	280.8	793.4399999999999	0.9325752300000001
566	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3830	3831	283.68	788.76	293.03999999999996	789.48	0.9297327400000001
567	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3832	3840	296.28	785.16	333.71999999999997	793.4399999999999	0.96824722
568	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3841	3843	336.24	785.52	343.08	792	0.9664186100000001
569	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3844	3851	346.32	785.16	371.88	793.4399999999999	0.9308245100000001
570	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3852	3862	374.4	785.16	412.2	793.4399999999999	0.9308245100000001
571	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3863	3875	415.44	784.8	472.32	793.4399999999999	0.9675627900000001
572	ff45ab4f-e632-47d1-b7d7-81e52e521503	0	3876	3882	474.84	785.16	495	792	0.9690831799999999
573	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3884	3896	51.48	60.839999999999996	99.72	67.67999999999999	0.95673485
574	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3897	3902	103.32	60.48	125.28	67.67999999999999	0.9326886000000001
575	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3903	3915	128.51999999999998	60.839999999999996	176.4	67.67999999999999	0.93225212
576	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3916	3924	179.64	60.839999999999996	207.35999999999999	67.67999999999999	0.96174026
577	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3925	3928	210.95999999999998	62.28	222.84	67.67999999999999	0.9491210200000001
578	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3929	3934	226.79999999999998	60.839999999999996	255.6	67.32	0.9541984600000001
579	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3935	3940	258.84	60.48	284.76	67.67999999999999	0.9541984600000001
580	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3941	3950	288.71999999999997	60.839999999999996	330.12	69.12	0.9653743
581	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3951	3957	333.71999999999997	60.839999999999996	358.91999999999996	67.67999999999999	0.96919022
582	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3958	3961	361.8	60.839999999999996	375.84	67.67999999999999	0.93268333
583	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3962	3967	379.08	60.48	401.4	69.12	0.91991379
584	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3968	3969	404.64	60.839999999999996	406.8	67.32	0.9259425400000001
585	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3970	3973	410.4	60.48	428.03999999999996	67.67999999999999	0.9619333600000001
586	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3974	3976	431.28	60.839999999999996	440.28	69.12	0.96877068
587	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3977	3987	443.88	60.839999999999996	487.79999999999995	69.12	0.96662727
588	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3988	3990	491.76	60.48	500.4	67.67999999999999	0.94709808
589	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3991	3994	503.64	60.48	513.72	69.12	0.7778418
590	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	3995	4004	52.199999999999996	73.08	93.96	81.36	0.9288282
591	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4005	4014	96.84	73.08	130.68	81	0.9690918000000001
592	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4015	4023	134.64	72.72	168.48	81.36	0.53187237
593	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4024	4032	172.44	73.08	204.48	81.72	0.96377319
594	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4033	4039	207.72	73.08	232.56	79.92	0.9330075800000001
595	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4040	4047	235.79999999999998	72.72	271.44	79.92	0.91675507
596	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4048	4052	275.03999999999996	73.08	293.4	79.92	0.9640740999999999
597	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4053	4062	297	73.08	335.52	81.36	0.9696513400000001
598	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4063	4065	338.4	73.44	345.59999999999997	79.92	0.93256004
599	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4066	4078	348.84	73.08	401.4	81.72	0.9169606
600	ff45ab4f-e632-47d1-b7d7-81e52e521503	1	4079	4086	405	73.08	431.28	81.36	0.9690404499999999
601	2c228ed0-a6b6-4316-a417-b48052ebc136	0	0	5	50.4	52.559999999999995	83.16	60.839999999999996	0.9012047599999999
602	2c228ed0-a6b6-4316-a417-b48052ebc136	0	6	7	87.84	52.919999999999995	88.56	62.64	0.96362808
603	2c228ed0-a6b6-4316-a417-b48052ebc136	0	8	14	92.88	52.559999999999995	134.28	60.839999999999996	0.96362808
604	2c228ed0-a6b6-4316-a417-b48052ebc136	0	15	19	138.24	52.559999999999995	165.96	60.839999999999996	0.96637344
605	2c228ed0-a6b6-4316-a417-b48052ebc136	0	20	28	170.28	52.559999999999995	230.04	60.839999999999996	0.96447433
606	2c228ed0-a6b6-4316-a417-b48052ebc136	0	29	33	50.4	66.6	74.16	74.88	0.9629686
607	2c228ed0-a6b6-4316-a417-b48052ebc136	0	34	47	78.48	66.96	135.72	76.67999999999999	0.95671349
608	2c228ed0-a6b6-4316-a417-b48052ebc136	0	48	55	139.68	66.6	183.95999999999998	76.67999999999999	0.95662422
609	2c228ed0-a6b6-4316-a417-b48052ebc136	0	56	64	50.04	81	99	88.56	0.93283264
610	2c228ed0-a6b6-4316-a417-b48052ebc136	0	65	66	102.96	79.92	106.56	90.36	0.92779472
611	2c228ed0-a6b6-4316-a417-b48052ebc136	0	67	71	109.8	81	132.84	88.56	0.96964729
612	2c228ed0-a6b6-4316-a417-b48052ebc136	0	72	76	136.79999999999998	81	162.72	88.56	0.93099953
613	2c228ed0-a6b6-4316-a417-b48052ebc136	0	77	78	165.96	84.96	175.68	85.67999999999999	0.92942055
614	2c228ed0-a6b6-4316-a417-b48052ebc136	0	79	87	179.64	81	225.72	88.56	0.95850716
615	2c228ed0-a6b6-4316-a417-b48052ebc136	0	88	97	229.32	81	281.52	88.56	0.95850716
616	2c228ed0-a6b6-4316-a417-b48052ebc136	0	98	100	51.12	95.03999999999999	57.96	102.6	0.96753433
617	2c228ed0-a6b6-4316-a417-b48052ebc136	0	101	105	62.28	94.67999999999999	85.67999999999999	102.96	0.9691774
618	2c228ed0-a6b6-4316-a417-b48052ebc136	0	106	113	90	95.03999999999999	120.6	102.96	0.96598251
619	2c228ed0-a6b6-4316-a417-b48052ebc136	0	114	118	50.4	108.72	74.16	117	0.95477127
620	2c228ed0-a6b6-4316-a417-b48052ebc136	0	119	128	78.48	109.08	125.64	117	0.96918182
621	2c228ed0-a6b6-4316-a417-b48052ebc136	0	129	147	50.4	122.75999999999999	156.96	131.04	0.91062531
622	2c228ed0-a6b6-4316-a417-b48052ebc136	0	148	154	51.12	136.79999999999998	78.11999999999999	144.72	0.97014626
623	2c228ed0-a6b6-4316-a417-b48052ebc136	0	155	162	82.08	136.44	113.39999999999999	144.72	0.9666095
624	2c228ed0-a6b6-4316-a417-b48052ebc136	0	163	171	50.76	150.84	93.6	158.76	0.96345566
625	2c228ed0-a6b6-4316-a417-b48052ebc136	0	172	178	97.56	150.84	124.92	158.76	0.9641680100000001
626	2c228ed0-a6b6-4316-a417-b48052ebc136	0	179	186	128.51999999999998	150.48	160.2	158.76	0.96381287
627	2c228ed0-a6b6-4316-a417-b48052ebc136	0	187	198	164.51999999999998	150.84	209.16	160.56	0.96636902
628	2c228ed0-a6b6-4316-a417-b48052ebc136	0	199	207	51.12	164.88	81.72	172.79999999999998	0.96264908
629	2c228ed0-a6b6-4316-a417-b48052ebc136	0	208	216	50.76	178.92	92.52	188.64	0.9286846900000001
630	2c228ed0-a6b6-4316-a417-b48052ebc136	0	217	228	96.47999999999999	178.92	140.76	188.64	0.96832634
631	2c228ed0-a6b6-4316-a417-b48052ebc136	0	229	235	50.76	192.95999999999998	81	200.88	0.96973122
632	2c228ed0-a6b6-4316-a417-b48052ebc136	0	236	238	84.96	192.95999999999998	92.88	200.88	0.96679077
633	2c228ed0-a6b6-4316-a417-b48052ebc136	0	239	243	96.47999999999999	192.6	120.24	200.88	0.96896057
634	2c228ed0-a6b6-4316-a417-b48052ebc136	0	244	252	51.12	207	92.52	216.72	0.9653428599999999
635	2c228ed0-a6b6-4316-a417-b48052ebc136	0	253	258	96.11999999999999	207	116.28	214.92	0.96662392
636	2c228ed0-a6b6-4316-a417-b48052ebc136	0	259	261	119.88	207	128.16	214.92	0.9672090900000001
637	2c228ed0-a6b6-4316-a417-b48052ebc136	0	262	272	131.76	207	175.68	214.92	0.96595673
638	2c228ed0-a6b6-4316-a417-b48052ebc136	0	273	282	179.28	207	227.51999999999998	216.72	0.9640314499999999
639	2c228ed0-a6b6-4316-a417-b48052ebc136	0	283	287	51.12	221.04	72	228.95999999999998	0.96508408
640	2c228ed0-a6b6-4316-a417-b48052ebc136	0	288	296	75.96	221.04	117.72	230.76	0.96595039
641	2c228ed0-a6b6-4316-a417-b48052ebc136	0	297	299	51.12	235.07999999999998	61.199999999999996	242.64	0.9678941299999999
642	2c228ed0-a6b6-4316-a417-b48052ebc136	0	300	308	65.52	235.07999999999998	112.67999999999999	243	0.96707031
643	2c228ed0-a6b6-4316-a417-b48052ebc136	0	309	313	116.28	235.07999999999998	138.6	243	0.9678368399999999
644	2c228ed0-a6b6-4316-a417-b48052ebc136	0	314	322	51.12	249.12	86.39999999999999	257.03999999999996	0.96637558
645	2c228ed0-a6b6-4316-a417-b48052ebc136	0	323	327	90.72	249.12	111.6	257.03999999999996	0.93094887
646	2c228ed0-a6b6-4316-a417-b48052ebc136	0	328	329	114.83999999999999	249.12	117.72	257.03999999999996	0.93094887
647	2c228ed0-a6b6-4316-a417-b48052ebc136	0	330	334	120.96	249.12	143.64	257.03999999999996	0.96718117
648	2c228ed0-a6b6-4316-a417-b48052ebc136	0	335	337	51.12	262.8	61.199999999999996	270.71999999999997	0.96117729
649	2c228ed0-a6b6-4316-a417-b48052ebc136	0	338	346	65.52	262.8	112.67999999999999	270.71999999999997	0.96117729
650	2c228ed0-a6b6-4316-a417-b48052ebc136	0	347	352	116.28	262.8	141.48	271.8	0.96428299
651	2c228ed0-a6b6-4316-a417-b48052ebc136	0	353	366	145.44	262.8	210.23999999999998	272.52	0.96459221
652	2c228ed0-a6b6-4316-a417-b48052ebc136	0	367	372	214.56	262.8	239.04	270.71999999999997	0.96889435
653	2c228ed0-a6b6-4316-a417-b48052ebc136	0	373	379	50.4	276.48	79.2	284.76	0.9677806099999999
654	2c228ed0-a6b6-4316-a417-b48052ebc136	0	380	385	50.76	290.88	78.48	298.8	0.96922646
655	2c228ed0-a6b6-4316-a417-b48052ebc136	0	386	399	82.44	290.88	139.68	300.59999999999997	0.96581451
656	2c228ed0-a6b6-4316-a417-b48052ebc136	0	400	413	51.12	304.92	108.36	314.64	0.96266602
657	2c228ed0-a6b6-4316-a417-b48052ebc136	0	414	421	112.32	304.56	142.56	312.84	0.9686521899999999
658	2c228ed0-a6b6-4316-a417-b48052ebc136	0	422	431	51.12	318.96	92.88	328.68	0.96004272
659	2c228ed0-a6b6-4316-a417-b48052ebc136	0	432	438	96.84	318.96	125.28	326.88	0.9651944
660	2c228ed0-a6b6-4316-a417-b48052ebc136	0	439	442	129.24	318.96	146.88	326.88	0.9692086000000001
661	2c228ed0-a6b6-4316-a417-b48052ebc136	0	443	454	151.2	318.96	195.84	328.68	0.96127869
662	2c228ed0-a6b6-4316-a417-b48052ebc136	0	455	457	50.4	333	57.96	340.56	0.95611557
663	2c228ed0-a6b6-4316-a417-b48052ebc136	0	458	466	62.64	333	98.28	340.91999999999996	0.95611557
664	2c228ed0-a6b6-4316-a417-b48052ebc136	0	467	474	101.88	332.64	146.16	342.71999999999997	0.9639143400000001
665	2c228ed0-a6b6-4316-a417-b48052ebc136	0	475	478	50.04	346.68	67.67999999999999	354.59999999999997	0.95267891
666	2c228ed0-a6b6-4316-a417-b48052ebc136	0	479	491	71.64	346.68	134.64	357.12	0.95267891
667	2c228ed0-a6b6-4316-a417-b48052ebc136	0	492	495	139.32	347.03999999999996	154.07999999999998	354.59999999999997	0.96160858
668	2c228ed0-a6b6-4316-a417-b48052ebc136	0	496	501	158.4	346.68	188.64	354.59999999999997	0.96160858
669	2c228ed0-a6b6-4316-a417-b48052ebc136	0	502	507	192.95999999999998	346.68	222.84	354.59999999999997	0.96378616
670	2c228ed0-a6b6-4316-a417-b48052ebc136	0	508	520	227.16	345.96	275.03999999999996	356.4	0.9659542799999999
671	2c228ed0-a6b6-4316-a417-b48052ebc136	0	521	529	279.36	346.68	321.47999999999996	357.12	0.96874321
672	2c228ed0-a6b6-4316-a417-b48052ebc136	0	530	534	325.08	346.68	344.52	354.59999999999997	0.9650029000000001
673	2c228ed0-a6b6-4316-a417-b48052ebc136	0	535	536	348.12	348.84	352.8	354.59999999999997	0.9642326400000001
674	2c228ed0-a6b6-4316-a417-b48052ebc136	0	537	543	357.12	346.68	387.36	357.12	0.96236908
675	2c228ed0-a6b6-4316-a417-b48052ebc136	0	544	547	390.96	346.68	408.59999999999997	354.59999999999997	0.96841537
676	2c228ed0-a6b6-4316-a417-b48052ebc136	0	548	549	412.56	348.84	417.24	354.59999999999997	0.96949738
677	2c228ed0-a6b6-4316-a417-b48052ebc136	0	550	556	421.56	348.84	456.84	354.59999999999997	0.96842339
678	2c228ed0-a6b6-4316-a417-b48052ebc136	0	557	561	460.79999999999995	348.84	484.56	354.59999999999997	0.9656496400000001
679	2c228ed0-a6b6-4316-a417-b48052ebc136	0	562	569	488.52	347.03999999999996	525.24	357.12	0.96628769
680	2c228ed0-a6b6-4316-a417-b48052ebc136	0	570	574	50.04	360.71999999999997	73.08	368.64	0.96939949
681	2c228ed0-a6b6-4316-a417-b48052ebc136	0	575	578	77.03999999999999	360.71999999999997	92.52	368.64	0.96813568
682	2c228ed0-a6b6-4316-a417-b48052ebc136	0	579	585	96.47999999999999	360.71999999999997	122.75999999999999	368.64	0.93263748
683	2c228ed0-a6b6-4316-a417-b48052ebc136	0	586	595	126.36	361.8	177.12	368.64	0.91745117
684	2c228ed0-a6b6-4316-a417-b48052ebc136	0	596	598	181.07999999999998	361.8	190.07999999999998	368.64	0.96832649
685	2c228ed0-a6b6-4316-a417-b48052ebc136	0	599	608	194.04	360.71999999999997	241.2	368.64	0.96711868
686	2c228ed0-a6b6-4316-a417-b48052ebc136	0	609	617	244.79999999999998	361.08	286.92	371.15999999999997	0.96505371
687	2c228ed0-a6b6-4316-a417-b48052ebc136	0	618	624	291.24	361.08	323.28	368.64	0.96826553
688	2c228ed0-a6b6-4316-a417-b48052ebc136	0	625	637	326.88	360	375.12	370.44	0.9662112399999999
689	2c228ed0-a6b6-4316-a417-b48052ebc136	0	638	641	378.71999999999997	360.71999999999997	396.36	368.64	0.9328986399999999
690	2c228ed0-a6b6-4316-a417-b48052ebc136	0	642	651	399.96	361.8	451.08	368.64	0.92239861
691	2c228ed0-a6b6-4316-a417-b48052ebc136	0	652	655	454.68	362.88	473.4	368.64	0.95966652
692	2c228ed0-a6b6-4316-a417-b48052ebc136	0	656	666	477.35999999999996	360.71999999999997	528.12	371.15999999999997	0.96064079
693	2c228ed0-a6b6-4316-a417-b48052ebc136	0	667	673	50.76	374.76	81.36	382.68	0.96690727
694	2c228ed0-a6b6-4316-a417-b48052ebc136	0	674	678	84.96	374.76	111.24	382.68	0.96690727
695	2c228ed0-a6b6-4316-a417-b48052ebc136	0	679	684	115.19999999999999	374.76	137.16	382.68	0.96737061
696	2c228ed0-a6b6-4316-a417-b48052ebc136	0	685	689	140.04	374.76	155.16	382.68	0.96523499
697	2c228ed0-a6b6-4316-a417-b48052ebc136	0	690	693	158.04	374.76	173.88	382.68	0.96487953
698	2c228ed0-a6b6-4316-a417-b48052ebc136	0	694	703	177.84	375.12	224.28	385.2	0.96100761
699	2c228ed0-a6b6-4316-a417-b48052ebc136	0	704	706	228.6	375.12	241.56	382.68	0.9644531999999999
700	2c228ed0-a6b6-4316-a417-b48052ebc136	0	707	710	245.16	374.76	261	382.68	0.9655437499999999
701	2c228ed0-a6b6-4316-a417-b48052ebc136	0	711	720	264.24	374.76	308.88	385.2	0.9655437499999999
702	2c228ed0-a6b6-4316-a417-b48052ebc136	0	721	729	313.2	375.12	357.12	385.2	0.96112701
703	2c228ed0-a6b6-4316-a417-b48052ebc136	0	730	733	360.71999999999997	374.76	376.56	382.68	0.96576401
704	2c228ed0-a6b6-4316-a417-b48052ebc136	0	734	745	380.15999999999997	374.76	441	385.2	0.9646380600000001
705	2c228ed0-a6b6-4316-a417-b48052ebc136	0	746	753	444.96	374.76	479.88	382.68	0.9662677
706	2c228ed0-a6b6-4316-a417-b48052ebc136	0	754	760	484.2	374.76	523.4399999999999	385.2	0.9656049299999999
707	2c228ed0-a6b6-4316-a417-b48052ebc136	0	761	765	50.76	390.59999999999997	72.36	396.36	0.96811943
708	2c228ed0-a6b6-4316-a417-b48052ebc136	0	766	769	75.6	388.44	91.08	396.36	0.9633287
709	2c228ed0-a6b6-4316-a417-b48052ebc136	0	770	774	95.03999999999999	388.44	117.72	396.36	0.9610305
710	2c228ed0-a6b6-4316-a417-b48052ebc136	0	775	780	121.32	388.44	143.64	396.36	0.9610305
711	2c228ed0-a6b6-4316-a417-b48052ebc136	0	781	784	147.6	388.44	165.23999999999998	396.36	0.96741493
712	2c228ed0-a6b6-4316-a417-b48052ebc136	0	785	795	169.2	388.44	221.4	396.36	0.96737167
713	2c228ed0-a6b6-4316-a417-b48052ebc136	0	796	800	225	388.44	244.79999999999998	396.36	0.9685708599999999
714	2c228ed0-a6b6-4316-a417-b48052ebc136	0	801	804	247.67999999999998	388.44	263.52	396.36	0.96951942
715	2c228ed0-a6b6-4316-a417-b48052ebc136	0	805	810	267.48	388.8	293.4	396.36	0.96548744
716	2c228ed0-a6b6-4316-a417-b48052ebc136	0	811	815	297	390.59999999999997	320.76	396.36	0.96754669
717	2c228ed0-a6b6-4316-a417-b48052ebc136	0	816	818	324.71999999999997	390.59999999999997	336.24	396.36	0.95875168
718	2c228ed0-a6b6-4316-a417-b48052ebc136	0	819	825	340.2	388.44	371.52	398.88	0.95875168
719	2c228ed0-a6b6-4316-a417-b48052ebc136	0	826	834	375.12	389.52	414.35999999999996	398.88	0.96063248
720	2c228ed0-a6b6-4316-a417-b48052ebc136	0	835	838	417.96	388.44	435.59999999999997	396.36	0.96763374
721	2c228ed0-a6b6-4316-a417-b48052ebc136	0	839	848	439.56	388.44	487.44	396.36	0.9671463
722	2c228ed0-a6b6-4316-a417-b48052ebc136	0	849	857	50.76	402.47999999999996	98.28	410.4	0.9658264200000001
723	2c228ed0-a6b6-4316-a417-b48052ebc136	0	858	863	102.24	402.47999999999996	127.8	410.4	0.96692734
724	2c228ed0-a6b6-4316-a417-b48052ebc136	0	864	872	131.76	402.47999999999996	173.88	412.91999999999996	0.96253944
725	2c228ed0-a6b6-4316-a417-b48052ebc136	0	873	875	178.2	402.47999999999996	189	412.91999999999996	0.9652061500000001
726	2c228ed0-a6b6-4316-a417-b48052ebc136	0	876	879	191.88	402.47999999999996	207.72	410.4	0.96645882
727	2c228ed0-a6b6-4316-a417-b48052ebc136	0	880	891	211.32	402.47999999999996	272.15999999999997	412.91999999999996	0.96385826
728	2c228ed0-a6b6-4316-a417-b48052ebc136	0	892	894	276.12	402.84	282.59999999999997	410.4	0.9326881400000001
729	2c228ed0-a6b6-4316-a417-b48052ebc136	0	895	903	286.56	402.84	325.08	411.84	0.43374985000000005
730	2c228ed0-a6b6-4316-a417-b48052ebc136	0	904	908	328.68	402.47999999999996	348.47999999999996	410.4	0.9593257900000001
731	2c228ed0-a6b6-4316-a417-b48052ebc136	0	909	916	352.08	404.64	398.15999999999997	412.91999999999996	0.96286705
732	2c228ed0-a6b6-4316-a417-b48052ebc136	0	917	924	401.76	402.47999999999996	438.12	410.4	0.9628324899999999
733	2c228ed0-a6b6-4316-a417-b48052ebc136	0	925	928	441.35999999999996	402.47999999999996	456.84	410.4	0.95852882
734	2c228ed0-a6b6-4316-a417-b48052ebc136	0	929	939	460.44	402.47999999999996	508.32	412.91999999999996	0.9558886699999999
735	2c228ed0-a6b6-4316-a417-b48052ebc136	0	940	943	512.28	402.47999999999996	529.92	410.4	0.9608831800000001
736	2c228ed0-a6b6-4316-a417-b48052ebc136	0	944	948	50.76	416.52	73.44	424.44	0.96736145
737	2c228ed0-a6b6-4316-a417-b48052ebc136	0	949	952	77.39999999999999	417.59999999999997	92.88	424.44	0.9633510599999999
738	2c228ed0-a6b6-4316-a417-b48052ebc136	0	953	962	96.47999999999999	416.52	138.96	424.44	0.9682551599999999
739	2c228ed0-a6b6-4316-a417-b48052ebc136	0	963	968	143.28	416.52	164.51999999999998	426.96	0.9660730700000001
740	2c228ed0-a6b6-4316-a417-b48052ebc136	0	969	971	168.12	418.68	178.2	424.44	0.96460747
741	2c228ed0-a6b6-4316-a417-b48052ebc136	0	972	982	181.44	416.52	235.07999999999998	426.96	0.9632489
742	2c228ed0-a6b6-4316-a417-b48052ebc136	0	983	985	50.4	430.91999999999996	57.96	438.84	0.9680751
743	2c228ed0-a6b6-4316-a417-b48052ebc136	0	986	993	62.64	430.91999999999996	99.72	438.84	0.96707504
744	2c228ed0-a6b6-4316-a417-b48052ebc136	0	994	1003	104.03999999999999	430.91999999999996	151.56	438.84	0.96897034
745	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1004	1008	50.76	444.96	77.75999999999999	452.88	0.963367
746	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1009	1013	51.12	459	71.28	466.91999999999996	0.96908852
747	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1014	1022	51.12	473.03999999999996	95.03999999999999	480.96	0.9668158699999999
748	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1023	1034	99.36	473.03999999999996	150.12	480.96	0.96567497
749	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1035	1040	51.12	487.08	80.28	495	0.9669982899999999
750	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1041	1046	84.6	487.08	113.03999999999999	495	0.9631139400000001
751	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1047	1058	50.4	500.76	108.72	510.84	0.96590096
752	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1059	1067	51.12	514.8	92.52	524.52	0.96563583
753	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1068	1071	96.11999999999999	514.8	110.52	522.72	0.96018463
754	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1072	1079	114.11999999999999	514.8	148.32	524.52	0.96216675
755	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1080	1090	152.64	514.8	203.4	524.52	0.96184479
756	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1091	1100	207.35999999999999	515.16	252.72	522.72	0.96507263
757	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1101	1108	256.68	514.8	292.68	524.52	0.9641325399999999
758	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1109	1122	296.64	514.8	348.47999999999996	522.72	0.95627419
759	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1123	1127	50.76	528.84	70.92	536.76	0.95824387
760	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1128	1132	74.88	528.48	98.28	536.76	0.9664152500000001
761	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1133	1138	50.4	542.52	71.64	550.8	0.9599805499999999
762	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1139	1145	75.24	542.88	112.67999999999999	550.8	0.96872108
763	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1146	1149	50.76	556.92	68.75999999999999	564.84	0.96884987
764	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1150	1157	72.72	556.92	104.03999999999999	564.84	0.95884438
765	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1158	1164	107.64	558.72	139.32	564.84	0.9665074199999999
766	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1165	1167	142.92	557.28	150.84	564.84	0.9650116
767	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1168	1171	154.44	556.92	168.84	564.84	0.96828278
768	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1172	1181	172.44	556.92	216.72	566.64	0.9625135
769	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1182	1184	221.04	558.72	231.48	564.84	0.9637744100000001
770	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1185	1192	235.44	556.92	272.15999999999997	564.84	0.96523529
771	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1193	1202	275.76	556.92	318.24	564.84	0.9637064399999999
772	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1203	1212	321.84	556.92	365.03999999999996	564.84	0.9625146499999999
773	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1213	1219	50.76	570.9599999999999	78.84	578.88	0.96653992
774	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1220	1223	83.16	570.9599999999999	100.8	578.88	0.96981659
775	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1224	1237	51.12	585	108.36	594.72	0.96266602
776	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1238	1245	112.32	584.64	142.56	592.92	0.9686521899999999
777	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1246	1254	50.4	599.04	92.52	608.76	0.9650387600000001
778	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1255	1262	96.47999999999999	599.04	124.56	606.9599999999999	0.96517349
779	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1263	1265	128.16	599.04	135	606.6	0.96517349
780	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1266	1270	138.96	599.04	154.44	606.9599999999999	0.9680837200000001
781	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1271	1280	158.04	599.04	192.95999999999998	606.9599999999999	0.9633118399999999
782	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1281	1289	196.56	599.04	230.04	608.76	0.96651566
783	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1290	1297	234.35999999999999	599.04	265.68	606.9599999999999	0.9682147999999999
784	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1298	1300	50.4	613.0799999999999	57.96	620.64	0.96863159
785	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1301	1309	62.64	613.0799999999999	104.39999999999999	621	0.9597437999999999
786	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1310	1318	108.72	613.0799999999999	146.88	622.8	0.9658768499999999
787	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1319	1327	51.12	627.12	92.88	635.04	0.96376152
788	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1328	1330	97.2	627.12	105.83999999999999	634.68	0.95803627
789	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1331	1342	51.12	640.8	101.88	650.52	0.9654600499999999
790	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1343	1349	50.4	654.48	82.8	662.76	0.96674202
791	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1350	1358	51.12	668.88	93.24	676.8	0.96676102
792	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1359	1371	50.4	682.92	101.16	690.8399999999999	0.96706192
793	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1372	1378	105.47999999999999	682.56	134.28	690.8399999999999	0.96471451
794	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1379	1385	51.12	696.9599999999999	82.8	704.88	0.73825836
795	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1386	1396	51.12	711	103.67999999999999	720.72	0.96380241
796	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1397	1399	107.64	711	115.92	718.92	0.93192322
797	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1400	1409	119.16	711.36	165.23999999999998	718.92	0.91361465
798	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1410	1414	169.2	711	190.07999999999998	718.92	0.96623245
799	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1415	1420	193.68	711	214.56	718.92	0.96861923
800	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1421	1432	50.4	724.68	108.72	734.76	0.9636319
801	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1433	1439	112.32	725.04	142.92	734.76	0.9677705400000001
802	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1440	1450	51.12	739.0799999999999	103.32	747	0.9678861999999999
803	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1451	1458	51.12	753.12	87.84	762.8399999999999	0.9632843
804	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1459	1465	92.16	753.12	121.32	761.04	0.95985451
805	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1466	1472	51.12	766.8	84.6	774.72	0.6657551599999999
806	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1473	1482	51.12	780.8399999999999	92.88	790.56	0.96390068
807	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1483	1491	96.84	780.8399999999999	131.04	790.56	0.96413971
808	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1492	1496	134.64	782.64	155.51999999999998	788.76	0.96413971
809	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1497	1499	159.84	780.8399999999999	167.76	790.56	0.96944321
810	2c228ed0-a6b6-4316-a417-b48052ebc136	0	1500	1506	172.07999999999998	780.8399999999999	202.67999999999998	790.56	0.96831238
811	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1508	1514	50.4	52.559999999999995	77.03999999999999	60.839999999999996	0.9663813
812	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1515	1522	81	52.919999999999995	114.83999999999999	60.839999999999996	0.9655579400000001
813	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1523	1533	51.12	66.96	103.32	74.88	0.96807381
814	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1534	1537	50.4	80.64	72.72	88.92	0.95873451
815	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1538	1545	77.03999999999999	81	113.03999999999999	90.72	0.9630426799999999
816	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1546	1552	51.12	95.03999999999999	84.6	102.96	0.92535355
817	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1553	1557	50.76	109.08	75.24	116.64	0.96052002
818	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1558	1565	78.84	109.8	112.67999999999999	119.16	0.9328900899999999
819	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1566	1577	117	109.08	173.16	116.64	0.87282959
820	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1578	1586	50.76	123.11999999999999	86.75999999999999	132.84	0.96385002
821	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1587	1595	90.72	123.11999999999999	126	132.84	0.96385002
822	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1596	1600	129.6	123.11999999999999	151.56	131.04	0.96836517
823	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1601	1611	51.12	136.79999999999998	103.32	144.72	0.9677964
824	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1612	1621	51.12	150.84	87.11999999999999	160.56	0.96667625
825	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1622	1627	90.36	150.84	117.72	158.76	0.9686490600000001
826	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1628	1635	121.32	150.84	157.32	160.56	0.96696815
827	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1636	1642	51.12	164.88	84.6	172.79999999999998	0.91959641
828	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1643	1650	50.4	178.92	82.44	186.84	0.96005989
829	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1651	1660	86.39999999999999	178.92	130.68	188.64	0.96779129
830	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1661	1667	51.12	192.95999999999998	78.11999999999999	200.88	0.96415695
831	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1668	1675	82.08	192.95999999999998	111.6	200.88	0.96415695
832	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1676	1682	115.92	192.95999999999998	142.92	200.88	0.96809311
833	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1683	1693	51.12	207	103.32	214.92	0.96807381
834	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1694	1699	50.76	221.04	83.16	228.95999999999998	0.96519508
835	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1700	1712	87.11999999999999	221.04	136.07999999999998	228.95999999999998	0.96519508
836	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1713	1720	140.4	221.04	176.4	230.76	0.96721947
837	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1721	1723	50.4	235.07999999999998	57.96	243	0.9674485799999999
838	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1724	1735	62.64	235.07999999999998	113.75999999999999	244.79999999999998	0.96287056
839	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1736	1744	117.36	235.07999999999998	156.23999999999998	243	0.96545029
840	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1745	1747	51.12	249.12	60.839999999999996	256.68	0.95725121
841	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1748	1751	65.16	249.12	82.44	256.68	0.95725121
842	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1752	1757	86.03999999999999	249.12	110.88	258.12	0.96061188
843	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1758	1763	115.19999999999999	249.12	140.04	256.68	0.8853095999999999
844	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1764	1765	143.64	253.07999999999998	153.35999999999999	253.79999999999998	0.8853095999999999
845	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1766	1772	157.32	248.76	185.04	256.68	0.9698809799999999
846	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1773	1778	188.64	248.76	210.6	256.68	0.9678632399999999
847	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1779	1784	213.84	248.76	240.12	259.2	0.9675936900000001
848	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1785	1792	244.44	248.76	277.92	259.2	0.96249237
849	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1793	1803	282.24	248.76	337.32	259.2	0.9687904399999999
850	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1804	1814	340.91999999999996	248.04	389.88	259.2	0.96535797
851	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1815	1817	393.47999999999996	249.84	403.2	256.68	0.9586506699999999
852	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1818	1820	407.15999999999997	248.76	418.32	256.68	0.96422966
853	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1821	1831	421.56	248.04	464.4	258.48	0.9624482000000001
854	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1832	1834	51.12	262.8	60.839999999999996	270.36	0.96202141
855	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1835	1838	65.16	262.8	82.44	270.36	0.96829117
856	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1839	1844	86.03999999999999	262.8	110.88	271.8	0.963797
857	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1845	1858	114.83999999999999	262.44	185.4	272.88	0.96492622
858	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1859	1864	189.35999999999999	262.8	214.2	270.36	0.93244698
859	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1865	1866	217.79999999999998	266.76	227.51999999999998	267.48	0.9137535099999999
860	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1867	1876	231.12	262.44	280.44	272.88	0.96323708
861	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1877	1885	284.76	262.44	323.28	270.36	0.9614164700000001
862	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1886	1892	326.88	262.44	364.68	270.36	0.96476112
863	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1893	1897	368.28	261.71999999999997	387.71999999999997	272.15999999999997	0.9645316300000001
864	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1898	1911	391.68	262.44	461.88	272.88	0.95947227
865	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1912	1923	465.12	261.71999999999997	521.28	272.15999999999997	0.95557518
866	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1924	1926	51.12	276.84	61.559999999999995	284.4	0.96816933
867	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1927	1930	65.16	276.84	82.44	284.4	0.9608312999999999
868	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1931	1936	86.03999999999999	276.84	110.88	285.84	0.9608312999999999
869	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1937	1942	114.83999999999999	276.84	140.04	284.4	0.9328657499999999
870	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1943	1944	143.64	280.8	153.35999999999999	281.52	0.89734528
871	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1945	1952	157.68	276.84	193.68	286.92	0.9660671200000001
872	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1953	1958	198	276.84	223.92	284.4	0.9606102799999999
873	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1959	1966	227.88	276.48	263.15999999999997	284.4	0.96690155
874	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1967	1969	267.48	276.48	278.64	286.92	0.96034576
875	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1970	1981	281.88	276.48	342.71999999999997	286.92	0.96539948
876	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1982	1993	346.32	275.76	398.52	286.92	0.9577211800000001
877	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1994	1996	51.12	290.88	61.559999999999995	298.44	0.9632603500000001
878	2c228ed0-a6b6-4316-a417-b48052ebc136	1	1997	2000	65.16	290.88	82.44	298.44	0.95528351
879	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2001	2006	86.03999999999999	290.88	110.88	299.88	0.95528351
880	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2007	2012	115.19999999999999	290.88	140.04	298.44	0.93281563
881	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2013	2014	143.64	294.84	153.35999999999999	295.56	0.93231407
882	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2015	2024	157.32	290.52	207	300.96	0.96024704
883	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2025	2033	210.95999999999998	290.52	254.16	298.44	0.96267273
884	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2034	2036	258.12	291.59999999999997	267.12	298.44	0.9677005
885	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2037	2040	270	290.52	285.84	298.44	0.96547516
886	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2041	2050	289.08	290.52	327.59999999999997	298.44	0.96602623
887	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2051	2059	331.92	290.52	375.84	298.44	0.96602623
888	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2060	2066	379.8	290.52	407.52	298.44	0.96462631
889	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2067	2075	411.12	290.88	447.47999999999996	298.44	0.96494019
890	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2076	2078	51.12	304.92	60.839999999999996	312.47999999999996	0.955308
891	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2079	2082	65.16	304.92	82.44	312.47999999999996	0.955308
892	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2083	2088	86.03999999999999	304.92	110.88	313.92	0.96882713
893	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2089	2094	115.19999999999999	304.92	140.04	312.47999999999996	0.9320536
894	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2095	2096	143.64	308.88	153.35999999999999	309.59999999999997	0.92869034
895	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2097	2101	157.32	304.92	181.79999999999998	312.47999999999996	0.96286011
896	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2102	2108	185.4	305.64	216.72	315	0.96578743
897	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2109	2117	220.67999999999998	304.56	260.64	312.47999999999996	0.9670697
898	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2118	2121	264.59999999999997	304.56	282.24	312.47999999999996	0.96363647
899	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2122	2129	286.56	304.56	323.64	312.47999999999996	0.9657214399999999
900	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2130	2134	327.96	304.92	346.32	312.47999999999996	0.96562164
901	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2135	2138	349.56	304.56	365.03999999999996	312.47999999999996	0.96919388
902	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2139	2147	369	304.56	411.84	312.47999999999996	0.9668144200000001
903	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2148	2157	415.8	304.92	455.4	315	0.96589325
904	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2158	2160	50.4	318.96	57.96	326.88	0.9603851299999999
905	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2161	2164	62.28	318.59999999999997	90.72	326.88	0.88248711
906	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2165	2166	86.39999999999999	317.15999999999997	91.44	330.47999999999996	0.88248711
907	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2167	2175	94.67999999999999	318.96	141.48	326.88	0.95930389
908	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2176	2186	145.44	318.96	190.44	326.88	0.9654806499999999
909	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2187	2191	194.4	318.96	214.2	326.88	0.96909561
910	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2192	2198	218.51999999999998	318.96	245.16	326.88	0.96833687
911	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2199	2204	51.12	333	72.36	340.91999999999996	0.9630154400000001
912	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2205	2213	51.12	347.03999999999996	93.24	356.76	0.9668545500000001
913	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2214	2219	97.2	347.03999999999996	123.11999999999999	354.96	0.96270042
914	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2220	2226	51.12	361.08	84.24	369	0.95829582
915	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2227	2238	88.2	361.08	147.23999999999998	370.8	0.96329498
916	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2239	2243	50.4	374.76	74.16	383.03999999999996	0.96738617
917	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2244	2253	78.11999999999999	375.12	121.32	383.03999999999996	0.96315216
918	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2254	2272	50.4	388.44	156.96	396.71999999999997	0.92478737
919	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2273	2278	51.12	402.84	75.96	410.76	0.9685121200000001
920	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2279	2284	79.92	402.84	106.92	410.76	0.9691358200000001
921	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2285	2293	51.12	416.88	86.39999999999999	424.8	0.96419411
922	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2294	2298	90	416.88	109.8	424.8	0.96419411
923	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2299	2301	51.12	430.91999999999996	61.199999999999996	438.84	0.96722626
924	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2302	2310	65.52	430.91999999999996	112.67999999999999	438.84	0.96183105
925	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2311	2315	116.28	430.91999999999996	138.6	438.84	0.96056465
926	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2316	2323	50.4	444.59999999999997	86.03999999999999	452.88	0.9663859600000001
927	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2324	2328	90	444.96	109.8	452.88	0.9608348800000001
928	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2329	2335	113.03999999999999	444.96	142.56	452.88	0.9608348800000001
929	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2336	2339	146.16	444.96	162.72	452.88	0.96577415
930	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2340	2347	166.32	445.32	199.79999999999998	452.88	0.96937134
931	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2348	2356	51.12	459	92.52	468.71999999999997	0.96557373
932	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2357	2361	96.84	459	114.11999999999999	466.91999999999996	0.96557373
933	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2362	2367	118.08	459	142.56	466.91999999999996	0.96334282
934	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2368	2375	50.76	473.03999999999996	87.11999999999999	482.03999999999996	0.81452347
935	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2376	2382	50.4	487.08	76.67999999999999	496.79999999999995	0.9678349300000001
936	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2383	2390	80.28	487.08	113.39999999999999	496.79999999999995	0.96414833
937	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2391	2402	116.64	487.08	172.79999999999998	496.79999999999995	0.96645264
938	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2403	2412	176.4	487.44	221.76	495	0.9659877
939	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2413	2421	51.12	501.12	92.88	509.03999999999996	0.9630383299999999
940	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2422	2427	96.47999999999999	501.47999999999996	121.32	509.03999999999996	0.9630383299999999
941	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2428	2429	50.4	514.8	55.44	522.36	0.83784348
942	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2430	2435	59.4	514.8	83.52	522.72	0.83784348
943	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2436	2443	50.4	528.48	92.88	538.56	0.9678093699999999
944	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2444	2448	96.11999999999999	528.84	114.11999999999999	536.76	0.9678093699999999
945	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2449	2457	118.08	528.84	159.48	536.76	0.9659623700000001
946	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2458	2466	163.07999999999998	528.84	197.64	538.56	0.96510933
947	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2467	2472	50.76	542.88	83.16	550.8	0.9668965900000001
948	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2473	2480	87.47999999999999	544.68	123.47999999999999	552.6	0.96634407
949	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2481	2482	50.4	556.92	55.44	564.84	0.9646287499999999
950	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2483	2488	50.4	570.6	79.56	578.88	0.9619283299999999
951	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2489	2494	83.16	572.76	113.75999999999999	578.88	0.9671133399999999
952	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2495	2498	117.72	570.9599999999999	133.92	578.88	0.96913399
953	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2499	2503	138.24	570.9599999999999	154.79999999999998	578.88	0.96036453
954	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2504	2516	158.4	570.9599999999999	215.28	578.88	0.96688461
955	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2517	2519	50.4	585	57.96	592.56	0.96761337
956	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2520	2525	62.28	584.64	88.56	592.92	0.96190201
957	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2526	2528	92.52	585	100.8	592.92	0.96190201
958	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2529	2536	104.03999999999999	584.64	141.84	594.72	0.92868965
959	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2537	2538	145.07999999999998	585	147.96	592.92	0.91507301
960	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2539	2544	151.2	585	174.6	592.92	0.96263939
961	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2545	2550	178.56	585	204.84	592.92	0.96535248
962	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2551	2555	50.4	599.04	69.48	606.9599999999999	0.96349503
963	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2556	2564	72.72	599.04	106.56	608.76	0.9683738700000001
964	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2565	2571	110.88	599.04	139.32	606.9599999999999	0.96546944
965	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2572	2580	142.92	599.04	181.44	606.9599999999999	0.96276657
966	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2581	2583	185.4	600.84	195.84	606.9599999999999	0.96778564
967	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2584	2588	200.16	599.04	216.35999999999999	606.9599999999999	0.9682675199999999
968	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2589	2598	220.32	599.04	263.88	606.9599999999999	0.96563698
969	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2599	2602	268.56	599.04	283.32	606.9599999999999	0.96721382
970	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2603	2604	285.12	597.6	289.44	610.1999999999999	0.94959457
971	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2605	2609	295.56	599.04	310.68	606.9599999999999	0.94959457
972	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2610	2616	314.28	599.4	346.32	608.76	0.9687336000000001
973	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2617	2622	349.91999999999996	599.4	369	608.04	0.96463493
974	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2623	2627	373.32	599.04	394.91999999999996	606.9599999999999	0.9646781900000001
975	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2628	2636	398.88	599.04	441	608.76	0.96362923
976	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2637	2641	444.59999999999997	599.04	457.56	606.9599999999999	0.96768387
977	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2642	2648	461.15999999999997	599.04	491.4	606.9599999999999	0.96890205
978	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2649	2656	495.35999999999996	599.04	528.12	606.9599999999999	0.96132706
979	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2657	2658	532.0799999999999	600.84	537.12	606.9599999999999	0.9639965100000001
980	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2659	2665	50.76	613.0799999999999	81	622.8	0.96783615
981	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2666	2674	84.96	613.0799999999999	126	621	0.96306084
982	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2675	2686	129.96	613.0799999999999	171	622.0799999999999	0.94974991
983	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2687	2695	175.68	613.0799999999999	215.64	622.8	0.95984711
984	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2696	2705	219.23999999999998	613.0799999999999	254.16	622.8	0.9698021699999999
985	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2706	2712	258.48	613.0799999999999	288.71999999999997	622.8	0.96320671
986	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2713	2723	292.32	613.0799999999999	342.71999999999997	622.8	0.9674936700000001
987	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2724	2732	347.03999999999996	613.0799999999999	379.8	622.8	0.96799469
988	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2733	2742	383.4	613.0799999999999	425.15999999999997	622.0799999999999	0.9534775500000001
989	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2743	2747	429.47999999999996	613.0799999999999	455.4	620.64	0.9647273300000001
990	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2748	2753	459.35999999999996	613.4399999999999	480.96	622.8	0.95375687
991	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2754	2758	484.91999999999996	613.0799999999999	497.88	621	0.96910805
992	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2759	2764	501.47999999999996	613.0799999999999	522	622.0799999999999	0.96990517
993	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2765	2778	50.4	627.12	112.67999999999999	636.84	0.96500145
994	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2779	2783	116.64	627.12	137.88	635.04	0.9666837300000001
995	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2784	2788	142.56	627.12	157.32	636.84	0.95955994
996	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2789	2796	160.92	627.12	199.79999999999998	636.84	0.93301247
997	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2797	2806	203.4	626.76	250.92	636.84	0.9212278700000001
998	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2807	2810	255.23999999999998	627.12	271.8	635.04	0.96756325
999	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2811	2816	275.76	628.92	300.59999999999997	636.84	0.9672938499999999
1000	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2817	2827	304.2	627.12	357.84	636.84	0.96412682
1001	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2828	2834	361.44	628.92	393.12	635.04	0.95892593
1002	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2835	2837	397.08	628.92	405.71999999999997	635.04	0.95892593
1003	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2838	2852	408.96	627.12	475.2	635.04	0.95824394
1004	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2853	2859	479.52	627.48	506.52	635.04	0.95824394
1005	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2860	2863	510.84	626.76	533.16	635.04	0.96221764
1006	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2864	2870	50.4	641.16	78.84	650.52	0.96746323
1007	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2871	2875	82.8	641.16	104.39999999999999	648.72	0.9651915700000001
1008	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2876	2882	108.36	640.8	139.32	648.72	0.96452713
1009	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2883	2889	143.28	640.8	169.56	648.72	0.96572678
1010	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2890	2892	173.16	641.16	181.44	648.72	0.97016609
1011	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2893	2896	185.04	640.8	199.07999999999998	648.72	0.97016846
1012	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2897	2905	202.67999999999998	640.8	235.44	650.52	0.96621353
1013	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2906	2911	239.04	640.8	254.51999999999998	649.8	0.9687809000000001
1014	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2912	2916	258.48	640.8	276.48	648.72	0.96602722
1015	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2917	2922	280.44	640.8	311.4	648.72	0.9662166600000001
1016	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2923	2934	315.36	640.8	365.76	648.72	0.96330635
1017	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2935	2943	369.71999999999997	640.8	410.03999999999996	648.72	0.96053596
1018	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2944	2946	414	642.6	424.08	648.72	0.96409691
1019	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2947	2956	428.03999999999996	641.16	470.52	650.52	0.96409691
1020	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2957	2969	474.84	640.8	525.96	648.72	0.9617126500000001
1021	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2970	2977	50.4	655.1999999999999	83.16	662.76	0.96737259
1022	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2978	2980	50.4	668.88	57.96	676.8	0.96301903
1023	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2981	2992	62.28	668.52	117.72	678.6	0.96301903
1024	2c228ed0-a6b6-4316-a417-b48052ebc136	1	2993	3000	121.32	668.88	155.16	676.8	0.96443596
1025	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3001	3007	50.4	682.92	76.67999999999999	692.64	0.9653082999999999
1026	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3008	3011	79.92	682.92	93.96	690.8399999999999	0.96648537
1027	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3012	3025	97.56	682.92	160.56	692.64	0.9537394
1028	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3026	3035	164.51999999999998	683.28	209.88	690.8399999999999	0.96425629
1029	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3036	3039	213.48	682.92	230.04	690.8399999999999	0.96222031
1030	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3040	3043	233.64	682.92	247.67999999999998	690.8399999999999	0.96222031
1031	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3044	3052	251.64	682.92	289.44	692.64	0.96231201
1032	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3053	3058	293.4	682.92	317.88	690.8399999999999	0.96789131
1033	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3059	3061	321.47999999999996	682.92	329.76	690.8399999999999	0.9678022
1034	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3062	3065	333	682.92	347.03999999999996	690.8399999999999	0.9669714399999999
1035	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3066	3072	351	682.92	377.28	690.8399999999999	0.9633725
1036	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3073	3079	51.12	696.9599999999999	84.24	704.88	0.96083862
1037	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3080	3083	87.47999999999999	696.9599999999999	101.52	704.88	0.93224091
1038	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3084	3094	105.11999999999999	696.9599999999999	150.84	704.88	0.9246195199999999
1039	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3095	3105	155.16	696.9599999999999	207	706.68	0.9581543
1040	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3106	3109	210.95999999999998	696.9599999999999	227.51999999999998	704.88	0.96492157
1041	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3110	3116	231.48	696.9599999999999	260.28	704.88	0.96765358
1042	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3117	3125	264.24	696.9599999999999	303.12	704.88	0.9643664599999999
1043	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3126	3132	306.71999999999997	697.3199999999999	334.08	704.88	0.9637429799999999
1044	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3133	3136	51.12	711	68.39999999999999	718.92	0.9622338899999999
1045	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3137	3140	72.72	710.64	95.03999999999999	718.92	0.9626516700000001
1046	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3141	3143	99	712.8	109.44	718.92	0.96494232
1047	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3144	3147	113.03999999999999	711	127.44	718.92	0.94997673
1048	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3148	3157	131.04	711	172.79999999999998	720.72	0.96517189
1049	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3158	3166	176.76	711	210.95999999999998	720.72	0.96453667
1050	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3167	3170	214.56	711	231.12	718.92	0.96198708
1051	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3171	3178	234.72	712.8	275.03999999999996	720.72	0.9607958999999999
1052	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3179	3188	278.64	711	320.76	718.92	0.9648597
1053	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3189	3196	324.71999999999997	711	355.32	718.92	0.96764015
1054	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3197	3201	358.91999999999996	711	376.56	718.92	0.9684800699999999
1055	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3202	3205	380.52	711	394.56	718.92	0.96372055
1056	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3206	3212	398.15999999999997	712.8	429.12	718.92	0.96915779
1057	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3213	3218	432.71999999999997	712.8	456.47999999999996	718.92	0.96479156
1058	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3219	3227	50.4	725.04	87.47999999999999	732.9599999999999	0.9670565000000001
1059	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3228	3231	91.08	725.04	105.11999999999999	732.9599999999999	0.96915352
1060	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3232	3236	108.72	724.68	136.79999999999998	732.9599999999999	0.95239571
1061	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3237	3243	140.04	725.04	160.2	732.9599999999999	0.9414670599999999
1062	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3244	3253	164.16	725.04	199.79999999999998	734.76	0.9650956700000001
1063	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3254	3257	203.76	725.04	219.95999999999998	732.9599999999999	0.96698677
1064	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3258	3266	223.92	725.04	269.28	732.9599999999999	0.96731834
1065	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3267	3270	273.24	725.04	282.59999999999997	732.9599999999999	0.9696977200000001
1066	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3271	3277	286.56	726.8399999999999	317.15999999999997	732.9599999999999	0.9655879199999999
1067	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3278	3281	320.76	725.04	337.32	732.9599999999999	0.96474968
1068	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3282	3290	340.91999999999996	725.04	376.2	732.9599999999999	0.96908211
1069	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3291	3299	380.15999999999997	725.04	412.56	734.76	0.9666992999999999
1070	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3300	3306	51.12	739.0799999999999	83.16	747	0.96541634
1071	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3307	3310	87.11999999999999	740.88	103.32	748.8	0.9575915500000001
1072	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3311	3322	106.92	739.0799999999999	157.32	747	0.96910362
1073	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3323	3327	160.92	739.0799999999999	178.92	747	0.9679042800000001
1074	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3328	3332	183.23999999999998	740.88	202.67999999999998	747	0.96987312
1075	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3333	3342	206.28	739.0799999999999	241.2	748.8	0.96512253
1076	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3343	3353	245.16	739.0799999999999	295.56	748.8	0.96394753
1077	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3354	3357	299.52	739.0799999999999	316.08	747	0.9639238
1078	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3358	3365	320.4	740.88	353.88	747	0.9676257300000001
1079	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3366	3368	50.4	753.12	57.96	761.04	0.96753242
1080	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3369	3379	62.64	753.12	110.52	761.04	0.9626491500000001
1081	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3380	3383	50.4	766.8	61.199999999999996	774.36	0.9672197
1082	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3384	3390	65.16	768.6	98.28	775.8	0.9628507999999999
1083	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3391	3404	102.6	766.8	153.72	775.8	0.96932777
1084	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3405	3415	158.04	766.8	200.88	775.8	0.96502327
1085	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3416	3428	205.2	766.8	251.64	775.8	0.96582458
1086	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3429	3435	255.6	766.8	283.32	775.8	0.96202606
1087	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3436	3439	287.28	766.8	303.84	774.72	0.9651789100000001
1088	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3440	3446	307.8	767.16	337.68	774.72	0.96515991
1089	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3447	3449	342	766.8	348.84	774.36	0.96487679
1090	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3450	3454	352.44	766.8	368.28	774.72	0.96487679
1091	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3455	3463	371.88	766.8	417.24	774.72	0.9635771200000001
1092	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3464	3467	421.2	768.6	435.24	774.72	0.9635771200000001
1093	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3468	3477	438.84	766.8	473.76	774.72	0.9677667200000001
1094	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3478	3481	477.71999999999997	766.8	494.28	774.72	0.96612968
1095	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3482	3489	497.88	766.8	532.0799999999999	774.72	0.96792389
1096	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3490	3496	50.4	780.8399999999999	76.67999999999999	790.56	0.9654788999999999
1097	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3497	3500	79.92	780.8399999999999	91.8	788.76	0.96688385
1098	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3501	3509	95.39999999999999	780.8399999999999	134.28	788.76	0.96761375
1099	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3510	3517	137.51999999999998	780.8399999999999	167.76	790.56	0.96414886
1100	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3518	3521	171.72	780.8399999999999	188.28	788.76	0.9697467000000001
1101	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3522	3536	192.23999999999998	780.8399999999999	260.28	788.76	0.9592751300000001
1102	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3537	3541	264.59999999999997	780.8399999999999	283.68	788.76	0.96794609
1103	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3542	3544	287.64	780.8399999999999	294.12	788.76	0.96979698
1104	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3545	3548	298.08	781.1999999999999	311.76	788.76	0.9683100899999999
1105	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3549	3550	315.36	782.64	320.76	788.76	0.96690094
1106	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3551	3555	324.36	780.8399999999999	340.56	788.76	0.96516167
1107	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3556	3561	345.24	780.8399999999999	364.32	788.76	0.96853699
1108	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3562	3573	368.28	780.8399999999999	419.4	788.76	0.9663700900000001
1109	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3574	3580	423.71999999999997	780.8399999999999	453.96	790.56	0.9676001700000001
1110	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3581	3587	458.28	780.8399999999999	483.47999999999996	790.56	0.96835167
1111	2c228ed0-a6b6-4316-a417-b48052ebc136	1	3588	3594	487.79999999999995	780.8399999999999	514.0799999999999	790.56	0.96944542
1112	2c228ed0-a6b6-4316-a417-b48052ebc136	2	3596	3603	50.76	52.919999999999995	81.72	61.919999999999995	0.9636645500000001
1113	2c228ed0-a6b6-4316-a417-b48052ebc136	2	3604	3609	86.39999999999999	52.919999999999995	107.28	62.64	0.9637745700000001
1114	2c228ed0-a6b6-4316-a417-b48052ebc136	2	3610	3618	111.24	52.919999999999995	146.51999999999998	62.64	0.96487862
1115	2c228ed0-a6b6-4316-a417-b48052ebc136	2	3619	3621	150.84	54.72	159.48	60.839999999999996	0.96487862
1116	2c228ed0-a6b6-4316-a417-b48052ebc136	2	3622	3633	163.07999999999998	52.919999999999995	213.12	62.64	0.95780029
1117	2c228ed0-a6b6-4316-a417-b48052ebc136	2	3634	3643	216.72	52.919999999999995	264.59999999999997	60.839999999999996	0.96548637
1842	b00752b8-b2bc-407d-84a1-2752de7c3487	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
1843	b00752b8-b2bc-407d-84a1-2752de7c3487	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
1844	b00752b8-b2bc-407d-84a1-2752de7c3487	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
1845	b00752b8-b2bc-407d-84a1-2752de7c3487	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
1846	b00752b8-b2bc-407d-84a1-2752de7c3487	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
1847	b00752b8-b2bc-407d-84a1-2752de7c3487	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
1848	b00752b8-b2bc-407d-84a1-2752de7c3487	0	29	34	56.879999999999995	69.84	86.03999999999999	80.28	0.96264107
1849	b00752b8-b2bc-407d-84a1-2752de7c3487	0	35	46	91.08	69.84	166.32	80.28	0.96165924
1118	892a22f5-d3a2-44f9-bc4a-116192a82040	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
1119	892a22f5-d3a2-44f9-bc4a-116192a82040	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
1120	892a22f5-d3a2-44f9-bc4a-116192a82040	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
1121	892a22f5-d3a2-44f9-bc4a-116192a82040	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
1122	892a22f5-d3a2-44f9-bc4a-116192a82040	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
1123	892a22f5-d3a2-44f9-bc4a-116192a82040	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
1124	892a22f5-d3a2-44f9-bc4a-116192a82040	0	29	34	56.879999999999995	69.84	86.03999999999999	80.28	0.96264107
1125	892a22f5-d3a2-44f9-bc4a-116192a82040	0	35	46	91.08	69.84	166.32	80.28	0.96165924
1126	892a22f5-d3a2-44f9-bc4a-116192a82040	0	47	53	172.44	69.84	215.64	83.16	0.9648503900000001
1127	892a22f5-d3a2-44f9-bc4a-116192a82040	0	54	60	56.879999999999995	90.72	87.84	98.28	0.96541046
1128	892a22f5-d3a2-44f9-bc4a-116192a82040	0	61	67	91.8	90.72	117.72	98.28	0.96953079
1129	892a22f5-d3a2-44f9-bc4a-116192a82040	0	68	75	121.32	90.36	151.56	98.28	0.96693954
1130	892a22f5-d3a2-44f9-bc4a-116192a82040	0	76	86	56.879999999999995	108.72	104.03999999999999	116.28	0.93298798
1131	892a22f5-d3a2-44f9-bc4a-116192a82040	0	87	104	108.36	108.72	204.12	116.28	0.9077661899999999
1132	892a22f5-d3a2-44f9-bc4a-116192a82040	0	105	109	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.96887497
1133	892a22f5-d3a2-44f9-bc4a-116192a82040	0	110	112	80.28	136.44	90.36	144.35999999999999	0.9674215700000001
1134	892a22f5-d3a2-44f9-bc4a-116192a82040	0	113	122	94.32	136.79999999999998	130.32	144.35999999999999	0.9661391399999999
1135	892a22f5-d3a2-44f9-bc4a-116192a82040	0	123	125	133.92	136.79999999999998	144.35999999999999	144.35999999999999	0.9574592599999999
1136	892a22f5-d3a2-44f9-bc4a-116192a82040	0	126	134	148.68	136.79999999999998	193.68	144.35999999999999	0.9574592599999999
1137	892a22f5-d3a2-44f9-bc4a-116192a82040	0	135	139	196.92	136.79999999999998	218.51999999999998	144.35999999999999	0.96676071
1138	892a22f5-d3a2-44f9-bc4a-116192a82040	0	140	144	56.879999999999995	154.79999999999998	76.67999999999999	162.35999999999999	0.9696424100000001
1139	892a22f5-d3a2-44f9-bc4a-116192a82040	0	145	147	80.28	154.44	90.36	162.35999999999999	0.9664515699999999
1140	892a22f5-d3a2-44f9-bc4a-116192a82040	0	148	155	94.32	154.79999999999998	125.28	164.16	0.96357742
1141	892a22f5-d3a2-44f9-bc4a-116192a82040	0	156	158	129.24	154.79999999999998	139.32	162.35999999999999	0.9685437
1142	892a22f5-d3a2-44f9-bc4a-116192a82040	0	159	167	143.64	154.79999999999998	188.64	162.35999999999999	0.9637889900000001
1143	892a22f5-d3a2-44f9-bc4a-116192a82040	0	168	172	191.88	154.79999999999998	213.48	162.35999999999999	0.96491028
1144	892a22f5-d3a2-44f9-bc4a-116192a82040	0	173	184	56.519999999999996	172.44	111.96	182.16	0.96027039
1145	892a22f5-d3a2-44f9-bc4a-116192a82040	0	185	190	115.56	172.79999999999998	143.64	180.35999999999999	0.9666735799999999
1146	892a22f5-d3a2-44f9-bc4a-116192a82040	0	191	197	147.96	172.79999999999998	183.6	180.35999999999999	0.93264053
1147	892a22f5-d3a2-44f9-bc4a-116192a82040	0	198	203	187.56	172.44	218.51999999999998	180.35999999999999	0.91095169
1148	892a22f5-d3a2-44f9-bc4a-116192a82040	0	204	215	56.519999999999996	190.44	111.96	200.16	0.9663922100000001
1149	892a22f5-d3a2-44f9-bc4a-116192a82040	0	216	224	115.19999999999999	190.79999999999998	153.72	198.35999999999999	0.96656799
1150	892a22f5-d3a2-44f9-bc4a-116192a82040	0	225	227	158.04	190.79999999999998	167.76	198	0.9696717800000001
1151	892a22f5-d3a2-44f9-bc4a-116192a82040	0	228	232	171.72	190.79999999999998	196.92	198.35999999999999	0.9559233899999999
1152	892a22f5-d3a2-44f9-bc4a-116192a82040	0	233	238	201.23999999999998	190.79999999999998	224.64	199.44	0.9559233899999999
1153	892a22f5-d3a2-44f9-bc4a-116192a82040	0	239	245	228.95999999999998	190.79999999999998	260.28	198.35999999999999	0.9606649
1154	892a22f5-d3a2-44f9-bc4a-116192a82040	0	246	257	56.519999999999996	208.44	111.96	218.16	0.96503922
1155	892a22f5-d3a2-44f9-bc4a-116192a82040	0	258	264	115.56	208.79999999999998	145.79999999999998	216.35999999999999	0.96005249
1156	892a22f5-d3a2-44f9-bc4a-116192a82040	0	265	275	149.76	208.79999999999998	203.04	216.35999999999999	0.9666091900000001
1157	892a22f5-d3a2-44f9-bc4a-116192a82040	0	276	283	56.519999999999996	226.44	85.32	234.35999999999999	0.9661953699999999
1158	892a22f5-d3a2-44f9-bc4a-116192a82040	0	284	289	88.92	226.79999999999998	117	234.35999999999999	0.96675568
1159	892a22f5-d3a2-44f9-bc4a-116192a82040	0	290	295	121.32	226.79999999999998	148.68	234.35999999999999	0.96572327
1160	892a22f5-d3a2-44f9-bc4a-116192a82040	0	296	304	152.28	226.79999999999998	186.84	234.35999999999999	0.96881516
1161	892a22f5-d3a2-44f9-bc4a-116192a82040	0	305	307	56.519999999999996	254.51999999999998	68.75999999999999	262.44	0.9623597700000001
1162	892a22f5-d3a2-44f9-bc4a-116192a82040	0	308	311	72.36	254.88	85.67999999999999	262.44	0.96590294
1163	892a22f5-d3a2-44f9-bc4a-116192a82040	0	312	319	89.28	254.88	123.11999999999999	264.24	0.96898094
1164	892a22f5-d3a2-44f9-bc4a-116192a82040	0	320	322	126.72	254.88	134.64	262.44	0.96823425
1165	892a22f5-d3a2-44f9-bc4a-116192a82040	0	323	325	137.88	254.88	148.32	262.44	0.9675142700000001
1166	892a22f5-d3a2-44f9-bc4a-116192a82040	0	326	334	152.28	254.88	197.64	262.44	0.96222176
1167	892a22f5-d3a2-44f9-bc4a-116192a82040	0	335	339	200.88	254.88	222.48	262.44	0.96148254
1168	892a22f5-d3a2-44f9-bc4a-116192a82040	0	340	343	225.72	254.88	239.04	262.44	0.9645435299999999
1169	892a22f5-d3a2-44f9-bc4a-116192a82040	0	344	355	242.64	254.88	295.92	264.24	0.96211372
1170	892a22f5-d3a2-44f9-bc4a-116192a82040	0	356	359	299.15999999999997	256.68	316.44	262.44	0.96893478
1171	892a22f5-d3a2-44f9-bc4a-116192a82040	0	360	366	320.03999999999996	254.88	348.12	264.24	0.96445114
1172	892a22f5-d3a2-44f9-bc4a-116192a82040	0	367	377	352.08	254.88	399.59999999999997	264.24	0.96378448
1173	892a22f5-d3a2-44f9-bc4a-116192a82040	0	378	380	403.2	255.23999999999998	411.12	262.44	0.96418213
1174	892a22f5-d3a2-44f9-bc4a-116192a82040	0	381	384	414	254.88	427.32	262.44	0.96418213
1175	892a22f5-d3a2-44f9-bc4a-116192a82040	0	385	389	431.28	254.88	443.88	262.08	0.96153229
1176	892a22f5-d3a2-44f9-bc4a-116192a82040	0	390	394	56.879999999999995	272.88	79.2	280.44	0.96783028
1177	892a22f5-d3a2-44f9-bc4a-116192a82040	0	395	401	83.16	272.88	113.03999999999999	280.44	0.96128601
1178	892a22f5-d3a2-44f9-bc4a-116192a82040	0	402	406	116.28	272.88	139.32	280.44	0.96811737
1179	892a22f5-d3a2-44f9-bc4a-116192a82040	0	407	408	143.28	274.68	147.96	280.44	0.9637957
1180	892a22f5-d3a2-44f9-bc4a-116192a82040	0	409	412	151.56	274.68	169.92	280.44	0.95624779
1181	892a22f5-d3a2-44f9-bc4a-116192a82040	0	413	419	173.88	272.88	205.56	282.24	0.96742577
1182	892a22f5-d3a2-44f9-bc4a-116192a82040	0	420	427	209.16	272.88	240.84	282.24	0.96538048
1183	892a22f5-d3a2-44f9-bc4a-116192a82040	0	428	431	244.44	272.88	259.2	280.08	0.9643875900000001
1184	892a22f5-d3a2-44f9-bc4a-116192a82040	0	432	435	263.15999999999997	272.88	279	280.44	0.9681646
1185	892a22f5-d3a2-44f9-bc4a-116192a82040	0	436	440	282.24	272.88	300.96	280.44	0.96783867
1186	892a22f5-d3a2-44f9-bc4a-116192a82040	0	441	444	304.56	272.88	316.44	280.44	0.9649642199999999
1187	892a22f5-d3a2-44f9-bc4a-116192a82040	0	445	451	320.03999999999996	272.88	348.47999999999996	280.44	0.96866867
1188	892a22f5-d3a2-44f9-bc4a-116192a82040	0	452	457	352.08	272.88	379.08	282.24	0.96347427
1189	892a22f5-d3a2-44f9-bc4a-116192a82040	0	458	462	382.32	272.88	401.76	280.44	0.96347427
1190	892a22f5-d3a2-44f9-bc4a-116192a82040	0	463	466	405.71999999999997	272.88	417.24	280.44	0.964104
1191	892a22f5-d3a2-44f9-bc4a-116192a82040	0	467	472	421.2	272.88	439.2	280.44	0.964104
1192	892a22f5-d3a2-44f9-bc4a-116192a82040	0	473	480	56.519999999999996	290.88	87.47999999999999	300.24	0.96543976
1193	892a22f5-d3a2-44f9-bc4a-116192a82040	0	481	484	56.16	308.88	72.72	316.44	0.96684067
1194	892a22f5-d3a2-44f9-bc4a-116192a82040	0	485	496	76.32	308.88	129.6	318.24	0.96419113
1195	892a22f5-d3a2-44f9-bc4a-116192a82040	0	497	503	133.2	308.88	159.48	316.44	0.96777
1196	892a22f5-d3a2-44f9-bc4a-116192a82040	0	504	506	163.07999999999998	310.68	173.16	316.44	0.9628095999999999
1197	892a22f5-d3a2-44f9-bc4a-116192a82040	0	507	512	177.12	308.88	200.88	316.44	0.96772568
1198	892a22f5-d3a2-44f9-bc4a-116192a82040	0	513	516	204.84	308.88	220.32	316.44	0.95973137
1199	892a22f5-d3a2-44f9-bc4a-116192a82040	0	517	520	223.92	309.24	239.04	316.44	0.95973137
1200	892a22f5-d3a2-44f9-bc4a-116192a82040	0	521	532	242.64	308.88	299.15999999999997	318.24	0.96246834
1201	892a22f5-d3a2-44f9-bc4a-116192a82040	0	533	536	302.76	310.68	316.08	316.44	0.95789162
1202	892a22f5-d3a2-44f9-bc4a-116192a82040	0	537	542	320.03999999999996	308.88	339.12	316.44	0.96202576
1203	892a22f5-d3a2-44f9-bc4a-116192a82040	0	543	546	342.36	308.88	355.68	316.44	0.9678324100000001
1204	892a22f5-d3a2-44f9-bc4a-116192a82040	0	547	551	359.64	310.68	380.15999999999997	317.52	0.96463074
1205	892a22f5-d3a2-44f9-bc4a-116192a82040	0	552	555	384.12	308.88	401.76	316.44	0.9661087
1206	892a22f5-d3a2-44f9-bc4a-116192a82040	0	556	563	405.35999999999996	308.88	442.08	318.24	0.96602165
1207	892a22f5-d3a2-44f9-bc4a-116192a82040	0	564	566	56.16	328.68	66.6	334.44	0.9414852100000001
1208	892a22f5-d3a2-44f9-bc4a-116192a82040	0	567	568	68.75999999999999	325.44	72	338.4	0.9414852100000001
1209	892a22f5-d3a2-44f9-bc4a-116192a82040	0	569	574	78.84	326.88	101.52	334.44	0.95029884
1210	892a22f5-d3a2-44f9-bc4a-116192a82040	0	575	583	104.75999999999999	327.24	138.96	334.44	0.9700367
1211	892a22f5-d3a2-44f9-bc4a-116192a82040	0	584	587	56.16	344.88	72.72	352.44	0.95167122
1212	892a22f5-d3a2-44f9-bc4a-116192a82040	0	588	593	76.32	344.88	103.32	354.24	0.95167122
1213	892a22f5-d3a2-44f9-bc4a-116192a82040	0	594	596	107.28	344.88	113.39999999999999	352.44	0.9657280699999999
1214	892a22f5-d3a2-44f9-bc4a-116192a82040	0	597	598	117	346.68	122.03999999999999	352.44	0.96879425
1215	892a22f5-d3a2-44f9-bc4a-116192a82040	0	599	604	125.28	344.88	148.32	352.44	0.96313698
1216	892a22f5-d3a2-44f9-bc4a-116192a82040	0	605	609	151.92	344.88	174.23999999999998	352.44	0.90900894
1217	892a22f5-d3a2-44f9-bc4a-116192a82040	0	610	612	177.48	344.88	189	352.08	0.90900894
1218	892a22f5-d3a2-44f9-bc4a-116192a82040	0	613	618	192.23999999999998	344.88	216	352.44	0.96411041
1219	892a22f5-d3a2-44f9-bc4a-116192a82040	0	619	624	219.95999999999998	344.88	244.07999999999998	352.44	0.9650550099999999
1220	892a22f5-d3a2-44f9-bc4a-116192a82040	0	625	633	247.67999999999998	344.88	285.12	354.24	0.96022644
1221	892a22f5-d3a2-44f9-bc4a-116192a82040	0	634	642	288.36	344.88	329.03999999999996	352.44	0.96215118
1222	892a22f5-d3a2-44f9-bc4a-116192a82040	0	643	650	333	346.68	364.68	354.24	0.9642328600000001
1223	892a22f5-d3a2-44f9-bc4a-116192a82040	0	651	654	368.64	344.88	385.2	352.44	0.96988861
1224	892a22f5-d3a2-44f9-bc4a-116192a82040	0	655	666	388.8	344.88	442.08	354.24	0.96301338
1225	892a22f5-d3a2-44f9-bc4a-116192a82040	0	667	672	56.519999999999996	362.88	69.84	370.44	0.95001259
1226	892a22f5-d3a2-44f9-bc4a-116192a82040	0	673	676	73.8	362.88	88.92	370.44	0.9541437500000001
1227	892a22f5-d3a2-44f9-bc4a-116192a82040	0	677	680	92.88	362.88	101.88	370.44	0.95858429
1228	892a22f5-d3a2-44f9-bc4a-116192a82040	0	681	684	105.47999999999999	362.88	120.6	370.44	0.96403183
1229	892a22f5-d3a2-44f9-bc4a-116192a82040	0	685	688	124.19999999999999	362.88	140.04	370.44	0.96403183
1230	892a22f5-d3a2-44f9-bc4a-116192a82040	0	689	694	143.64	362.88	157.32	370.44	0.92000641
1231	892a22f5-d3a2-44f9-bc4a-116192a82040	0	695	697	56.16	380.88	67.67999999999999	388.08	0.9651912699999999
1232	892a22f5-d3a2-44f9-bc4a-116192a82040	0	698	705	71.28	380.88	103.32	388.44	0.96255402
1233	892a22f5-d3a2-44f9-bc4a-116192a82040	0	706	711	107.28	380.88	132.12	388.44	0.93091927
1234	892a22f5-d3a2-44f9-bc4a-116192a82040	0	712	715	135.72	380.52	155.16	388.44	0.9071126599999999
1235	892a22f5-d3a2-44f9-bc4a-116192a82040	0	716	719	158.4	380.88	174.6	388.44	0.96074829
1236	892a22f5-d3a2-44f9-bc4a-116192a82040	0	720	722	178.2	380.88	184.68	388.44	0.96068649
1237	892a22f5-d3a2-44f9-bc4a-116192a82040	0	723	731	188.28	380.88	221.76	390.24	0.96068649
1238	892a22f5-d3a2-44f9-bc4a-116192a82040	0	732	740	56.16	779.04	102.6	786.24	0.9327645099999999
1239	892a22f5-d3a2-44f9-bc4a-116192a82040	0	741	742	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
1240	892a22f5-d3a2-44f9-bc4a-116192a82040	0	743	746	111.6	779.04	129.96	786.24	0.9563408699999999
1241	892a22f5-d3a2-44f9-bc4a-116192a82040	0	747	748	132.84	779.4	138.6	785.88	0.9696981800000001
1242	892a22f5-d3a2-44f9-bc4a-116192a82040	0	749	753	142.2	779.4	165.96	785.88	0.96528801
1243	892a22f5-d3a2-44f9-bc4a-116192a82040	0	754	760	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
1319	f21c1fca-97e7-4481-8117-b3e9b4911467	0	408	413	260.64	254.88	284.4	262.44	0.96935768
1320	f21c1fca-97e7-4481-8117-b3e9b4911467	0	414	417	288	254.88	301.32	262.44	0.9700829299999999
1321	f21c1fca-97e7-4481-8117-b3e9b4911467	0	418	422	304.92	254.88	319.68	262.44	0.96236931
1322	f21c1fca-97e7-4481-8117-b3e9b4911467	0	423	427	322.92	254.88	339.84	262.44	0.96236931
1323	f21c1fca-97e7-4481-8117-b3e9b4911467	0	428	434	343.08	254.88	365.76	264.24	0.96480812
1324	f21c1fca-97e7-4481-8117-b3e9b4911467	0	435	437	369.36	254.88	377.28	262.44	0.96999268
1325	f21c1fca-97e7-4481-8117-b3e9b4911467	0	438	441	380.15999999999997	254.88	393.47999999999996	262.44	0.96840836
1326	f21c1fca-97e7-4481-8117-b3e9b4911467	0	442	451	56.519999999999996	272.88	95.39999999999999	280.44	0.86637627
1327	f21c1fca-97e7-4481-8117-b3e9b4911467	0	452	459	99	272.88	134.28	281.52	0.96670135
1328	f21c1fca-97e7-4481-8117-b3e9b4911467	0	460	465	138.24	272.88	162	280.08	0.96474312
1329	f21c1fca-97e7-4481-8117-b3e9b4911467	0	466	469	56.519999999999996	290.52	73.44	298.44	0.96804703
1330	f21c1fca-97e7-4481-8117-b3e9b4911467	0	470	474	77.03999999999999	292.68	96.84	300.24	0.9656353
1331	f21c1fca-97e7-4481-8117-b3e9b4911467	0	475	478	100.44	290.88	115.56	298.44	0.9601255000000001
1332	f21c1fca-97e7-4481-8117-b3e9b4911467	0	479	482	119.16	292.68	134.28	298.44	0.9601255000000001
1333	f21c1fca-97e7-4481-8117-b3e9b4911467	0	483	492	138.24	290.88	180.72	300.24	0.96871384
1334	f21c1fca-97e7-4481-8117-b3e9b4911467	0	493	496	183.95999999999998	290.88	197.28	298.44	0.96427109
1335	f21c1fca-97e7-4481-8117-b3e9b4911467	0	497	500	201.23999999999998	292.68	219.23999999999998	298.44	0.9621345499999999
1336	f21c1fca-97e7-4481-8117-b3e9b4911467	0	501	503	223.2	290.88	227.51999999999998	298.08	0.94893356
1337	f21c1fca-97e7-4481-8117-b3e9b4911467	0	504	507	231.12	290.88	246.23999999999998	298.44	0.96191299
1338	f21c1fca-97e7-4481-8117-b3e9b4911467	0	508	512	249.84	292.68	270	298.44	0.96807396
1339	f21c1fca-97e7-4481-8117-b3e9b4911467	0	513	516	273.96	290.88	288.71999999999997	298.08	0.9612134600000001
1340	f21c1fca-97e7-4481-8117-b3e9b4911467	0	517	523	292.68	290.88	318.59999999999997	300.24	0.9612134600000001
1341	f21c1fca-97e7-4481-8117-b3e9b4911467	0	524	532	56.16	779.04	102.6	786.24	0.9258525799999999
1342	f21c1fca-97e7-4481-8117-b3e9b4911467	0	533	534	105.83999999999999	782.64	108.36	784.0799999999999	0.9258525799999999
1244	f21c1fca-97e7-4481-8117-b3e9b4911467	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9252815200000001
1245	f21c1fca-97e7-4481-8117-b3e9b4911467	0	9	10	116.64	52.199999999999996	119.88	54	0.90853508
1246	f21c1fca-97e7-4481-8117-b3e9b4911467	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.9604008500000001
1247	f21c1fca-97e7-4481-8117-b3e9b4911467	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9516628300000001
1248	f21c1fca-97e7-4481-8117-b3e9b4911467	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9493257900000001
1249	f21c1fca-97e7-4481-8117-b3e9b4911467	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.95979477
1250	f21c1fca-97e7-4481-8117-b3e9b4911467	0	29	36	56.16	69.84	109.08	80.28	0.96286804
1251	f21c1fca-97e7-4481-8117-b3e9b4911467	0	37	46	114.11999999999999	69.48	180.72	80.28	0.9604980500000001
1252	f21c1fca-97e7-4481-8117-b3e9b4911467	0	47	53	56.879999999999995	90.72	87.84	98.28	0.95996559
1253	f21c1fca-97e7-4481-8117-b3e9b4911467	0	54	60	91.8	90.72	117.72	98.28	0.95996559
1254	f21c1fca-97e7-4481-8117-b3e9b4911467	0	61	68	121.32	90.36	151.56	98.28	0.9638355300000001
1255	f21c1fca-97e7-4481-8117-b3e9b4911467	0	69	79	56.879999999999995	108.72	104.03999999999999	116.28	0.92760818
1256	f21c1fca-97e7-4481-8117-b3e9b4911467	0	80	97	108.36	108.72	204.12	116.28	0.91034798
1257	f21c1fca-97e7-4481-8117-b3e9b4911467	0	98	102	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.96234871
1258	f21c1fca-97e7-4481-8117-b3e9b4911467	0	103	105	80.28	136.44	90.36	144.35999999999999	0.96234871
1259	f21c1fca-97e7-4481-8117-b3e9b4911467	0	106	115	94.32	136.79999999999998	130.32	144.35999999999999	0.96594757
1260	f21c1fca-97e7-4481-8117-b3e9b4911467	0	116	118	133.92	136.79999999999998	144.35999999999999	144.35999999999999	0.9659686999999999
1261	f21c1fca-97e7-4481-8117-b3e9b4911467	0	119	127	148.68	136.79999999999998	193.68	144.35999999999999	0.9660984
1262	f21c1fca-97e7-4481-8117-b3e9b4911467	0	128	132	196.92	136.79999999999998	218.51999999999998	144.35999999999999	0.96480125
1263	f21c1fca-97e7-4481-8117-b3e9b4911467	0	133	140	56.16	154.79999999999998	91.08	162.35999999999999	0.9681208800000001
1264	f21c1fca-97e7-4481-8117-b3e9b4911467	0	141	146	95.03999999999999	154.79999999999998	123.11999999999999	162.35999999999999	0.9588678
1265	f21c1fca-97e7-4481-8117-b3e9b4911467	0	147	154	127.08	154.44	159.12	162.35999999999999	0.92831131
1266	f21c1fca-97e7-4481-8117-b3e9b4911467	0	155	160	162.35999999999999	154.79999999999998	192.95999999999998	162.35999999999999	0.9281916800000001
1267	f21c1fca-97e7-4481-8117-b3e9b4911467	0	161	168	56.519999999999996	172.44	85.32	180.35999999999999	0.9611042000000001
1268	f21c1fca-97e7-4481-8117-b3e9b4911467	0	169	174	88.92	172.79999999999998	117	180.35999999999999	0.96543144
1269	f21c1fca-97e7-4481-8117-b3e9b4911467	0	175	180	121.32	172.79999999999998	148.68	180.35999999999999	0.9650402800000001
1270	f21c1fca-97e7-4481-8117-b3e9b4911467	0	181	189	152.28	172.79999999999998	186.84	180.35999999999999	0.9645938900000001
1271	f21c1fca-97e7-4481-8117-b3e9b4911467	0	190	193	56.16	200.88	72.72	208.44	0.9680911299999999
1272	f21c1fca-97e7-4481-8117-b3e9b4911467	0	194	201	75.96	200.88	109.08	208.44	0.96689323
1273	f21c1fca-97e7-4481-8117-b3e9b4911467	0	202	206	112.67999999999999	202.67999999999998	131.04	208.44	0.95583527
1274	f21c1fca-97e7-4481-8117-b3e9b4911467	0	207	208	132.12	199.44	136.44	211.67999999999998	0.9691226199999999
1275	f21c1fca-97e7-4481-8117-b3e9b4911467	0	209	212	142.92	201.23999999999998	156.23999999999998	208.44	0.9691226199999999
1276	f21c1fca-97e7-4481-8117-b3e9b4911467	0	213	218	159.84	200.88	176.4	208.44	0.9680217
1277	f21c1fca-97e7-4481-8117-b3e9b4911467	0	219	221	180.35999999999999	201.23999999999998	188.28	208.44	0.9695598599999999
1278	f21c1fca-97e7-4481-8117-b3e9b4911467	0	222	225	191.16	200.88	204.48	208.44	0.9683829500000001
1279	f21c1fca-97e7-4481-8117-b3e9b4911467	0	226	230	208.07999999999998	201.23999999999998	226.79999999999998	210.23999999999998	0.96402946
1280	f21c1fca-97e7-4481-8117-b3e9b4911467	0	231	233	230.39999999999998	200.88	238.32	208.44	0.96695366
1281	f21c1fca-97e7-4481-8117-b3e9b4911467	0	234	237	241.2	200.88	254.51999999999998	208.44	0.96413956
1282	f21c1fca-97e7-4481-8117-b3e9b4911467	0	238	242	258.48	200.88	271.08	208.07999999999998	0.9619342000000001
1283	f21c1fca-97e7-4481-8117-b3e9b4911467	0	243	247	275.4	200.88	297.71999999999997	208.44	0.9670166
1284	f21c1fca-97e7-4481-8117-b3e9b4911467	0	248	255	301.68	200.88	333.71999999999997	208.44	0.96449341
1285	f21c1fca-97e7-4481-8117-b3e9b4911467	0	256	258	56.16	218.88	65.16	226.44	0.95789665
1286	f21c1fca-97e7-4481-8117-b3e9b4911467	0	259	264	68.75999999999999	218.88	93.24	226.44	0.95789665
1287	f21c1fca-97e7-4481-8117-b3e9b4911467	0	265	270	96.47999999999999	220.67999999999998	122.03999999999999	226.44	0.9642627699999999
1288	f21c1fca-97e7-4481-8117-b3e9b4911467	0	271	273	126	218.88	132.48	226.07999999999998	0.96575188
1289	f21c1fca-97e7-4481-8117-b3e9b4911467	0	274	277	136.07999999999998	218.88	149.4	226.44	0.961185
1290	f21c1fca-97e7-4481-8117-b3e9b4911467	0	278	285	153	218.88	186.84	228.23999999999998	0.96735786
1291	f21c1fca-97e7-4481-8117-b3e9b4911467	0	286	289	190.79999999999998	218.88	206.28	226.44	0.9650548600000001
1292	f21c1fca-97e7-4481-8117-b3e9b4911467	0	290	293	209.88	220.67999999999998	226.79999999999998	226.44	0.96356926
1293	f21c1fca-97e7-4481-8117-b3e9b4911467	0	294	295	230.39999999999998	220.67999999999998	235.44	226.44	0.95155457
1294	f21c1fca-97e7-4481-8117-b3e9b4911467	0	296	299	239.04	220.67999999999998	257.03999999999996	226.44	0.9410161600000001
1295	f21c1fca-97e7-4481-8117-b3e9b4911467	0	300	302	261.36	218.88	267.84	226.07999999999998	0.9388784800000001
1296	f21c1fca-97e7-4481-8117-b3e9b4911467	0	303	304	269.64	217.44	273.24	230.04	0.9388784800000001
1297	f21c1fca-97e7-4481-8117-b3e9b4911467	0	305	309	280.08	218.88	298.08	226.44	0.95529152
1298	f21c1fca-97e7-4481-8117-b3e9b4911467	0	310	315	301.68	218.88	319.68	226.44	0.96392281
1299	f21c1fca-97e7-4481-8117-b3e9b4911467	0	316	320	323.28	218.88	337.68	228.23999999999998	0.95574699
1300	f21c1fca-97e7-4481-8117-b3e9b4911467	0	321	322	341.64	220.67999999999998	346.32	226.44	0.95574699
1301	f21c1fca-97e7-4481-8117-b3e9b4911467	0	323	328	349.91999999999996	218.88	376.91999999999996	228.23999999999998	0.96229156
1302	f21c1fca-97e7-4481-8117-b3e9b4911467	0	329	333	380.15999999999997	218.88	399.24	226.44	0.96229156
1303	f21c1fca-97e7-4481-8117-b3e9b4911467	0	334	337	402.84	218.88	416.15999999999997	226.44	0.96236984
1304	f21c1fca-97e7-4481-8117-b3e9b4911467	0	338	344	56.519999999999996	236.88	85.32	246.23999999999998	0.9693028300000001
1305	f21c1fca-97e7-4481-8117-b3e9b4911467	0	345	347	88.56	236.88	96.47999999999999	244.44	0.96574875
1306	f21c1fca-97e7-4481-8117-b3e9b4911467	0	348	354	100.44	236.88	136.07999999999998	244.44	0.9328825399999999
1307	f21c1fca-97e7-4481-8117-b3e9b4911467	0	355	361	139.68	236.51999999999998	172.79999999999998	244.44	0.8818087800000001
1308	f21c1fca-97e7-4481-8117-b3e9b4911467	0	362	365	56.519999999999996	254.51999999999998	73.44	262.44	0.95881096
1309	f21c1fca-97e7-4481-8117-b3e9b4911467	0	366	369	77.03999999999999	256.68	90.36	262.44	0.95881096
1310	f21c1fca-97e7-4481-8117-b3e9b4911467	0	370	375	94.32	254.88	113.75999999999999	262.44	0.96569664
1311	f21c1fca-97e7-4481-8117-b3e9b4911467	0	376	379	117.36	254.88	132.12	262.08	0.96362846
1312	f21c1fca-97e7-4481-8117-b3e9b4911467	0	380	382	136.07999999999998	256.68	145.79999999999998	262.44	0.96362846
1313	f21c1fca-97e7-4481-8117-b3e9b4911467	0	383	386	149.04	254.88	160.2	262.44	0.96729065
1314	f21c1fca-97e7-4481-8117-b3e9b4911467	0	387	389	163.79999999999998	256.68	173.51999999999998	262.44	0.9692201199999999
1315	f21c1fca-97e7-4481-8117-b3e9b4911467	0	390	393	176.76	254.88	190.07999999999998	262.44	0.96392517
1316	f21c1fca-97e7-4481-8117-b3e9b4911467	0	394	398	194.04	254.88	214.2	262.44	0.96142715
1317	f21c1fca-97e7-4481-8117-b3e9b4911467	0	399	403	218.51999999999998	254.88	237.23999999999998	262.44	0.9686142
1318	f21c1fca-97e7-4481-8117-b3e9b4911467	0	404	407	240.84	254.88	256.68	262.44	0.96449646
1343	f21c1fca-97e7-4481-8117-b3e9b4911467	0	535	538	111.6	779.04	129.96	786.24	0.96327011
1344	f21c1fca-97e7-4481-8117-b3e9b4911467	0	539	540	132.84	779.4	138.6	785.88	0.9620755
1345	f21c1fca-97e7-4481-8117-b3e9b4911467	0	541	545	142.2	779.4	165.96	785.88	0.95779022
1346	f21c1fca-97e7-4481-8117-b3e9b4911467	0	546	552	169.2	779.04	207.35999999999999	786.24	0.96521881
1415	07683782-d97d-4c8f-930e-390d169ec3d5	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9252815200000001
1416	07683782-d97d-4c8f-930e-390d169ec3d5	0	9	10	116.64	52.199999999999996	119.88	54	0.90853508
1417	07683782-d97d-4c8f-930e-390d169ec3d5	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.9604008500000001
1418	07683782-d97d-4c8f-930e-390d169ec3d5	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9516628300000001
1419	07683782-d97d-4c8f-930e-390d169ec3d5	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9493257900000001
1420	07683782-d97d-4c8f-930e-390d169ec3d5	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.95979477
1421	07683782-d97d-4c8f-930e-390d169ec3d5	0	29	36	56.519999999999996	69.48	105.47999999999999	80.28	0.9590876
1422	07683782-d97d-4c8f-930e-390d169ec3d5	0	37	41	110.52	69.84	149.76	80.28	0.9658281700000001
1423	07683782-d97d-4c8f-930e-390d169ec3d5	0	42	48	56.879999999999995	90.72	87.84	98.28	0.95996559
1424	07683782-d97d-4c8f-930e-390d169ec3d5	0	49	55	91.8	90.72	117.72	98.28	0.95996559
1425	07683782-d97d-4c8f-930e-390d169ec3d5	0	56	63	121.32	90.36	151.56	98.28	0.9638355300000001
1426	07683782-d97d-4c8f-930e-390d169ec3d5	0	64	74	56.879999999999995	108.72	104.03999999999999	116.28	0.92760818
1427	07683782-d97d-4c8f-930e-390d169ec3d5	0	75	92	108.36	108.72	204.12	116.28	0.91034798
1428	07683782-d97d-4c8f-930e-390d169ec3d5	0	93	97	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.9695636000000001
1429	07683782-d97d-4c8f-930e-390d169ec3d5	0	98	100	80.28	136.44	90.36	144.35999999999999	0.9684211
1430	07683782-d97d-4c8f-930e-390d169ec3d5	0	101	110	94.32	136.79999999999998	130.32	144.35999999999999	0.9670820600000001
1431	07683782-d97d-4c8f-930e-390d169ec3d5	0	111	113	134.28	136.79999999999998	144.35999999999999	144.35999999999999	0.9667158499999999
1432	07683782-d97d-4c8f-930e-390d169ec3d5	0	114	122	148.68	136.79999999999998	193.68	144.35999999999999	0.9638575699999999
1433	07683782-d97d-4c8f-930e-390d169ec3d5	0	123	127	196.92	136.79999999999998	218.51999999999998	144.35999999999999	0.9650050400000001
1434	07683782-d97d-4c8f-930e-390d169ec3d5	0	128	135	56.519999999999996	154.44	85.32	162.35999999999999	0.9611042000000001
1435	07683782-d97d-4c8f-930e-390d169ec3d5	0	136	141	88.92	154.79999999999998	117	162.35999999999999	0.96543144
1436	07683782-d97d-4c8f-930e-390d169ec3d5	0	142	147	121.32	154.79999999999998	148.68	162.35999999999999	0.9650402800000001
1437	07683782-d97d-4c8f-930e-390d169ec3d5	0	148	156	152.28	154.79999999999998	186.84	162.35999999999999	0.9645938900000001
1438	07683782-d97d-4c8f-930e-390d169ec3d5	0	157	160	56.519999999999996	182.51999999999998	74.52	190.44	0.96817703
1439	07683782-d97d-4c8f-930e-390d169ec3d5	0	161	166	78.11999999999999	182.88	100.8	190.44	0.96341858
1440	07683782-d97d-4c8f-930e-390d169ec3d5	0	167	171	104.75999999999999	182.88	126.72	190.44	0.93272507
1441	07683782-d97d-4c8f-930e-390d169ec3d5	0	172	174	130.32	182.88	141.84	190.07999999999998	0.9309531400000001
1442	07683782-d97d-4c8f-930e-390d169ec3d5	0	175	181	145.44	182.88	173.88	190.44	0.96360817
1443	07683782-d97d-4c8f-930e-390d169ec3d5	0	182	187	177.48	182.88	204.48	192.23999999999998	0.96609497
1444	07683782-d97d-4c8f-930e-390d169ec3d5	0	188	191	207.72	184.68	225	190.44	0.96786041
1445	07683782-d97d-4c8f-930e-390d169ec3d5	0	192	201	228.95999999999998	182.88	272.15999999999997	190.44	0.96484879
1446	07683782-d97d-4c8f-930e-390d169ec3d5	0	202	206	275.76	182.88	294.84	190.44	0.9554921000000001
1447	07683782-d97d-4c8f-930e-390d169ec3d5	0	207	208	298.8	184.68	303.47999999999996	190.44	0.96793777
1448	07683782-d97d-4c8f-930e-390d169ec3d5	0	209	215	307.44	182.88	331.92	192.23999999999998	0.96856865
1449	07683782-d97d-4c8f-930e-390d169ec3d5	0	216	220	335.52	182.88	356.4	192.23999999999998	0.96844551
1450	07683782-d97d-4c8f-930e-390d169ec3d5	0	221	225	360	184.68	379.44	190.44	0.96931038
1451	07683782-d97d-4c8f-930e-390d169ec3d5	0	226	229	382.32	182.88	395.64	190.44	0.9692700200000001
1452	07683782-d97d-4c8f-930e-390d169ec3d5	0	230	234	399.59999999999997	182.88	412.2	190.07999999999998	0.96654984
1453	07683782-d97d-4c8f-930e-390d169ec3d5	0	235	239	416.52	182.88	438.84	190.44	0.96679665
1454	07683782-d97d-4c8f-930e-390d169ec3d5	0	240	247	56.519999999999996	200.88	88.56	208.44	0.96141907
1455	07683782-d97d-4c8f-930e-390d169ec3d5	0	248	251	56.16	218.88	72.72	226.44	0.95943352
1456	07683782-d97d-4c8f-930e-390d169ec3d5	0	252	256	76.32	218.88	97.56	228.23999999999998	0.95670959
1457	07683782-d97d-4c8f-930e-390d169ec3d5	0	257	262	100.8	220.67999999999998	127.44	226.44	0.96649078
1458	07683782-d97d-4c8f-930e-390d169ec3d5	0	263	267	131.04	218.88	148.32	226.44	0.96411346
1459	07683782-d97d-4c8f-930e-390d169ec3d5	0	268	269	151.92	220.67999999999998	156.96	226.44	0.96929024
1460	07683782-d97d-4c8f-930e-390d169ec3d5	0	270	273	160.56	220.67999999999998	178.92	226.44	0.9620838899999999
1461	07683782-d97d-4c8f-930e-390d169ec3d5	0	274	277	182.88	218.88	198.35999999999999	226.44	0.92713997
1462	07683782-d97d-4c8f-930e-390d169ec3d5	0	278	282	202.32	218.88	214.92	226.44	0.93824715
1463	07683782-d97d-4c8f-930e-390d169ec3d5	0	283	285	218.51999999999998	218.88	222.48	226.44	0.96651611
1464	07683782-d97d-4c8f-930e-390d169ec3d5	0	286	289	225.72	218.88	236.88	226.44	0.9685257
1465	07683782-d97d-4c8f-930e-390d169ec3d5	0	290	299	240.48	218.88	281.52	228.23999999999998	0.96372757
1466	07683782-d97d-4c8f-930e-390d169ec3d5	0	300	303	285.12	218.88	298.44	226.44	0.96974396
1467	07683782-d97d-4c8f-930e-390d169ec3d5	0	304	307	302.03999999999996	218.88	317.52	228.23999999999998	0.96204315
1468	07683782-d97d-4c8f-930e-390d169ec3d5	0	308	315	321.12	218.88	350.64	226.44	0.96965042
1469	07683782-d97d-4c8f-930e-390d169ec3d5	0	316	319	56.16	236.88	72.72	244.44	0.95934044
1470	07683782-d97d-4c8f-930e-390d169ec3d5	0	320	325	76.32	236.88	103.32	246.23999999999998	0.95934044
1471	07683782-d97d-4c8f-930e-390d169ec3d5	0	326	329	106.56	238.67999999999998	123.83999999999999	244.44	0.96635284
1472	07683782-d97d-4c8f-930e-390d169ec3d5	0	330	336	127.44	236.88	155.88	244.44	0.96251183
1473	07683782-d97d-4c8f-930e-390d169ec3d5	0	337	339	159.84	236.88	166.68	244.07999999999998	0.96831047
1474	07683782-d97d-4c8f-930e-390d169ec3d5	0	340	343	169.92	236.88	183.23999999999998	244.44	0.96420021
1475	07683782-d97d-4c8f-930e-390d169ec3d5	0	344	352	187.2	238.67999999999998	227.16	246.23999999999998	0.96420021
1476	07683782-d97d-4c8f-930e-390d169ec3d5	0	353	355	230.76	236.88	238.67999999999998	244.44	0.96700035
1477	07683782-d97d-4c8f-930e-390d169ec3d5	0	356	363	242.28	236.51999999999998	274.32	244.44	0.9325816299999999
1478	07683782-d97d-4c8f-930e-390d169ec3d5	0	364	370	277.56	236.88	310.32	244.44	0.9249932900000001
1479	07683782-d97d-4c8f-930e-390d169ec3d5	0	371	379	56.16	779.04	102.6	786.24	0.9329897300000001
1480	07683782-d97d-4c8f-930e-390d169ec3d5	0	380	381	105.83999999999999	782.64	108.36	784.0799999999999	0.93234993
1481	07683782-d97d-4c8f-930e-390d169ec3d5	0	382	385	111.6	779.04	129.96	786.24	0.96037155
1482	07683782-d97d-4c8f-930e-390d169ec3d5	0	386	387	132.84	779.4	138.6	785.88	0.96037155
1483	07683782-d97d-4c8f-930e-390d169ec3d5	0	388	392	142.2	779.4	165.96	785.88	0.9661208299999999
1484	07683782-d97d-4c8f-930e-390d169ec3d5	0	393	399	169.2	779.04	207.35999999999999	786.24	0.9626859299999999
1485	c907702b-a877-454c-aeaa-35b42f8607cc	0	0	8	56.519999999999996	48.239999999999995	108.72	56.16	0.93302666
1347	f73433d7-f339-468a-a239-eca7a4da2c67	0	0	8	56.519999999999996	48.239999999999995	108.72	56.16	0.93302666
1348	f73433d7-f339-468a-a239-eca7a4da2c67	0	9	10	113.39999999999999	52.559999999999995	115.92	53.28	0.9260465999999999
1349	f73433d7-f339-468a-a239-eca7a4da2c67	0	11	14	120.24	48.239999999999995	152.28	56.16	0.95664658
1350	f73433d7-f339-468a-a239-eca7a4da2c67	0	15	16	146.16	46.8	151.92	59.4	0.95664658
1351	f73433d7-f339-468a-a239-eca7a4da2c67	0	17	21	156.23999999999998	48.239999999999995	180.72	56.16	0.9476377100000001
1352	f73433d7-f339-468a-a239-eca7a4da2c67	0	22	28	184.68	48.239999999999995	226.44	56.16	0.96149742
1353	f73433d7-f339-468a-a239-eca7a4da2c67	0	29	35	57.239999999999995	64.08	84.24	77.75999999999999	0.95318832
1354	f73433d7-f339-468a-a239-eca7a4da2c67	0	36	39	87.47999999999999	67.67999999999999	115.19999999999999	76.67999999999999	0.9409914399999999
1355	f73433d7-f339-468a-a239-eca7a4da2c67	0	40	46	56.879999999999995	90.36	89.28	97.92	0.95413635
1356	f73433d7-f339-468a-a239-eca7a4da2c67	0	47	53	93.6	90.36	119.88	97.92	0.95413635
1357	f73433d7-f339-468a-a239-eca7a4da2c67	0	54	61	123.47999999999999	90.72	155.51999999999998	97.92	0.96143303
1358	f73433d7-f339-468a-a239-eca7a4da2c67	0	62	72	56.879999999999995	108.36	105.47999999999999	115.92	0.93235703
1359	f73433d7-f339-468a-a239-eca7a4da2c67	0	73	90	109.8	107.64	208.44	117.72	0.91067368
1360	f73433d7-f339-468a-a239-eca7a4da2c67	0	91	95	56.879999999999995	136.79999999999998	77.75999999999999	144	0.96983009
1361	f73433d7-f339-468a-a239-eca7a4da2c67	0	96	98	81.36	135	90.36	147.23999999999998	0.9641456599999999
1362	f73433d7-f339-468a-a239-eca7a4da2c67	0	99	108	88.56	136.44	135.35999999999999	144	0.9678338599999999
1363	f73433d7-f339-468a-a239-eca7a4da2c67	0	109	111	138.96	136.79999999999998	149.4	144	0.9672934
1364	f73433d7-f339-468a-a239-eca7a4da2c67	0	112	120	153.35999999999999	136.44	201.95999999999998	144	0.96405754
1365	f73433d7-f339-468a-a239-eca7a4da2c67	0	121	125	204.84	136.79999999999998	226.07999999999998	144	0.9689418000000001
1366	f73433d7-f339-468a-a239-eca7a4da2c67	0	126	133	56.879999999999995	152.64	93.24	160.2	0.96062416
1367	f73433d7-f339-468a-a239-eca7a4da2c67	0	134	139	97.2	152.64	126.72	160.2	0.95614532
1368	f73433d7-f339-468a-a239-eca7a4da2c67	0	140	144	131.04	150.84	150.84	161.28	0.9585107399999999
1369	f73433d7-f339-468a-a239-eca7a4da2c67	0	145	150	153.35999999999999	150.84	167.4	159.84	0.9561587500000001
1370	f73433d7-f339-468a-a239-eca7a4da2c67	0	151	157	57.239999999999995	178.92	76.32	189	0.96105072
1371	f73433d7-f339-468a-a239-eca7a4da2c67	0	158	160	82.08	177.48	89.28	191.16	0.9700519599999999
1372	f73433d7-f339-468a-a239-eca7a4da2c67	0	161	166	87.11999999999999	181.79999999999998	109.44	187.92	0.96493118
1373	f73433d7-f339-468a-a239-eca7a4da2c67	0	167	169	111.96	178.92	122.39999999999999	187.92	0.9676355
1374	f73433d7-f339-468a-a239-eca7a4da2c67	0	170	172	124.92	181.79999999999998	135.72	189.35999999999999	0.96186943
1375	f73433d7-f339-468a-a239-eca7a4da2c67	0	173	175	138.24	181.79999999999998	150.84	188.28	0.96186943
1376	f73433d7-f339-468a-a239-eca7a4da2c67	0	176	179	153.35999999999999	181.79999999999998	168.48	187.92	0.9693013
1377	f73433d7-f339-468a-a239-eca7a4da2c67	0	180	185	171	181.79999999999998	193.68	187.92	0.96740448
1378	f73433d7-f339-468a-a239-eca7a4da2c67	0	186	188	196.2	178.92	203.76	187.92	0.96282799
1379	f73433d7-f339-468a-a239-eca7a4da2c67	0	189	192	206.28	178.92	217.07999999999998	187.92	0.9624303399999999
1380	f73433d7-f339-468a-a239-eca7a4da2c67	0	193	195	219.6	181.79999999999998	229.32	187.92	0.96570656
1381	f73433d7-f339-468a-a239-eca7a4da2c67	0	196	198	231.84	181.79999999999998	246.6	188.28	0.96902512
1382	f73433d7-f339-468a-a239-eca7a4da2c67	0	199	202	248.76	178.92	261	187.92	0.96117332
1383	f73433d7-f339-468a-a239-eca7a4da2c67	0	203	206	263.52	181.79999999999998	275.76	189.35999999999999	0.92568703
1384	f73433d7-f339-468a-a239-eca7a4da2c67	0	207	210	278.64	181.79999999999998	289.8	187.92	0.90690125
1385	f73433d7-f339-468a-a239-eca7a4da2c67	0	211	215	57.239999999999995	196.92	74.88	205.92	0.96680481
1386	f73433d7-f339-468a-a239-eca7a4da2c67	0	216	220	77.39999999999999	196.92	93.96	206.64	0.9689904
1387	f73433d7-f339-468a-a239-eca7a4da2c67	0	221	223	96.11999999999999	196.92	106.56	205.92	0.9694558000000001
1388	f73433d7-f339-468a-a239-eca7a4da2c67	0	224	228	109.08	196.92	126.72	206.28	0.9681810799999999
1389	f73433d7-f339-468a-a239-eca7a4da2c67	0	229	233	129.24	196.92	153	205.92	0.9690284699999999
1390	f73433d7-f339-468a-a239-eca7a4da2c67	0	234	238	155.51999999999998	199.79999999999998	173.16	206.28	0.96437241
1391	f73433d7-f339-468a-a239-eca7a4da2c67	0	239	241	175.32	199.79999999999998	188.64	207	0.96437241
1392	f73433d7-f339-468a-a239-eca7a4da2c67	0	242	249	191.16	196.92	214.2	206.28	0.9358079499999999
1393	f73433d7-f339-468a-a239-eca7a4da2c67	0	250	253	216.72	196.92	232.56	205.92	0.96506233
1394	f73433d7-f339-468a-a239-eca7a4da2c67	0	254	258	235.07999999999998	196.92	253.79999999999998	205.92	0.96785255
1395	f73433d7-f339-468a-a239-eca7a4da2c67	0	259	263	256.32	196.92	273.59999999999997	206.28	0.97012939
1396	f73433d7-f339-468a-a239-eca7a4da2c67	0	264	270	275.76	199.79999999999998	297	208.79999999999998	0.9676442000000001
1397	f73433d7-f339-468a-a239-eca7a4da2c67	0	271	273	299.15999999999997	196.92	309.59999999999997	205.92	0.96863586
1398	f73433d7-f339-468a-a239-eca7a4da2c67	0	274	276	312.47999999999996	196.92	326.52	205.92	0.93302017
1399	f73433d7-f339-468a-a239-eca7a4da2c67	0	277	282	329.4	199.79999999999998	349.56	205.92	0.91896698
1400	f73433d7-f339-468a-a239-eca7a4da2c67	0	283	285	57.239999999999995	217.79999999999998	68.03999999999999	225.35999999999999	0.9649091300000001
1401	f73433d7-f339-468a-a239-eca7a4da2c67	0	286	294	70.92	217.79999999999998	112.67999999999999	224.28	0.96379059
1402	f73433d7-f339-468a-a239-eca7a4da2c67	0	295	299	115.19999999999999	214.92	128.51999999999998	225.35999999999999	0.96285355
1403	f73433d7-f339-468a-a239-eca7a4da2c67	0	300	302	131.04	217.79999999999998	141.12	223.92	0.9638958
1404	f73433d7-f339-468a-a239-eca7a4da2c67	0	303	307	144	214.92	158.04	223.92	0.96422447
1405	f73433d7-f339-468a-a239-eca7a4da2c67	0	308	311	160.92	214.92	176.4	223.92	0.96762878
1406	f73433d7-f339-468a-a239-eca7a4da2c67	0	312	314	178.92	214.92	189.35999999999999	223.92	0.96851372
1407	f73433d7-f339-468a-a239-eca7a4da2c67	0	315	320	191.88	214.92	210.23999999999998	223.92	0.9330159
1408	f73433d7-f339-468a-a239-eca7a4da2c67	0	321	324	212.4	214.92	220.67999999999998	225.35999999999999	0.9215720399999999
1409	f73433d7-f339-468a-a239-eca7a4da2c67	0	325	333	56.519999999999996	779.4	99.36	785.88	0.9326213099999999
1410	f73433d7-f339-468a-a239-eca7a4da2c67	0	334	335	104.03999999999999	782.64	105.11999999999999	783.72	0.85262383
1411	f73433d7-f339-468a-a239-eca7a4da2c67	0	336	339	108.72	779.4	126.72	785.88	0.88935242
1412	f73433d7-f339-468a-a239-eca7a4da2c67	0	340	341	129.24	779.4	134.64	785.88	0.88935242
1413	f73433d7-f339-468a-a239-eca7a4da2c67	0	342	346	137.88	779.4	158.04	785.88	0.9667766600000001
1414	f73433d7-f339-468a-a239-eca7a4da2c67	0	347	353	161.28	779.4	195.48	785.88	0.96464767
1542	3f4aa017-f14d-4eef-819e-19745760b3f2	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
1543	3f4aa017-f14d-4eef-819e-19745760b3f2	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
1544	3f4aa017-f14d-4eef-819e-19745760b3f2	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
1545	3f4aa017-f14d-4eef-819e-19745760b3f2	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
1546	3f4aa017-f14d-4eef-819e-19745760b3f2	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
1547	3f4aa017-f14d-4eef-819e-19745760b3f2	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
1548	3f4aa017-f14d-4eef-819e-19745760b3f2	0	29	36	56.16	69.84	109.08	80.28	0.96646126
1486	c907702b-a877-454c-aeaa-35b42f8607cc	0	9	10	113.39999999999999	52.559999999999995	115.92	53.28	0.9260465999999999
1487	c907702b-a877-454c-aeaa-35b42f8607cc	0	11	14	120.24	48.239999999999995	142.56	56.16	0.95664658
1488	c907702b-a877-454c-aeaa-35b42f8607cc	0	15	16	145.44	48.239999999999995	152.28	56.16	0.95664658
1489	c907702b-a877-454c-aeaa-35b42f8607cc	0	17	21	156.23999999999998	48.239999999999995	180.72	56.16	0.9476377100000001
1490	c907702b-a877-454c-aeaa-35b42f8607cc	0	22	28	184.68	48.239999999999995	226.44	56.16	0.96149742
1491	c907702b-a877-454c-aeaa-35b42f8607cc	0	29	35	57.239999999999995	68.03999999999999	85.32	76.67999999999999	0.91054543
1492	c907702b-a877-454c-aeaa-35b42f8607cc	0	36	39	88.56	64.08	107.64	77.75999999999999	0.88101051
1493	c907702b-a877-454c-aeaa-35b42f8607cc	0	40	46	56.879999999999995	90.36	89.28	97.92	0.9464711
1494	c907702b-a877-454c-aeaa-35b42f8607cc	0	47	53	93.6	90.36	119.88	97.92	0.9464711
1495	c907702b-a877-454c-aeaa-35b42f8607cc	0	54	61	123.47999999999999	90.72	155.51999999999998	97.92	0.9652410100000001
1496	c907702b-a877-454c-aeaa-35b42f8607cc	0	62	71	56.879999999999995	105.47999999999999	82.44	117	0.80007233
1497	c907702b-a877-454c-aeaa-35b42f8607cc	0	72	89	86.75999999999999	105.47999999999999	186.84	115.92	0.9155894499999999
1498	c907702b-a877-454c-aeaa-35b42f8607cc	0	90	96	56.879999999999995	132.84	82.44	141.84	0.91322899
1499	c907702b-a877-454c-aeaa-35b42f8607cc	0	97	104	84.96	132.84	110.88	142.56	0.95747231
1500	c907702b-a877-454c-aeaa-35b42f8607cc	0	105	107	115.92	134.64	125.64	142.2	0.9644401600000001
1501	c907702b-a877-454c-aeaa-35b42f8607cc	0	108	116	129.6	134.28	177.84	142.2	0.9642941999999999
1502	c907702b-a877-454c-aeaa-35b42f8607cc	0	117	121	181.07999999999998	134.64	202.32	142.2	0.96620377
1503	c907702b-a877-454c-aeaa-35b42f8607cc	0	122	134	56.879999999999995	150.84	98.28	160.56	0.9261846199999999
1504	c907702b-a877-454c-aeaa-35b42f8607cc	0	135	139	100.8	153.72	116.64	160.2	0.9664263900000001
1505	c907702b-a877-454c-aeaa-35b42f8607cc	0	140	146	120.6	150.84	144	162.72	0.93304802
1506	c907702b-a877-454c-aeaa-35b42f8607cc	0	147	151	146.88	150.84	165.23999999999998	161.64	0.91709534
1507	c907702b-a877-454c-aeaa-35b42f8607cc	0	152	161	57.239999999999995	181.79999999999998	89.28	188.64	0.9633556400000001
1508	c907702b-a877-454c-aeaa-35b42f8607cc	0	162	165	91.8	178.92	105.47999999999999	188.64	0.9636637899999999
1509	c907702b-a877-454c-aeaa-35b42f8607cc	0	166	170	107.64	178.92	128.16	188.64	0.9330510700000001
1510	c907702b-a877-454c-aeaa-35b42f8607cc	0	171	175	130.68	178.92	147.23999999999998	187.92	0.9649224100000001
1511	c907702b-a877-454c-aeaa-35b42f8607cc	0	176	180	149.4	178.92	162	187.92	0.96746101
1512	c907702b-a877-454c-aeaa-35b42f8607cc	0	181	186	164.51999999999998	178.92	180	189.35999999999999	0.9699397999999999
1513	c907702b-a877-454c-aeaa-35b42f8607cc	0	187	190	183.23999999999998	181.79999999999998	199.07999999999998	187.92	0.93264465
1514	c907702b-a877-454c-aeaa-35b42f8607cc	0	191	198	201.95999999999998	181.79999999999998	234.35999999999999	188.28	0.96664337
1515	c907702b-a877-454c-aeaa-35b42f8607cc	0	199	204	236.88	178.92	255.95999999999998	187.92	0.96991463
1516	c907702b-a877-454c-aeaa-35b42f8607cc	0	205	210	258.48	181.79999999999998	278.64	190.79999999999998	0.9683760800000001
1517	c907702b-a877-454c-aeaa-35b42f8607cc	0	211	218	280.8	178.92	308.15999999999997	188.28	0.9701132200000001
1518	c907702b-a877-454c-aeaa-35b42f8607cc	0	219	225	310.68	178.92	334.08	188.64	0.96974609
1519	c907702b-a877-454c-aeaa-35b42f8607cc	0	226	234	57.239999999999995	196.92	95.75999999999999	206.28	0.96425705
1520	c907702b-a877-454c-aeaa-35b42f8607cc	0	235	243	98.28	196.92	128.16	205.92	0.95580566
1521	c907702b-a877-454c-aeaa-35b42f8607cc	0	244	249	130.68	196.92	158.4	206.28	0.9652967800000001
1522	c907702b-a877-454c-aeaa-35b42f8607cc	0	250	253	161.28	196.92	181.07999999999998	205.92	0.9681545300000001
1523	c907702b-a877-454c-aeaa-35b42f8607cc	0	254	257	183.6	196.92	198.35999999999999	205.92	0.9684429900000001
1524	c907702b-a877-454c-aeaa-35b42f8607cc	0	258	264	200.88	199.79999999999998	224.28	205.92	0.69353447
1525	c907702b-a877-454c-aeaa-35b42f8607cc	0	265	271	226.44	196.92	251.64	205.92	0.96530525
1526	c907702b-a877-454c-aeaa-35b42f8607cc	0	272	276	254.16	196.92	269.28	206.28	0.9665933200000001
1527	c907702b-a877-454c-aeaa-35b42f8607cc	0	277	280	272.15999999999997	196.92	286.2	206.28	0.96865585
1528	c907702b-a877-454c-aeaa-35b42f8607cc	0	281	288	288.71999999999997	196.92	308.15999999999997	206.28	0.9631507899999999
1529	c907702b-a877-454c-aeaa-35b42f8607cc	0	289	298	310.68	196.92	342.71999999999997	206.28	0.9644650300000001
1530	c907702b-a877-454c-aeaa-35b42f8607cc	0	299	306	57.239999999999995	217.79999999999998	92.52	224.64	0.96465813
1531	c907702b-a877-454c-aeaa-35b42f8607cc	0	307	309	94.67999999999999	217.79999999999998	108.36	225	0.96882431
1532	c907702b-a877-454c-aeaa-35b42f8607cc	0	310	316	110.52	214.92	136.44	224.28	0.9317684199999999
1533	c907702b-a877-454c-aeaa-35b42f8607cc	0	317	323	138.6	214.92	169.56	223.92	0.91171967
1534	c907702b-a877-454c-aeaa-35b42f8607cc	0	324	330	172.07999999999998	214.92	199.07999999999998	223.92	0.96594116
1535	c907702b-a877-454c-aeaa-35b42f8607cc	0	331	337	201.95999999999998	214.92	236.51999999999998	224.28	0.9605064400000001
1536	c907702b-a877-454c-aeaa-35b42f8607cc	0	338	346	56.519999999999996	779.4	99.36	785.88	0.93272133
1537	c907702b-a877-454c-aeaa-35b42f8607cc	0	347	348	102.96	782.64	105.11999999999999	783.72	0.9312764
1538	c907702b-a877-454c-aeaa-35b42f8607cc	0	349	352	108.72	779.4	126.72	785.88	0.9245629099999999
1539	c907702b-a877-454c-aeaa-35b42f8607cc	0	353	354	129.24	779.4	134.64	785.88	0.9245629099999999
1540	c907702b-a877-454c-aeaa-35b42f8607cc	0	355	359	137.88	779.4	158.04	785.88	0.9666611500000001
1541	c907702b-a877-454c-aeaa-35b42f8607cc	0	360	366	161.28	779.4	195.48	785.88	0.96825119
1682	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
1683	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
1684	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
1685	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
1686	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
1687	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
1688	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	29	34	56.879999999999995	69.84	86.03999999999999	80.28	0.96264107
1689	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	35	46	91.08	69.84	166.32	80.28	0.96165924
1690	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	47	53	172.44	69.84	215.64	83.16	0.9648503900000001
1691	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	54	60	56.879999999999995	90.72	87.84	98.28	0.95996559
1692	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	61	67	91.8	90.72	117.72	98.28	0.95996559
1693	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	68	75	121.32	90.36	151.56	98.28	0.9638355300000001
1694	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	76	86	56.879999999999995	108.72	104.03999999999999	116.28	0.92535088
1695	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	87	104	108.36	108.72	205.56	116.28	0.92274246
1696	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	105	109	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.96879318
1697	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	110	112	80.28	136.44	90.36	144.35999999999999	0.96910782
1698	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	113	122	94.32	136.79999999999998	130.32	144.35999999999999	0.96180786
1699	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	123	125	134.28	136.79999999999998	144.35999999999999	144.35999999999999	0.9562428300000001
1700	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	126	134	148.68	136.79999999999998	193.68	144.35999999999999	0.9562428300000001
1549	3f4aa017-f14d-4eef-819e-19745760b3f2	0	37	46	114.11999999999999	69.48	180.72	80.28	0.96594948
1550	3f4aa017-f14d-4eef-819e-19745760b3f2	0	47	53	56.879999999999995	90.72	87.84	98.28	0.95996559
1551	3f4aa017-f14d-4eef-819e-19745760b3f2	0	54	60	91.8	90.72	117.72	98.28	0.95996559
1552	3f4aa017-f14d-4eef-819e-19745760b3f2	0	61	68	121.32	90.36	151.56	98.28	0.9638355300000001
1553	3f4aa017-f14d-4eef-819e-19745760b3f2	0	69	79	56.879999999999995	108.72	104.03999999999999	116.28	0.93300789
1554	3f4aa017-f14d-4eef-819e-19745760b3f2	0	80	97	108.36	108.72	205.56	116.28	0.91804626
1555	3f4aa017-f14d-4eef-819e-19745760b3f2	0	98	102	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.96921402
1556	3f4aa017-f14d-4eef-819e-19745760b3f2	0	103	105	80.28	136.44	90.36	144.35999999999999	0.96954132
1557	3f4aa017-f14d-4eef-819e-19745760b3f2	0	106	115	94.32	136.79999999999998	130.32	144.35999999999999	0.96855339
1558	3f4aa017-f14d-4eef-819e-19745760b3f2	0	116	118	134.64	136.79999999999998	144.35999999999999	144.35999999999999	0.9695883200000001
1559	3f4aa017-f14d-4eef-819e-19745760b3f2	0	119	127	148.68	136.79999999999998	193.68	144.35999999999999	0.9670134699999999
1560	3f4aa017-f14d-4eef-819e-19745760b3f2	0	128	132	196.92	136.79999999999998	218.51999999999998	144.35999999999999	0.9674532299999999
1561	3f4aa017-f14d-4eef-819e-19745760b3f2	0	133	140	56.16	154.79999999999998	91.08	162.35999999999999	0.9654439499999999
1562	3f4aa017-f14d-4eef-819e-19745760b3f2	0	141	146	95.03999999999999	154.79999999999998	123.11999999999999	162.35999999999999	0.9643510399999999
1563	3f4aa017-f14d-4eef-819e-19745760b3f2	0	147	153	127.44	154.79999999999998	156.96	162.35999999999999	0.9330242200000001
1564	3f4aa017-f14d-4eef-819e-19745760b3f2	0	154	160	161.28	154.79999999999998	191.16	162.35999999999999	0.92911522
1565	3f4aa017-f14d-4eef-819e-19745760b3f2	0	161	168	56.519999999999996	172.44	85.32	180.35999999999999	0.9661953699999999
1566	3f4aa017-f14d-4eef-819e-19745760b3f2	0	169	174	88.92	172.79999999999998	117	180.35999999999999	0.96675568
1567	3f4aa017-f14d-4eef-819e-19745760b3f2	0	175	180	121.32	172.79999999999998	148.68	180.35999999999999	0.96572327
1568	3f4aa017-f14d-4eef-819e-19745760b3f2	0	181	189	152.28	172.79999999999998	186.84	180.35999999999999	0.96881516
1569	3f4aa017-f14d-4eef-819e-19745760b3f2	0	190	193	56.16	200.88	72.72	208.44	0.95832191
1570	3f4aa017-f14d-4eef-819e-19745760b3f2	0	194	201	75.96	200.88	109.08	208.44	0.95832191
1571	3f4aa017-f14d-4eef-819e-19745760b3f2	0	202	207	112.67999999999999	200.88	131.76	208.44	0.9688976300000001
1572	3f4aa017-f14d-4eef-819e-19745760b3f2	0	208	210	135.35999999999999	200.88	142.2	208.07999999999998	0.96899132
1573	3f4aa017-f14d-4eef-819e-19745760b3f2	0	211	214	145.44	200.88	158.76	208.44	0.96731323
1574	3f4aa017-f14d-4eef-819e-19745760b3f2	0	215	219	162.72	201.23999999999998	180.72	208.44	0.9665954600000001
1575	3f4aa017-f14d-4eef-819e-19745760b3f2	0	220	226	184.32	200.88	213.12	208.44	0.96820824
1576	3f4aa017-f14d-4eef-819e-19745760b3f2	0	227	229	56.16	218.88	65.16	226.44	0.9678192099999999
1577	3f4aa017-f14d-4eef-819e-19745760b3f2	0	230	235	68.75999999999999	218.88	93.24	226.44	0.96431122
1578	3f4aa017-f14d-4eef-819e-19745760b3f2	0	236	239	96.11999999999999	219.23999999999998	111.24	226.44	0.96746376
1579	3f4aa017-f14d-4eef-819e-19745760b3f2	0	240	242	114.83999999999999	218.88	121.67999999999999	226.07999999999998	0.95239334
1580	3f4aa017-f14d-4eef-819e-19745760b3f2	0	243	246	124.92	218.88	138.24	226.44	0.9639299800000001
1581	3f4aa017-f14d-4eef-819e-19745760b3f2	0	247	254	142.2	218.88	176.76	228.23999999999998	0.96089798
1582	3f4aa017-f14d-4eef-819e-19745760b3f2	0	255	257	181.07999999999998	218.88	191.16	226.44	0.96238388
1583	3f4aa017-f14d-4eef-819e-19745760b3f2	0	258	263	195.12	218.88	219.23999999999998	226.44	0.96238388
1584	3f4aa017-f14d-4eef-819e-19745760b3f2	0	264	269	223.56	218.88	246.6	226.44	0.96550552
1585	3f4aa017-f14d-4eef-819e-19745760b3f2	0	270	275	250.56	218.88	273.59999999999997	228.23999999999998	0.96550552
1586	3f4aa017-f14d-4eef-819e-19745760b3f2	0	276	282	277.56	218.88	303.84	226.44	0.96818558
1587	3f4aa017-f14d-4eef-819e-19745760b3f2	0	283	286	307.08	218.88	322.92	226.44	0.96597145
1588	3f4aa017-f14d-4eef-819e-19745760b3f2	0	287	290	326.52	220.67999999999998	343.8	226.44	0.96963066
1589	3f4aa017-f14d-4eef-819e-19745760b3f2	0	291	292	347.03999999999996	220.67999999999998	352.08	226.44	0.96861931
1590	3f4aa017-f14d-4eef-819e-19745760b3f2	0	293	298	354.96	218.88	376.56	226.44	0.96436691
1591	3f4aa017-f14d-4eef-819e-19745760b3f2	0	299	305	380.52	218.88	411.47999999999996	228.23999999999998	0.96698441
1592	3f4aa017-f14d-4eef-819e-19745760b3f2	0	306	312	56.519999999999996	236.88	85.32	244.44	0.96416267
1593	3f4aa017-f14d-4eef-819e-19745760b3f2	0	313	316	88.92	236.88	102.24	244.44	0.9637606
1594	3f4aa017-f14d-4eef-819e-19745760b3f2	0	317	324	105.47999999999999	236.88	140.76	244.44	0.9663308700000001
1595	3f4aa017-f14d-4eef-819e-19745760b3f2	0	325	327	56.879999999999995	254.88	68.39999999999999	262.44	0.96902649
1596	3f4aa017-f14d-4eef-819e-19745760b3f2	0	328	335	71.64	254.88	104.75999999999999	264.24	0.96891762
1597	3f4aa017-f14d-4eef-819e-19745760b3f2	0	336	339	107.64	254.88	121.32	262.44	0.9676062799999999
1598	3f4aa017-f14d-4eef-819e-19745760b3f2	0	340	346	124.56	254.88	150.12	264.24	0.96936447
1599	3f4aa017-f14d-4eef-819e-19745760b3f2	0	347	350	153.72	254.88	169.2	262.44	0.9651194
1600	3f4aa017-f14d-4eef-819e-19745760b3f2	0	351	359	173.51999999999998	254.88	209.51999999999998	262.44	0.968629
1601	3f4aa017-f14d-4eef-819e-19745760b3f2	0	360	363	213.12	254.88	228.95999999999998	262.44	0.96553352
1602	3f4aa017-f14d-4eef-819e-19745760b3f2	0	364	367	232.56	254.88	244.79999999999998	262.44	0.96590012
1603	3f4aa017-f14d-4eef-819e-19745760b3f2	0	368	371	249.12	255.23999999999998	262.08	262.44	0.96882629
1604	3f4aa017-f14d-4eef-819e-19745760b3f2	0	372	376	265.32	254.88	279.36	262.44	0.96871201
1605	3f4aa017-f14d-4eef-819e-19745760b3f2	0	377	383	283.32	256.68	315	264.24	0.9651419099999999
1606	3f4aa017-f14d-4eef-819e-19745760b3f2	0	384	389	318.96	254.88	335.88	262.44	0.9651419099999999
1607	3f4aa017-f14d-4eef-819e-19745760b3f2	0	390	393	339.47999999999996	254.88	352.8	262.44	0.9646942900000001
1608	3f4aa017-f14d-4eef-819e-19745760b3f2	0	394	398	356.76	255.23999999999998	374.76	262.44	0.9638475
1609	3f4aa017-f14d-4eef-819e-19745760b3f2	0	399	403	378	254.88	396	264.24	0.96221924
1610	3f4aa017-f14d-4eef-819e-19745760b3f2	0	404	412	56.16	779.04	102.6	786.24	0.9327645099999999
1611	3f4aa017-f14d-4eef-819e-19745760b3f2	0	413	414	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
1612	3f4aa017-f14d-4eef-819e-19745760b3f2	0	415	418	111.6	779.04	129.96	786.24	0.9563408699999999
1613	3f4aa017-f14d-4eef-819e-19745760b3f2	0	419	420	132.84	779.4	138.6	785.88	0.9696981800000001
1614	3f4aa017-f14d-4eef-819e-19745760b3f2	0	421	425	142.2	779.4	165.96	785.88	0.96528801
1615	3f4aa017-f14d-4eef-819e-19745760b3f2	0	426	432	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
1616	97477ae5-15b2-4281-8d9d-07c0052537d1	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
1617	97477ae5-15b2-4281-8d9d-07c0052537d1	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
1618	97477ae5-15b2-4281-8d9d-07c0052537d1	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
1619	97477ae5-15b2-4281-8d9d-07c0052537d1	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
1620	97477ae5-15b2-4281-8d9d-07c0052537d1	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
1621	97477ae5-15b2-4281-8d9d-07c0052537d1	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
1622	97477ae5-15b2-4281-8d9d-07c0052537d1	0	29	39	57.239999999999995	69.84	128.88	83.16	0.96413574
1623	97477ae5-15b2-4281-8d9d-07c0052537d1	0	40	46	134.28	69.84	177.84	83.16	0.9635465999999999
1624	97477ae5-15b2-4281-8d9d-07c0052537d1	0	47	53	56.879999999999995	90.72	87.84	98.28	0.95996559
1625	97477ae5-15b2-4281-8d9d-07c0052537d1	0	54	60	91.8	90.72	117.72	98.28	0.95996559
1626	97477ae5-15b2-4281-8d9d-07c0052537d1	0	61	68	121.32	90.36	151.56	98.28	0.9638355300000001
1627	97477ae5-15b2-4281-8d9d-07c0052537d1	0	69	79	56.879999999999995	108.72	104.03999999999999	116.28	0.93300789
1628	97477ae5-15b2-4281-8d9d-07c0052537d1	0	80	97	108.36	108.72	205.56	116.28	0.91804626
1629	97477ae5-15b2-4281-8d9d-07c0052537d1	0	98	102	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.96592415
1630	97477ae5-15b2-4281-8d9d-07c0052537d1	0	103	105	80.28	136.44	90.36	144.35999999999999	0.9694302399999999
1631	97477ae5-15b2-4281-8d9d-07c0052537d1	0	106	113	94.32	136.79999999999998	125.28	146.16	0.9630165900000001
1632	97477ae5-15b2-4281-8d9d-07c0052537d1	0	114	116	129.96	136.79999999999998	137.88	144	0.96843102
1633	97477ae5-15b2-4281-8d9d-07c0052537d1	0	117	125	143.64	136.79999999999998	188.64	144.35999999999999	0.96748161
1634	97477ae5-15b2-4281-8d9d-07c0052537d1	0	126	130	191.88	136.79999999999998	213.48	144.35999999999999	0.95855476
1635	97477ae5-15b2-4281-8d9d-07c0052537d1	0	131	134	56.519999999999996	164.51999999999998	74.52	172.44	0.9643093899999999
1636	97477ae5-15b2-4281-8d9d-07c0052537d1	0	135	139	78.48	164.88	93.6	172.44	0.96160828
1637	97477ae5-15b2-4281-8d9d-07c0052537d1	0	140	147	97.56	164.88	132.48	172.44	0.96160828
1638	97477ae5-15b2-4281-8d9d-07c0052537d1	0	148	151	135.72	166.68	153	172.44	0.96757408
1639	97477ae5-15b2-4281-8d9d-07c0052537d1	0	152	160	156.6	164.88	193.32	172.44	0.96523293
1640	97477ae5-15b2-4281-8d9d-07c0052537d1	0	161	165	196.56	164.88	213.84	172.44	0.96929245
1641	97477ae5-15b2-4281-8d9d-07c0052537d1	0	166	169	217.79999999999998	164.88	226.79999999999998	172.44	0.96849686
1642	97477ae5-15b2-4281-8d9d-07c0052537d1	0	170	174	230.39999999999998	164.88	247.67999999999998	172.44	0.96959946
1643	97477ae5-15b2-4281-8d9d-07c0052537d1	0	175	184	251.64	164.88	294.47999999999996	172.44	0.9643612699999999
1644	97477ae5-15b2-4281-8d9d-07c0052537d1	0	185	188	56.16	182.88	72.72	190.44	0.96955788
1645	97477ae5-15b2-4281-8d9d-07c0052537d1	0	189	194	76.32	182.88	97.56	192.23999999999998	0.96391014
1646	97477ae5-15b2-4281-8d9d-07c0052537d1	0	195	197	100.8	184.68	110.88	190.44	0.96967033
1647	97477ae5-15b2-4281-8d9d-07c0052537d1	0	198	201	114.47999999999999	182.88	127.8	190.44	0.9692224899999999
1648	97477ae5-15b2-4281-8d9d-07c0052537d1	0	202	209	131.4	182.88	166.32	190.44	0.96286057
1649	97477ae5-15b2-4281-8d9d-07c0052537d1	0	210	213	169.92	182.88	185.4	190.44	0.96682068
1650	97477ae5-15b2-4281-8d9d-07c0052537d1	0	214	217	189	182.88	202.32	190.44	0.96973679
1651	97477ae5-15b2-4281-8d9d-07c0052537d1	0	218	223	205.92	182.88	227.16	192.23999999999998	0.96937775
1652	97477ae5-15b2-4281-8d9d-07c0052537d1	0	224	228	230.04	182.88	249.48	190.44	0.9679496000000001
1653	97477ae5-15b2-4281-8d9d-07c0052537d1	0	229	232	252.72	182.88	266.4	190.44	0.9671784999999999
1654	97477ae5-15b2-4281-8d9d-07c0052537d1	0	233	237	269.64	182.88	289.44	190.44	0.9647873699999999
1655	97477ae5-15b2-4281-8d9d-07c0052537d1	0	238	242	292.32	184.68	313.56	190.44	0.9605101
1656	97477ae5-15b2-4281-8d9d-07c0052537d1	0	243	251	316.8	182.88	360.36	192.23999999999998	0.96296326
1657	97477ae5-15b2-4281-8d9d-07c0052537d1	0	252	257	364.68	182.88	389.15999999999997	190.44	0.96759079
1658	97477ae5-15b2-4281-8d9d-07c0052537d1	0	258	259	392.76	184.68	397.44	190.44	0.9655265
1659	97477ae5-15b2-4281-8d9d-07c0052537d1	0	260	271	56.519999999999996	200.88	109.08	210.23999999999998	0.9671455400000001
1660	97477ae5-15b2-4281-8d9d-07c0052537d1	0	272	275	56.16	218.88	72.72	226.44	0.96956886
1661	97477ae5-15b2-4281-8d9d-07c0052537d1	0	276	279	75.96	219.23999999999998	91.08	226.44	0.95565933
1662	97477ae5-15b2-4281-8d9d-07c0052537d1	0	280	287	94.67999999999999	218.88	131.04	228.23999999999998	0.96545776
1663	97477ae5-15b2-4281-8d9d-07c0052537d1	0	288	293	134.64	220.67999999999998	159.48	228.23999999999998	0.96537231
1664	97477ae5-15b2-4281-8d9d-07c0052537d1	0	294	296	163.44	218.88	169.92	226.07999999999998	0.95554771
1665	97477ae5-15b2-4281-8d9d-07c0052537d1	0	297	304	173.51999999999998	218.88	202.32	227.51999999999998	0.96637016
1666	97477ae5-15b2-4281-8d9d-07c0052537d1	0	305	311	206.64	218.88	232.2	228.23999999999998	0.9655609900000001
1667	97477ae5-15b2-4281-8d9d-07c0052537d1	0	312	315	235.79999999999998	218.88	251.64	226.44	0.9611554
1668	97477ae5-15b2-4281-8d9d-07c0052537d1	0	316	324	254.88	219.23999999999998	287.28	226.44	0.9611554
1669	97477ae5-15b2-4281-8d9d-07c0052537d1	0	325	327	56.879999999999995	236.88	68.39999999999999	244.44	0.9663839
1670	97477ae5-15b2-4281-8d9d-07c0052537d1	0	328	339	71.64	236.88	115.92	246.23999999999998	0.9664344800000001
1671	97477ae5-15b2-4281-8d9d-07c0052537d1	0	340	343	118.8	236.88	126.36	244.44	0.96928612
1672	97477ae5-15b2-4281-8d9d-07c0052537d1	0	344	347	129.6	236.88	140.76	244.44	0.96695717
1673	97477ae5-15b2-4281-8d9d-07c0052537d1	0	348	358	144	236.88	194.76	246.23999999999998	0.95977043
1674	97477ae5-15b2-4281-8d9d-07c0052537d1	0	359	362	198.35999999999999	238.67999999999998	215.64	244.44	0.9638052399999999
1675	97477ae5-15b2-4281-8d9d-07c0052537d1	0	363	369	218.88	236.88	245.88	244.44	0.9638052399999999
1676	97477ae5-15b2-4281-8d9d-07c0052537d1	0	370	378	56.16	779.04	102.6	786.24	0.9327645099999999
1677	97477ae5-15b2-4281-8d9d-07c0052537d1	0	379	380	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
1678	97477ae5-15b2-4281-8d9d-07c0052537d1	0	381	384	111.6	779.04	129.96	786.24	0.9563408699999999
1679	97477ae5-15b2-4281-8d9d-07c0052537d1	0	385	386	132.84	779.4	138.6	785.88	0.9696981800000001
1680	97477ae5-15b2-4281-8d9d-07c0052537d1	0	387	391	142.2	779.4	165.96	785.88	0.96528801
1681	97477ae5-15b2-4281-8d9d-07c0052537d1	0	392	398	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
1783	75c44d4d-6c56-455a-81a2-15089c17f214	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
1784	75c44d4d-6c56-455a-81a2-15089c17f214	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
1785	75c44d4d-6c56-455a-81a2-15089c17f214	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
1786	75c44d4d-6c56-455a-81a2-15089c17f214	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
1787	75c44d4d-6c56-455a-81a2-15089c17f214	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
1788	75c44d4d-6c56-455a-81a2-15089c17f214	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
1789	75c44d4d-6c56-455a-81a2-15089c17f214	0	29	33	56.519999999999996	69.48	80.64	80.28	0.9664218099999999
1790	75c44d4d-6c56-455a-81a2-15089c17f214	0	34	40	86.39999999999999	69.84	122.75999999999999	80.28	0.9603803999999999
1791	75c44d4d-6c56-455a-81a2-15089c17f214	0	41	48	128.88	69.84	183.23999999999998	80.28	0.9656661200000001
1792	75c44d4d-6c56-455a-81a2-15089c17f214	0	49	55	56.879999999999995	90.72	87.84	98.28	0.95996559
1793	75c44d4d-6c56-455a-81a2-15089c17f214	0	56	62	91.8	90.72	117.72	98.28	0.95996559
1794	75c44d4d-6c56-455a-81a2-15089c17f214	0	63	70	121.32	90.36	151.56	98.28	0.9638355300000001
1795	75c44d4d-6c56-455a-81a2-15089c17f214	0	71	81	56.879999999999995	108.72	104.03999999999999	116.28	0.93300484
1796	75c44d4d-6c56-455a-81a2-15089c17f214	0	82	99	108.36	108.72	205.56	116.28	0.91760223
1797	75c44d4d-6c56-455a-81a2-15089c17f214	0	100	104	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.9671282999999999
1798	75c44d4d-6c56-455a-81a2-15089c17f214	0	105	107	80.28	136.44	90.36	144.35999999999999	0.96907768
1799	75c44d4d-6c56-455a-81a2-15089c17f214	0	108	115	94.32	136.79999999999998	125.28	146.16	0.9636347200000001
1701	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	135	139	196.92	136.79999999999998	218.51999999999998	144.35999999999999	0.9639253999999999
1702	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	140	144	56.879999999999995	154.79999999999998	76.67999999999999	162.35999999999999	0.96976074
1703	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	145	147	80.28	154.44	90.36	162.35999999999999	0.96786385
1704	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	148	155	94.32	154.79999999999998	125.28	164.16	0.96592201
1705	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	156	158	129.24	154.79999999999998	139.32	162.35999999999999	0.96752464
1706	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	159	167	143.64	154.79999999999998	188.64	162.35999999999999	0.9618422700000001
1707	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	168	172	191.88	154.79999999999998	213.48	162.35999999999999	0.96721794
1708	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	173	184	56.519999999999996	172.44	111.96	182.16	0.96316742
1709	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	185	190	115.56	172.79999999999998	143.64	180.35999999999999	0.96015785
1710	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	191	197	147.96	172.79999999999998	177.48	180.35999999999999	0.96442673
1711	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	198	204	180.72	172.79999999999998	208.07999999999998	180.35999999999999	0.96459045
1712	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	205	216	56.519999999999996	190.44	111.96	200.16	0.9685339399999999
1713	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	217	223	115.56	190.79999999999998	145.79999999999998	198.35999999999999	0.96753212
1714	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	224	234	149.76	190.79999999999998	204.48	198.35999999999999	0.9603126500000001
1715	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	235	242	56.519999999999996	208.44	85.32	216.35999999999999	0.9611042000000001
1716	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	243	248	88.92	208.79999999999998	117	216.35999999999999	0.96543144
1717	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	249	254	121.32	208.79999999999998	148.68	216.35999999999999	0.9650402800000001
1718	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	255	263	152.28	208.79999999999998	186.84	216.35999999999999	0.9645938900000001
1719	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	264	267	56.16	236.88	72.72	244.44	0.9682364699999999
1720	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	268	279	76.32	236.88	129.6	246.23999999999998	0.96296814
1721	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	280	288	133.2	236.88	169.92	244.44	0.9636158
1722	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	289	290	173.88	238.67999999999998	178.56	244.44	0.9671179999999999
1723	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	291	295	181.79999999999998	236.88	195.84	244.44	0.9636584499999999
1724	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	296	300	199.44	236.88	218.88	244.44	0.91800423
1725	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	301	302	222.48	238.67999999999998	227.51999999999998	244.44	0.9626470899999999
1726	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	303	306	231.12	238.67999999999998	249.48	244.44	0.95837074
1727	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	307	310	252.72	236.88	270.71999999999997	244.44	0.96572998
1728	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	311	315	274.32	236.88	291.59999999999997	244.44	0.9648443600000001
1729	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	316	318	295.56	236.88	305.64	244.44	0.9681184399999999
1730	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	319	322	308.88	238.67999999999998	326.15999999999997	244.44	0.96462639
1731	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	323	327	329.4	236.88	348.84	244.44	0.9612679300000001
1732	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	328	331	352.8	236.88	366.47999999999996	244.44	0.9568481400000001
1733	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	332	336	369.71999999999997	236.88	390.96	244.44	0.9678701
1734	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	337	340	394.2	236.88	410.03999999999996	244.44	0.9630093399999999
1735	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	341	345	413.28	236.88	429.84	244.44	0.9630093399999999
1736	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	346	349	56.519999999999996	254.88	70.2	262.44	0.9691243
1737	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	350	354	73.44	254.88	92.16	262.44	0.96448883
1738	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	355	360	95.39999999999999	254.88	120.96	262.44	0.9669049099999999
1739	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	361	363	124.92	254.88	135	262.44	0.96721519
1740	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	364	372	138.6	254.88	174.6	262.44	0.9649453699999999
1741	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	373	375	56.879999999999995	272.88	68.39999999999999	280.44	0.9685985599999999
1742	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	376	380	72	273.24	90.36	280.44	0.95674156
1743	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	381	382	93.6	274.68	98.64	280.44	0.92620499
1744	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	383	387	102.24	272.88	116.64	280.08	0.92620499
1745	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	388	391	119.88	272.88	135.35999999999999	280.44	0.9690417499999999
1746	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	392	397	139.32	272.88	164.88	280.44	0.9679977399999999
1747	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	398	401	168.84	272.88	182.51999999999998	280.44	0.96850494
1748	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	402	404	185.76	273.24	193.32	280.44	0.9696978
1749	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	405	410	196.92	273.24	219.23999999999998	280.44	0.9649543799999999
1750	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	411	414	222.12	272.88	235.79999999999998	280.44	0.9677281999999999
1751	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	415	419	239.04	272.88	260.28	280.44	0.96597572
1752	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	420	423	263.88	272.88	279	280.44	0.9656945
1753	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	424	432	282.96	272.88	319.32	280.44	0.96470024
1754	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	433	435	322.92	274.68	333.36	280.44	0.9632092299999999
1755	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	436	439	337.32	272.88	351	280.44	0.9626546500000001
1756	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	440	446	354.24	272.88	383.76	282.24	0.9664157899999999
1757	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	447	449	56.519999999999996	290.52	68.75999999999999	298.44	0.96380028
1758	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	450	452	72.72	290.88	82.8	298.44	0.96369209
1759	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	453	461	86.75999999999999	290.88	132.12	298.44	0.96722763
1760	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	462	466	135.35999999999999	290.88	156.6	298.44	0.96563278
1761	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	467	472	160.2	290.88	182.16	298.44	0.96480911
1762	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	473	481	186.12	291.24	228.6	300.24	0.96431885
1763	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	482	491	231.84	290.88	265.32	300.24	0.96431885
1764	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	492	501	268.92	290.88	306.71999999999997	300.24	0.9533285499999999
1765	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	502	510	309.96	290.88	350.64	298.44	0.96459465
1766	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	511	517	354.59999999999997	292.68	384.12	300.24	0.96264206
1767	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	518	522	387.71999999999997	290.88	400.32	298.44	0.9626855500000001
1768	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	523	526	403.91999999999996	290.88	417.59999999999997	298.44	0.9568724799999999
1769	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	527	535	56.519999999999996	309.24	92.88	316.44	0.95978325
1770	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	536	538	56.16	326.88	67.67999999999999	334.08	0.95728943
1771	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	539	546	71.28	326.88	103.32	334.44	0.96372704
1772	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	547	552	107.28	326.88	132.12	334.44	0.93261253
1773	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	553	556	135.72	326.52	155.16	334.44	0.90063179
1774	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	557	560	158.4	326.88	174.6	334.44	0.95808006
1775	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	561	563	178.2	326.88	184.68	334.44	0.95808006
1776	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	564	572	188.28	326.88	221.76	336.24	0.95935966
1777	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	573	581	56.16	779.04	102.6	786.24	0.9327645099999999
1778	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	582	583	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
1779	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	584	587	111.6	779.04	129.96	786.24	0.9563408699999999
1780	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	588	589	132.84	779.4	138.6	785.88	0.9696981800000001
1781	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	590	594	142.2	779.4	165.96	785.88	0.96528801
1782	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	0	595	601	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
1850	b00752b8-b2bc-407d-84a1-2752de7c3487	0	47	53	172.44	69.84	215.64	83.16	0.9648503900000001
1851	b00752b8-b2bc-407d-84a1-2752de7c3487	0	54	60	56.879999999999995	90.72	87.84	98.28	0.95996559
1852	b00752b8-b2bc-407d-84a1-2752de7c3487	0	61	67	91.8	90.72	117.72	98.28	0.95996559
1853	b00752b8-b2bc-407d-84a1-2752de7c3487	0	68	75	121.32	90.36	151.56	98.28	0.9638355300000001
1854	b00752b8-b2bc-407d-84a1-2752de7c3487	0	76	86	56.879999999999995	108.72	104.03999999999999	116.28	0.92492851
1855	b00752b8-b2bc-407d-84a1-2752de7c3487	0	87	104	108.36	108.72	205.56	116.28	0.91321556
1856	b00752b8-b2bc-407d-84a1-2752de7c3487	0	105	109	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.9694119999999999
1857	b00752b8-b2bc-407d-84a1-2752de7c3487	0	110	112	80.28	136.44	90.36	144.35999999999999	0.96986412
1858	b00752b8-b2bc-407d-84a1-2752de7c3487	0	113	122	94.32	136.79999999999998	130.32	144.35999999999999	0.9653761299999999
1859	b00752b8-b2bc-407d-84a1-2752de7c3487	0	123	125	133.92	136.79999999999998	144.35999999999999	144.35999999999999	0.96416855
1860	b00752b8-b2bc-407d-84a1-2752de7c3487	0	126	133	148.32	136.44	183.23999999999998	144.35999999999999	0.96416855
1861	b00752b8-b2bc-407d-84a1-2752de7c3487	0	134	138	186.48	136.79999999999998	207.72	144.35999999999999	0.96923965
1862	b00752b8-b2bc-407d-84a1-2752de7c3487	0	139	143	56.879999999999995	154.79999999999998	76.67999999999999	162.35999999999999	0.96825218
1863	b00752b8-b2bc-407d-84a1-2752de7c3487	0	144	146	80.28	154.44	90.36	162.35999999999999	0.96814331
1864	b00752b8-b2bc-407d-84a1-2752de7c3487	0	147	154	94.32	154.79999999999998	125.28	164.16	0.9691346
1865	b00752b8-b2bc-407d-84a1-2752de7c3487	0	155	157	129.24	154.79999999999998	139.32	162.35999999999999	0.96994812
1866	b00752b8-b2bc-407d-84a1-2752de7c3487	0	158	165	143.28	154.44	178.2	162.35999999999999	0.9635299700000001
1867	b00752b8-b2bc-407d-84a1-2752de7c3487	0	166	170	181.44	154.79999999999998	203.04	162.35999999999999	0.9652812199999999
1868	b00752b8-b2bc-407d-84a1-2752de7c3487	0	171	182	56.519999999999996	172.44	111.96	182.16	0.9676985899999999
1869	b00752b8-b2bc-407d-84a1-2752de7c3487	0	183	188	115.56	172.79999999999998	143.64	180.35999999999999	0.96586052
1870	b00752b8-b2bc-407d-84a1-2752de7c3487	0	189	196	147.96	172.79999999999998	183.23999999999998	180.35999999999999	0.9669247400000001
1871	b00752b8-b2bc-407d-84a1-2752de7c3487	0	197	203	187.2	172.44	217.44	180.35999999999999	0.9654149599999999
1872	b00752b8-b2bc-407d-84a1-2752de7c3487	0	204	211	56.519999999999996	190.44	85.32	198.35999999999999	0.9611042000000001
1873	b00752b8-b2bc-407d-84a1-2752de7c3487	0	212	217	88.92	190.79999999999998	117	198.35999999999999	0.96543144
1874	b00752b8-b2bc-407d-84a1-2752de7c3487	0	218	223	121.32	190.79999999999998	148.68	198.35999999999999	0.9650402800000001
1875	b00752b8-b2bc-407d-84a1-2752de7c3487	0	224	232	152.28	190.79999999999998	186.84	198.35999999999999	0.9645938900000001
1876	b00752b8-b2bc-407d-84a1-2752de7c3487	0	233	236	56.16	218.88	72.72	226.44	0.9674980200000001
1877	b00752b8-b2bc-407d-84a1-2752de7c3487	0	237	248	76.32	218.88	129.6	228.23999999999998	0.96746239
1878	b00752b8-b2bc-407d-84a1-2752de7c3487	0	249	252	132.84	220.67999999999998	150.12	226.44	0.96257355
1879	b00752b8-b2bc-407d-84a1-2752de7c3487	0	253	260	153.35999999999999	218.88	183.6	228.23999999999998	0.96257355
1880	b00752b8-b2bc-407d-84a1-2752de7c3487	0	261	264	187.92	218.88	199.44	226.44	0.96905045
1881	b00752b8-b2bc-407d-84a1-2752de7c3487	0	265	269	203.04	218.88	224.28	228.23999999999998	0.96456337
1882	b00752b8-b2bc-407d-84a1-2752de7c3487	0	270	274	227.16	218.88	250.56	226.44	0.96648048
1883	b00752b8-b2bc-407d-84a1-2752de7c3487	0	275	278	253.79999999999998	219.23999999999998	268.92	226.44	0.96296738
1884	b00752b8-b2bc-407d-84a1-2752de7c3487	0	279	282	272.88	220.67999999999998	290.88	226.44	0.9664136499999999
1885	b00752b8-b2bc-407d-84a1-2752de7c3487	0	283	288	294.84	218.88	320.4	226.44	0.96355019
1886	b00752b8-b2bc-407d-84a1-2752de7c3487	0	289	292	324	218.88	335.52	226.44	0.96536034
1887	b00752b8-b2bc-407d-84a1-2752de7c3487	0	293	298	339.12	220.67999999999998	367.91999999999996	228.23999999999998	0.96656273
1888	b00752b8-b2bc-407d-84a1-2752de7c3487	0	299	302	371.52	218.88	387.36	226.44	0.9632317399999999
1889	b00752b8-b2bc-407d-84a1-2752de7c3487	0	303	305	391.32	218.88	401.4	226.44	0.96684853
1890	b00752b8-b2bc-407d-84a1-2752de7c3487	0	306	314	405	218.88	439.56	226.44	0.9667024200000001
1891	b00752b8-b2bc-407d-84a1-2752de7c3487	0	315	318	56.519999999999996	236.51999999999998	74.52	244.44	0.96659698
1892	b00752b8-b2bc-407d-84a1-2752de7c3487	0	319	321	78.11999999999999	236.88	85.67999999999999	244.44	0.95723312
1893	b00752b8-b2bc-407d-84a1-2752de7c3487	0	322	326	88.92	236.88	110.52	244.44	0.9680462599999999
1894	b00752b8-b2bc-407d-84a1-2752de7c3487	0	327	333	114.11999999999999	236.88	140.4	244.44	0.96420074
1895	b00752b8-b2bc-407d-84a1-2752de7c3487	0	334	337	144	236.88	158.76	244.07999999999998	0.96818657
1896	b00752b8-b2bc-407d-84a1-2752de7c3487	0	338	340	162.35999999999999	238.67999999999998	172.79999999999998	244.44	0.96621475
1897	b00752b8-b2bc-407d-84a1-2752de7c3487	0	341	344	176.04	236.88	189.35999999999999	244.44	0.96600403
1898	b00752b8-b2bc-407d-84a1-2752de7c3487	0	345	348	193.32	238.67999999999998	209.16	244.44	0.96129486
1899	b00752b8-b2bc-407d-84a1-2752de7c3487	0	349	353	212.76	236.88	230.04	244.44	0.96129486
1900	b00752b8-b2bc-407d-84a1-2752de7c3487	0	354	355	233.64	238.67999999999998	238.67999999999998	244.44	0.9671122
1901	b00752b8-b2bc-407d-84a1-2752de7c3487	0	356	362	241.56	236.88	276.12	244.44	0.9645985400000001
1902	b00752b8-b2bc-407d-84a1-2752de7c3487	0	363	368	279.71999999999997	236.88	299.52	244.44	0.96511116
1903	b00752b8-b2bc-407d-84a1-2752de7c3487	0	369	372	302.76	236.88	318.24	244.44	0.96473122
1904	b00752b8-b2bc-407d-84a1-2752de7c3487	0	373	383	321.84	236.88	369	244.44	0.96585922
1905	b00752b8-b2bc-407d-84a1-2752de7c3487	0	384	386	372.24	237.23999999999998	380.15999999999997	244.44	0.97001503
1906	b00752b8-b2bc-407d-84a1-2752de7c3487	0	387	391	383.76	236.88	402.84	244.44	0.96973625
1907	b00752b8-b2bc-407d-84a1-2752de7c3487	0	392	395	406.08	236.88	419.76	244.44	0.96855629
1908	b00752b8-b2bc-407d-84a1-2752de7c3487	0	396	401	56.519999999999996	254.88	79.56	264.24	0.9693222
1909	b00752b8-b2bc-407d-84a1-2752de7c3487	0	402	410	56.519999999999996	272.52	95.75999999999999	280.44	0.96621117
1910	b00752b8-b2bc-407d-84a1-2752de7c3487	0	411	416	99.36	272.88	124.19999999999999	280.44	0.93299095
1911	b00752b8-b2bc-407d-84a1-2752de7c3487	0	417	420	127.8	272.52	147.23999999999998	280.44	0.9188730599999999
1912	b00752b8-b2bc-407d-84a1-2752de7c3487	0	421	424	151.56	272.88	166.68	280.44	0.9645317099999999
1913	b00752b8-b2bc-407d-84a1-2752de7c3487	0	425	428	170.28	272.88	186.12	280.44	0.9318410500000001
1914	b00752b8-b2bc-407d-84a1-2752de7c3487	0	429	432	190.07999999999998	272.52	209.51999999999998	280.44	0.9316608399999999
1915	b00752b8-b2bc-407d-84a1-2752de7c3487	0	433	436	213.12	272.88	227.51999999999998	280.44	0.9595440700000001
1916	b00752b8-b2bc-407d-84a1-2752de7c3487	0	437	440	232.56	274.68	246.23999999999998	280.44	0.9694632
1917	b00752b8-b2bc-407d-84a1-2752de7c3487	0	441	449	249.84	272.88	283.68	282.24	0.9663837399999999
1800	75c44d4d-6c56-455a-81a2-15089c17f214	0	116	118	129.96	136.79999999999998	139.32	144	0.9636347200000001
1801	75c44d4d-6c56-455a-81a2-15089c17f214	0	119	127	143.64	136.79999999999998	188.64	144.35999999999999	0.96345604
1802	75c44d4d-6c56-455a-81a2-15089c17f214	0	128	132	191.88	136.79999999999998	213.48	144.35999999999999	0.9655618300000001
1803	75c44d4d-6c56-455a-81a2-15089c17f214	0	133	139	56.879999999999995	164.88	91.44	172.44	0.96250847
1804	75c44d4d-6c56-455a-81a2-15089c17f214	0	140	150	94.67999999999999	164.88	147.96	172.44	0.94481499
1805	75c44d4d-6c56-455a-81a2-15089c17f214	0	151	157	153	164.88	178.2	172.44	0.94481499
1806	75c44d4d-6c56-455a-81a2-15089c17f214	0	158	168	182.16	164.88	236.88	172.44	0.96434967
1807	75c44d4d-6c56-455a-81a2-15089c17f214	0	169	173	240.12	164.88	257.03999999999996	172.44	0.9655456499999999
1808	75c44d4d-6c56-455a-81a2-15089c17f214	0	174	179	259.92	164.88	283.32	172.44	0.96314255
1809	75c44d4d-6c56-455a-81a2-15089c17f214	0	180	182	286.92	166.68	297.36	172.44	0.95952583
1810	75c44d4d-6c56-455a-81a2-15089c17f214	0	183	185	300.96	164.88	311.4	172.44	0.95952583
1811	75c44d4d-6c56-455a-81a2-15089c17f214	0	186	194	315.36	164.88	360.36	172.44	0.96646484
1812	75c44d4d-6c56-455a-81a2-15089c17f214	0	195	199	363.59999999999997	164.88	385.2	172.44	0.9663663499999999
1813	75c44d4d-6c56-455a-81a2-15089c17f214	0	200	207	388.8	164.88	425.52	172.44	0.96594978
1814	75c44d4d-6c56-455a-81a2-15089c17f214	0	208	213	429.84	164.88	453.59999999999997	172.44	0.9645985400000001
1815	75c44d4d-6c56-455a-81a2-15089c17f214	0	214	217	457.2	164.88	472.68	172.44	0.9683582300000001
1816	75c44d4d-6c56-455a-81a2-15089c17f214	0	218	224	56.879999999999995	182.88	82.8	190.44	0.96357056
1817	75c44d4d-6c56-455a-81a2-15089c17f214	0	225	228	56.16	200.88	72.72	208.44	0.95253464
1818	75c44d4d-6c56-455a-81a2-15089c17f214	0	229	234	76.32	200.88	95.75999999999999	208.44	0.95253464
1819	75c44d4d-6c56-455a-81a2-15089c17f214	0	235	239	99	202.67999999999998	119.88	208.44	0.96856522
1820	75c44d4d-6c56-455a-81a2-15089c17f214	0	240	246	123.83999999999999	200.88	151.92	210.23999999999998	0.9644940900000001
1821	75c44d4d-6c56-455a-81a2-15089c17f214	0	247	254	155.51999999999998	200.88	188.64	210.23999999999998	0.96844681
1822	75c44d4d-6c56-455a-81a2-15089c17f214	0	255	258	192.6	202.67999999999998	208.44	208.44	0.95683662
1823	75c44d4d-6c56-455a-81a2-15089c17f214	0	259	264	211.67999999999998	201.23999999999998	235.79999999999998	208.44	0.9639064
1824	75c44d4d-6c56-455a-81a2-15089c17f214	0	265	267	239.39999999999998	200.88	245.88	208.07999999999998	0.96055824
1825	75c44d4d-6c56-455a-81a2-15089c17f214	0	268	274	250.2	200.88	281.52	208.44	0.96079018
1826	75c44d4d-6c56-455a-81a2-15089c17f214	0	275	280	284.76	200.88	309.24	208.44	0.96079018
1827	75c44d4d-6c56-455a-81a2-15089c17f214	0	281	284	56.16	218.88	72.72	226.44	0.96898689
1828	75c44d4d-6c56-455a-81a2-15089c17f214	0	285	289	76.32	220.67999999999998	100.08	226.44	0.96021095
1829	75c44d4d-6c56-455a-81a2-15089c17f214	0	290	296	104.03999999999999	218.88	136.79999999999998	226.44	0.96014404
1830	75c44d4d-6c56-455a-81a2-15089c17f214	0	297	303	140.04	218.88	165.6	226.44	0.9689072400000001
1831	75c44d4d-6c56-455a-81a2-15089c17f214	0	304	313	169.2	218.88	208.44	228.23999999999998	0.96142792
1832	75c44d4d-6c56-455a-81a2-15089c17f214	0	314	319	212.04	218.88	234.35999999999999	226.44	0.96142792
1833	75c44d4d-6c56-455a-81a2-15089c17f214	0	320	327	237.95999999999998	218.88	275.76	226.44	0.9635434700000001
1834	75c44d4d-6c56-455a-81a2-15089c17f214	0	328	332	279	218.88	295.2	226.44	0.96439667
1835	75c44d4d-6c56-455a-81a2-15089c17f214	0	333	341	298.8	218.88	336.24	228.23999999999998	0.9300817100000001
1836	75c44d4d-6c56-455a-81a2-15089c17f214	0	342	350	56.16	779.04	102.6	786.24	0.9327645099999999
1837	75c44d4d-6c56-455a-81a2-15089c17f214	0	351	352	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
1838	75c44d4d-6c56-455a-81a2-15089c17f214	0	353	356	111.6	779.04	129.96	786.24	0.9563408699999999
1839	75c44d4d-6c56-455a-81a2-15089c17f214	0	357	358	132.84	779.4	138.6	785.88	0.9696981800000001
1840	75c44d4d-6c56-455a-81a2-15089c17f214	0	359	363	142.2	779.4	165.96	785.88	0.96528801
1841	75c44d4d-6c56-455a-81a2-15089c17f214	0	364	370	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
1918	b00752b8-b2bc-407d-84a1-2752de7c3487	0	450	458	56.16	779.04	102.6	786.24	0.9327645099999999
1919	b00752b8-b2bc-407d-84a1-2752de7c3487	0	459	460	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
1920	b00752b8-b2bc-407d-84a1-2752de7c3487	0	461	464	111.6	779.04	129.96	786.24	0.9563408699999999
1921	b00752b8-b2bc-407d-84a1-2752de7c3487	0	465	466	132.84	779.4	138.6	785.88	0.9696981800000001
1922	b00752b8-b2bc-407d-84a1-2752de7c3487	0	467	471	142.2	779.4	165.96	785.88	0.96528801
1923	b00752b8-b2bc-407d-84a1-2752de7c3487	0	472	478	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
1924	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9252815200000001
1925	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	9	10	116.64	52.199999999999996	119.88	54	0.90853508
1926	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.9604008500000001
1927	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9516628300000001
1928	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9493257900000001
1929	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.95979477
1930	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	29	36	56.16	69.84	109.08	80.28	0.96286804
1931	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	37	46	114.11999999999999	69.48	180.72	80.28	0.9604980500000001
1932	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	47	53	56.879999999999995	90.72	87.84	98.28	0.95996559
1933	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	54	60	91.8	90.72	117.72	98.28	0.95996559
1934	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	61	68	121.32	90.36	151.56	98.28	0.9638355300000001
1935	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	69	79	56.879999999999995	108.72	104.03999999999999	116.28	0.92492851
1936	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	80	97	108.36	108.72	205.56	116.28	0.91321556
1937	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	98	102	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.9694119999999999
1938	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	103	105	80.28	136.44	90.36	144.35999999999999	0.96986412
1939	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	106	115	94.32	136.79999999999998	130.32	144.35999999999999	0.9653761299999999
1940	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	116	118	133.92	136.79999999999998	144.35999999999999	144.35999999999999	0.96416855
1941	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	119	126	148.32	136.44	183.23999999999998	144.35999999999999	0.96416855
1942	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	127	131	186.48	136.79999999999998	207.72	144.35999999999999	0.96923965
1943	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	132	139	56.16	154.79999999999998	91.08	162.35999999999999	0.96129082
1944	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	140	145	95.03999999999999	154.79999999999998	123.11999999999999	162.35999999999999	0.96754013
1945	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	146	151	126.72	154.79999999999998	149.04	162.35999999999999	0.9276404599999999
1946	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	152	160	153	154.79999999999998	195.48	162.35999999999999	0.91036171
1947	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	161	168	56.519999999999996	172.44	85.32	180.35999999999999	0.9611042000000001
1948	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	169	174	88.92	172.79999999999998	117	180.35999999999999	0.96543144
1949	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	175	180	121.32	172.79999999999998	148.68	180.35999999999999	0.9650402800000001
1950	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	181	189	152.28	172.79999999999998	186.84	180.35999999999999	0.9645938900000001
1951	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	190	193	56.16	200.88	72.72	208.44	0.96793854
1952	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	194	201	75.96	200.88	109.08	208.44	0.9669964600000001
1953	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	202	205	112.32	202.67999999999998	129.6	208.44	0.96853828
1954	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	206	212	133.2	200.88	158.4	208.44	0.93920181
1955	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	213	216	161.64	200.88	174.95999999999998	208.44	0.96885689
1956	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	217	221	178.56	200.88	199.79999999999998	210.23999999999998	0.96388344
1957	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	222	228	203.04	200.88	231.48	210.23999999999998	0.9647890499999999
1958	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	229	238	235.44	200.88	276.84	208.44	0.95210579
1959	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	239	242	56.519999999999996	218.51999999999998	73.44	226.44	0.96799706
1960	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	243	246	77.03999999999999	220.67999999999998	93.96	226.44	0.96949524
1961	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	247	248	93.6	217.07999999999998	99.36	229.67999999999998	0.9508711200000001
1962	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	249	253	105.47999999999999	218.88	117.72	226.44	0.9508711200000001
1963	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	254	257	121.67999999999999	220.67999999999998	140.04	226.44	0.96757011
1964	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	258	264	143.64	218.88	166.68	226.44	0.96661232
1965	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	265	272	170.64	218.88	205.92	226.44	0.96741951
1966	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	273	279	209.88	218.51999999999998	240.12	226.44	0.95847549
1967	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	280	282	243.72	220.67999999999998	253.79999999999998	226.44	0.95847549
1968	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	283	286	257.4	218.88	270.71999999999997	226.44	0.96855583
1969	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	287	290	274.32	220.67999999999998	290.52	226.44	0.9686683700000001
1970	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	291	294	294.47999999999996	218.88	309.96	226.44	0.96570938
1971	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	295	300	313.92	218.88	338.4	226.44	0.96535522
1972	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	301	304	342.36	218.88	357.12	226.07999999999998	0.9692076900000001
1973	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	305	308	361.08	220.67999999999998	375.84	228.23999999999998	0.96074112
1974	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	309	313	379.08	218.88	395.28	226.44	0.96341438
1975	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	314	317	398.52	218.88	411.84	226.44	0.96315399
1976	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	318	322	415.44	218.88	436.32	228.23999999999998	0.9619232200000001
1977	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	323	328	56.16	236.88	81.36	244.44	0.95957718
1978	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	329	331	85.32	236.88	95.75999999999999	244.44	0.96833649
1979	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	332	338	99.36	236.88	123.47999999999999	244.44	0.9676979099999999
1980	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	339	347	56.16	779.04	102.6	786.24	0.9329897300000001
1981	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	348	349	105.83999999999999	782.64	108.36	784.0799999999999	0.93234993
1982	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	350	353	111.6	779.04	129.96	786.24	0.96037155
1983	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	354	355	132.84	779.4	138.6	785.88	0.96037155
1984	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	356	360	142.2	779.4	165.96	785.88	0.9661208299999999
1985	cff3109f-15c4-465f-a098-bc1b2c6838cf	0	361	367	169.2	779.04	207.35999999999999	786.24	0.9626859299999999
2044	8f8c39a4-0bf4-4a59-88be-17434203e303	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
2045	8f8c39a4-0bf4-4a59-88be-17434203e303	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
2046	8f8c39a4-0bf4-4a59-88be-17434203e303	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
2047	8f8c39a4-0bf4-4a59-88be-17434203e303	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
2048	8f8c39a4-0bf4-4a59-88be-17434203e303	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
2049	8f8c39a4-0bf4-4a59-88be-17434203e303	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
2050	8f8c39a4-0bf4-4a59-88be-17434203e303	0	29	35	56.519999999999996	69.48	103.67999999999999	82.8	0.96188164
2051	8f8c39a4-0bf4-4a59-88be-17434203e303	0	36	41	108.72	69.48	145.79999999999998	80.28	0.96792877
2052	8f8c39a4-0bf4-4a59-88be-17434203e303	0	42	48	56.879999999999995	90.72	87.84	98.28	0.95996559
2053	8f8c39a4-0bf4-4a59-88be-17434203e303	0	49	55	91.8	90.72	117.72	98.28	0.95996559
2054	8f8c39a4-0bf4-4a59-88be-17434203e303	0	56	63	121.32	90.36	151.56	98.28	0.9638355300000001
2055	8f8c39a4-0bf4-4a59-88be-17434203e303	0	64	74	56.879999999999995	108.72	104.03999999999999	116.28	0.933004
2056	8f8c39a4-0bf4-4a59-88be-17434203e303	0	75	92	108.36	108.72	205.56	116.28	0.9231849699999999
2057	8f8c39a4-0bf4-4a59-88be-17434203e303	0	93	97	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.96947586
2058	8f8c39a4-0bf4-4a59-88be-17434203e303	0	98	100	80.28	136.44	90.36	144.35999999999999	0.96954407
2059	8f8c39a4-0bf4-4a59-88be-17434203e303	0	101	108	93.96	136.79999999999998	119.16	146.16	0.96427628
2060	8f8c39a4-0bf4-4a59-88be-17434203e303	0	109	111	123.83999999999999	136.79999999999998	133.2	144	0.96085396
2061	8f8c39a4-0bf4-4a59-88be-17434203e303	0	112	120	137.51999999999998	136.79999999999998	182.51999999999998	144.35999999999999	0.96085396
2062	8f8c39a4-0bf4-4a59-88be-17434203e303	0	121	125	185.76	136.79999999999998	207.35999999999999	144.35999999999999	0.9679739399999999
2063	8f8c39a4-0bf4-4a59-88be-17434203e303	0	126	133	56.519999999999996	154.44	85.32	162.35999999999999	0.9661953699999999
2064	8f8c39a4-0bf4-4a59-88be-17434203e303	0	134	139	88.92	154.79999999999998	117	162.35999999999999	0.96675568
2065	8f8c39a4-0bf4-4a59-88be-17434203e303	0	140	145	121.32	154.79999999999998	148.68	162.35999999999999	0.96572327
2066	8f8c39a4-0bf4-4a59-88be-17434203e303	0	146	154	152.28	154.79999999999998	186.84	162.35999999999999	0.96881516
2067	8f8c39a4-0bf4-4a59-88be-17434203e303	0	155	158	56.16	182.88	74.52	190.44	0.96974617
2068	8f8c39a4-0bf4-4a59-88be-17434203e303	0	159	166	78.11999999999999	184.68	112.67999999999999	192.23999999999998	0.9632589699999999
2069	8f8c39a4-0bf4-4a59-88be-17434203e303	0	167	170	116.64	184.68	129.96	190.44	0.96438148
2070	8f8c39a4-0bf4-4a59-88be-17434203e303	0	171	176	133.92	182.88	163.07999999999998	190.44	0.96572403
2071	8f8c39a4-0bf4-4a59-88be-17434203e303	0	177	179	167.04	184.68	176.76	190.44	0.96446373
2072	8f8c39a4-0bf4-4a59-88be-17434203e303	0	180	187	180.35999999999999	182.88	216.72	190.44	0.95099045
2073	8f8c39a4-0bf4-4a59-88be-17434203e303	0	188	190	220.32	184.68	230.39999999999998	190.44	0.9680817399999999
2074	8f8c39a4-0bf4-4a59-88be-17434203e303	0	191	194	234	182.88	247.32	190.44	0.9663325500000001
2075	8f8c39a4-0bf4-4a59-88be-17434203e303	0	195	200	250.92	182.88	273.59999999999997	190.44	0.96259354
2076	8f8c39a4-0bf4-4a59-88be-17434203e303	0	201	203	276.84	182.88	284.76	190.44	0.96259354
2077	8f8c39a4-0bf4-4a59-88be-17434203e303	0	204	207	288	182.88	301.32	190.44	0.96783607
2078	8f8c39a4-0bf4-4a59-88be-17434203e303	0	208	218	304.92	183.23999999999998	352.8	190.44	0.96402214
2079	8f8c39a4-0bf4-4a59-88be-17434203e303	0	219	222	356.76	182.88	372.24	190.44	0.95698547
2080	8f8c39a4-0bf4-4a59-88be-17434203e303	0	223	226	375.84	182.88	389.15999999999997	190.44	0.9656819900000001
2081	8f8c39a4-0bf4-4a59-88be-17434203e303	0	227	234	392.76	182.88	425.88	190.44	0.9690902699999999
2082	8f8c39a4-0bf4-4a59-88be-17434203e303	0	235	242	56.519999999999996	200.88	86.39999999999999	208.44	0.9624855
2083	8f8c39a4-0bf4-4a59-88be-17434203e303	0	243	246	56.16	218.88	72.72	226.44	0.96534019
1986	f60148b6-7257-4386-903a-eff07af5ea0c	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
1987	f60148b6-7257-4386-903a-eff07af5ea0c	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
1988	f60148b6-7257-4386-903a-eff07af5ea0c	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
1989	f60148b6-7257-4386-903a-eff07af5ea0c	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
1990	f60148b6-7257-4386-903a-eff07af5ea0c	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
1991	f60148b6-7257-4386-903a-eff07af5ea0c	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
1992	f60148b6-7257-4386-903a-eff07af5ea0c	0	29	36	56.879999999999995	69.84	106.56	80.28	0.9671384399999999
1993	f60148b6-7257-4386-903a-eff07af5ea0c	0	37	48	112.32	69.84	193.68	80.28	0.9664382899999999
1994	f60148b6-7257-4386-903a-eff07af5ea0c	0	49	55	199.44	69.84	245.88	80.28	0.9636087799999999
1995	f60148b6-7257-4386-903a-eff07af5ea0c	0	56	62	56.879999999999995	90.72	87.84	98.28	0.95996559
1996	f60148b6-7257-4386-903a-eff07af5ea0c	0	63	69	91.8	90.72	117.72	98.28	0.95996559
1997	f60148b6-7257-4386-903a-eff07af5ea0c	0	70	77	121.32	90.36	151.56	98.28	0.9638355300000001
1998	f60148b6-7257-4386-903a-eff07af5ea0c	0	78	88	56.879999999999995	108.72	104.03999999999999	116.28	0.92492851
1999	f60148b6-7257-4386-903a-eff07af5ea0c	0	89	106	108.36	108.72	205.56	116.28	0.91321556
2000	f60148b6-7257-4386-903a-eff07af5ea0c	0	107	111	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.96821556
2001	f60148b6-7257-4386-903a-eff07af5ea0c	0	112	114	80.28	136.44	90.36	144.35999999999999	0.9685287499999999
2002	f60148b6-7257-4386-903a-eff07af5ea0c	0	115	122	94.32	136.79999999999998	125.28	146.16	0.96876419
2003	f60148b6-7257-4386-903a-eff07af5ea0c	0	123	125	129.24	136.79999999999998	139.32	144	0.96182716
2004	f60148b6-7257-4386-903a-eff07af5ea0c	0	126	133	143.28	136.44	178.2	144.35999999999999	0.96182716
2005	f60148b6-7257-4386-903a-eff07af5ea0c	0	134	138	181.44	136.79999999999998	203.04	144.35999999999999	0.9667029599999999
2006	f60148b6-7257-4386-903a-eff07af5ea0c	0	139	142	56.16	164.88	72.72	172.44	0.96089363
2007	f60148b6-7257-4386-903a-eff07af5ea0c	0	143	150	76.67999999999999	164.88	105.47999999999999	174.23999999999998	0.96089363
2008	f60148b6-7257-4386-903a-eff07af5ea0c	0	151	157	109.08	166.68	138.6	174.23999999999998	0.9657418099999999
2009	f60148b6-7257-4386-903a-eff07af5ea0c	0	158	161	142.2	166.68	159.48	172.44	0.96742043
2010	f60148b6-7257-4386-903a-eff07af5ea0c	0	162	170	163.07999999999998	164.88	205.56	172.44	0.96743866
2011	f60148b6-7257-4386-903a-eff07af5ea0c	0	171	173	209.16	165.23999999999998	217.07999999999998	172.44	0.96854652
2012	f60148b6-7257-4386-903a-eff07af5ea0c	0	174	177	219.95999999999998	164.88	233.28	172.44	0.96858299
2013	f60148b6-7257-4386-903a-eff07af5ea0c	0	178	187	237.23999999999998	164.88	278.28	174.23999999999998	0.96732277
2014	f60148b6-7257-4386-903a-eff07af5ea0c	0	188	196	282.24	164.88	315.36	174.23999999999998	0.96481133
2015	f60148b6-7257-4386-903a-eff07af5ea0c	0	197	201	318.96	164.88	335.88	172.44	0.96682373
2016	f60148b6-7257-4386-903a-eff07af5ea0c	0	202	205	340.2	164.88	351.71999999999997	172.44	0.97001183
2017	f60148b6-7257-4386-903a-eff07af5ea0c	0	206	214	355.32	165.23999999999998	392.03999999999996	172.44	0.96307167
2018	f60148b6-7257-4386-903a-eff07af5ea0c	0	215	220	56.16	182.88	81.72	190.44	0.96583893
2019	f60148b6-7257-4386-903a-eff07af5ea0c	0	221	223	85.67999999999999	182.88	91.8	190.44	0.96137428
2020	f60148b6-7257-4386-903a-eff07af5ea0c	0	224	225	95.39999999999999	184.68	100.08	190.44	0.9553927600000001
2021	f60148b6-7257-4386-903a-eff07af5ea0c	0	226	232	103.67999999999999	182.88	129.96	190.44	0.9553927600000001
2022	f60148b6-7257-4386-903a-eff07af5ea0c	0	233	235	133.56	184.68	143.64	190.44	0.96871979
2023	f60148b6-7257-4386-903a-eff07af5ea0c	0	236	239	147.23999999999998	182.88	160.56	190.44	0.96871979
2024	f60148b6-7257-4386-903a-eff07af5ea0c	0	240	244	164.51999999999998	182.88	177.12	190.44	0.96949242
2025	f60148b6-7257-4386-903a-eff07af5ea0c	0	245	253	180	182.88	216.35999999999999	191.51999999999998	0.9677404
2026	f60148b6-7257-4386-903a-eff07af5ea0c	0	254	264	220.32	182.88	264.96	190.44	0.96765984
2027	f60148b6-7257-4386-903a-eff07af5ea0c	0	265	269	267.84	182.88	284.76	190.44	0.9683586099999999
2028	f60148b6-7257-4386-903a-eff07af5ea0c	0	270	271	288.71999999999997	184.68	293.76	190.44	0.9697435
2029	f60148b6-7257-4386-903a-eff07af5ea0c	0	272	276	297	182.88	316.8	190.44	0.9684973100000001
2030	f60148b6-7257-4386-903a-eff07af5ea0c	0	277	281	320.03999999999996	182.88	339.47999999999996	190.44	0.9679574599999999
2031	f60148b6-7257-4386-903a-eff07af5ea0c	0	282	283	341.28	181.44	345.59999999999997	193.68	0.96398438
2032	f60148b6-7257-4386-903a-eff07af5ea0c	0	284	289	351.71999999999997	182.88	372.59999999999997	190.44	0.9533131400000001
2033	f60148b6-7257-4386-903a-eff07af5ea0c	0	290	297	375.84	182.88	404.28	192.23999999999998	0.9660438499999999
2034	f60148b6-7257-4386-903a-eff07af5ea0c	0	298	300	56.879999999999995	200.88	68.39999999999999	208.44	0.96694725
2035	f60148b6-7257-4386-903a-eff07af5ea0c	0	301	305	72	200.88	93.24	208.44	0.9633262600000001
2036	f60148b6-7257-4386-903a-eff07af5ea0c	0	306	309	96.84	202.67999999999998	114.11999999999999	208.44	0.9633262600000001
2037	f60148b6-7257-4386-903a-eff07af5ea0c	0	310	317	117.72	200.88	149.76	208.44	0.9586070999999999
2038	f60148b6-7257-4386-903a-eff07af5ea0c	0	318	326	56.16	779.04	102.6	786.24	0.9327645099999999
2039	f60148b6-7257-4386-903a-eff07af5ea0c	0	327	328	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
2040	f60148b6-7257-4386-903a-eff07af5ea0c	0	329	332	111.6	779.04	129.96	786.24	0.9563408699999999
2041	f60148b6-7257-4386-903a-eff07af5ea0c	0	333	334	132.84	779.4	138.6	785.88	0.9696981800000001
2042	f60148b6-7257-4386-903a-eff07af5ea0c	0	335	339	142.2	779.4	165.96	785.88	0.96528801
2043	f60148b6-7257-4386-903a-eff07af5ea0c	0	340	346	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
2177	005897f9-cbb7-4fce-af15-d00824587e37	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
2178	005897f9-cbb7-4fce-af15-d00824587e37	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
2179	005897f9-cbb7-4fce-af15-d00824587e37	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
2180	005897f9-cbb7-4fce-af15-d00824587e37	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
2181	005897f9-cbb7-4fce-af15-d00824587e37	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
2182	005897f9-cbb7-4fce-af15-d00824587e37	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
2183	005897f9-cbb7-4fce-af15-d00824587e37	0	29	38	56.519999999999996	69.48	123.83999999999999	83.16	0.9596182299999999
2184	005897f9-cbb7-4fce-af15-d00824587e37	0	39	45	129.6	69.84	175.68	80.28	0.96677864
2185	005897f9-cbb7-4fce-af15-d00824587e37	0	46	52	56.879999999999995	90.72	87.84	98.28	0.96541046
2186	005897f9-cbb7-4fce-af15-d00824587e37	0	53	59	91.8	90.72	117.72	98.28	0.96953079
2187	005897f9-cbb7-4fce-af15-d00824587e37	0	60	67	121.32	90.36	151.56	98.28	0.96693954
2188	005897f9-cbb7-4fce-af15-d00824587e37	0	68	78	56.879999999999995	108.72	104.03999999999999	116.28	0.93300713
2189	005897f9-cbb7-4fce-af15-d00824587e37	0	79	96	108.36	108.72	205.56	116.28	0.91880554
2190	005897f9-cbb7-4fce-af15-d00824587e37	0	97	101	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.9694169599999999
2191	005897f9-cbb7-4fce-af15-d00824587e37	0	102	104	80.28	136.44	90.36	144.35999999999999	0.9693962899999999
2192	005897f9-cbb7-4fce-af15-d00824587e37	0	105	114	94.32	136.79999999999998	130.32	144.35999999999999	0.9598013299999999
2193	005897f9-cbb7-4fce-af15-d00824587e37	0	115	117	134.64	136.79999999999998	144.35999999999999	144.35999999999999	0.9598013299999999
2084	8f8c39a4-0bf4-4a59-88be-17434203e303	0	247	253	75.96	218.88	110.52	226.44	0.9607727800000001
2085	8f8c39a4-0bf4-4a59-88be-17434203e303	0	254	259	114.11999999999999	218.88	133.92	226.44	0.9684259000000001
2086	8f8c39a4-0bf4-4a59-88be-17434203e303	0	260	263	136.79999999999998	220.67999999999998	154.07999999999998	226.44	0.9649896200000001
2087	8f8c39a4-0bf4-4a59-88be-17434203e303	0	264	273	157.68	218.88	200.88	226.44	0.96711441
2088	8f8c39a4-0bf4-4a59-88be-17434203e303	0	274	277	204.84	218.88	220.32	226.44	0.96599892
2089	8f8c39a4-0bf4-4a59-88be-17434203e303	0	278	280	224.64	218.88	230.76	226.44	0.9681649
2090	8f8c39a4-0bf4-4a59-88be-17434203e303	0	281	285	234.35999999999999	218.88	252.72	228.23999999999998	0.96831627
2091	8f8c39a4-0bf4-4a59-88be-17434203e303	0	286	288	256.32	218.88	262.8	226.07999999999998	0.96185097
2092	8f8c39a4-0bf4-4a59-88be-17434203e303	0	289	292	266.03999999999996	218.88	279.71999999999997	226.44	0.9253452299999999
2093	8f8c39a4-0bf4-4a59-88be-17434203e303	0	293	302	283.68	218.88	327.96	226.44	0.9253452299999999
2094	8f8c39a4-0bf4-4a59-88be-17434203e303	0	303	306	56.16	236.88	72.72	244.44	0.96294525
2095	8f8c39a4-0bf4-4a59-88be-17434203e303	0	307	311	76.67999999999999	236.88	88.2	244.44	0.96576828
2096	8f8c39a4-0bf4-4a59-88be-17434203e303	0	312	314	91.44	236.88	99	244.44	0.96576828
2097	8f8c39a4-0bf4-4a59-88be-17434203e303	0	315	324	102.24	236.88	145.44	244.44	0.95097076
2098	8f8c39a4-0bf4-4a59-88be-17434203e303	0	325	328	149.4	236.88	164.88	244.44	0.96237785
2099	8f8c39a4-0bf4-4a59-88be-17434203e303	0	329	338	168.48	236.88	216.72	244.44	0.96237785
2100	8f8c39a4-0bf4-4a59-88be-17434203e303	0	339	341	220.67999999999998	236.88	226.79999999999998	244.44	0.9604737900000001
2101	8f8c39a4-0bf4-4a59-88be-17434203e303	0	342	351	230.39999999999998	236.88	270.36	244.44	0.9655107099999999
2102	8f8c39a4-0bf4-4a59-88be-17434203e303	0	352	360	56.16	779.04	102.6	786.24	0.9327645099999999
2103	8f8c39a4-0bf4-4a59-88be-17434203e303	0	361	362	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
2104	8f8c39a4-0bf4-4a59-88be-17434203e303	0	363	366	111.6	779.04	129.96	786.24	0.9563408699999999
2105	8f8c39a4-0bf4-4a59-88be-17434203e303	0	367	368	132.84	779.4	138.6	785.88	0.9696981800000001
2106	8f8c39a4-0bf4-4a59-88be-17434203e303	0	369	373	142.2	779.4	165.96	785.88	0.96528801
2107	8f8c39a4-0bf4-4a59-88be-17434203e303	0	374	380	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
2108	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9329644
2109	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	9	10	116.64	52.199999999999996	119.88	54	0.9290246600000001
2110	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.96574921
2111	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9620497899999999
2112	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9620497899999999
2113	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.9617203499999999
2114	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	29	34	56.879999999999995	69.84	86.03999999999999	80.28	0.96264107
2115	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	35	46	91.08	69.84	166.32	80.28	0.96165924
2116	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	47	53	172.44	69.84	215.64	83.16	0.9648503900000001
2117	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	54	60	56.879999999999995	90.72	87.84	98.28	0.95996559
2118	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	61	67	91.8	90.72	117.72	98.28	0.95996559
2119	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	68	75	121.32	90.36	151.56	98.28	0.9638355300000001
2120	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	76	86	56.879999999999995	108.72	104.03999999999999	116.28	0.93300629
2121	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	87	104	108.36	108.72	205.56	116.28	0.9180159
2122	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	105	109	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.96915558
2123	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	110	112	80.28	136.44	90.36	144.35999999999999	0.9657296
2124	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	113	122	94.32	136.79999999999998	130.32	144.35999999999999	0.9652755000000001
2125	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	123	125	134.28	136.79999999999998	144.35999999999999	144.35999999999999	0.9564086199999999
2126	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	126	134	148.68	136.79999999999998	193.68	144.35999999999999	0.9564086199999999
2127	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	135	139	196.92	136.79999999999998	218.51999999999998	144.35999999999999	0.9660361500000001
2128	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	140	151	56.519999999999996	154.44	111.96	164.16	0.96007164
2129	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	152	157	115.56	154.79999999999998	143.64	162.35999999999999	0.9602697
2130	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	158	164	147.96	154.79999999999998	174.6	162.35999999999999	0.96453445
2131	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	165	169	178.56	154.79999999999998	195.84	162.35999999999999	0.96523361
2132	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	170	177	56.519999999999996	172.44	85.32	180.35999999999999	0.9611042000000001
2133	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	178	183	88.92	172.79999999999998	117	180.35999999999999	0.96543144
2134	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	184	189	121.32	172.79999999999998	148.68	180.35999999999999	0.9650402800000001
2135	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	190	198	152.28	172.79999999999998	186.84	180.35999999999999	0.9645938900000001
2136	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	199	202	56.16	200.88	72.72	208.44	0.96847145
2137	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	203	214	76.32	200.88	129.6	210.23999999999998	0.96460747
2138	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	215	221	133.2	201.23999999999998	159.12	208.44	0.96700256
2139	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	222	226	162.35999999999999	200.88	178.56	208.44	0.9454248
2140	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	227	228	184.68	202.67999999999998	186.84	208.44	0.9454248
2141	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	229	232	190.44	202.67999999999998	208.79999999999998	208.44	0.96727463
2142	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	233	236	212.76	200.88	227.88	208.44	0.96901009
2143	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	237	245	231.12	200.88	267.12	208.44	0.9611586
2144	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	246	249	271.08	200.88	284.76	208.44	0.96550385
2145	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	250	254	288	200.88	307.08	208.44	0.95885002
2146	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	255	258	311.03999999999996	200.88	324.71999999999997	208.44	0.9693624900000001
2147	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	259	265	327.96	200.88	351.36	208.44	0.9695801500000001
2148	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	266	268	354.59999999999997	201.23999999999998	362.52	208.44	0.96754768
2149	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	269	272	365.76	200.88	379.08	208.44	0.9685888699999999
2150	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	273	280	383.03999999999996	200.88	412.91999999999996	210.23999999999998	0.9685955800000001
2151	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	281	288	56.519999999999996	218.88	84.96	226.44	0.9701402299999999
2152	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	289	292	88.2	218.88	99.72	226.44	0.9672030599999999
2153	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	293	296	102.6	219.23999999999998	117.72	226.44	0.96750122
2154	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	297	303	120.96	218.88	151.2	226.44	0.96419281
2155	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	304	306	56.879999999999995	236.88	68.39999999999999	244.44	0.9680042299999999
2156	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	307	310	72.36	236.88	87.11999999999999	244.44	0.9635405699999999
2157	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	311	315	91.08	237.23999999999998	109.08	244.44	0.96570908
2158	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	316	324	112.67999999999999	238.67999999999998	157.32	246.23999999999998	0.9676858500000001
2159	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	325	330	160.92	236.88	180.35999999999999	244.44	0.96684639
2160	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	331	336	183.6	236.88	207	246.23999999999998	0.96979614
2161	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	337	341	210.6	236.88	226.07999999999998	244.44	0.9699273700000001
2162	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	342	344	229.67999999999998	237.23999999999998	237.23999999999998	244.44	0.96983231
2163	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	345	350	240.84	237.23999999999998	261.36	246.23999999999998	0.96619308
2164	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	351	353	56.16	254.88	67.67999999999999	262.08	0.9546440900000001
2165	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	354	361	71.28	254.88	103.32	262.44	0.9546440900000001
2166	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	362	367	107.28	254.88	132.12	262.44	0.93294815
2167	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	368	371	135.72	254.51999999999998	155.16	262.44	0.92650093
2168	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	372	374	158.76	254.88	168.84	262.44	0.9209144600000001
2169	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	375	377	172.79999999999998	254.88	178.92	262.44	0.9553079200000001
2170	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	378	386	182.51999999999998	254.88	216.35999999999999	264.24	0.96728432
2171	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	387	395	56.16	779.04	102.6	786.24	0.9327645099999999
2172	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	396	397	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
2173	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	398	401	111.6	779.04	129.96	786.24	0.9563408699999999
2174	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	402	403	132.84	779.4	138.6	785.88	0.9696981800000001
2175	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	404	408	142.2	779.4	165.96	785.88	0.96528801
2176	0c762b2e-0e16-4b20-b373-0056ada4d4c6	0	409	415	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
2194	005897f9-cbb7-4fce-af15-d00824587e37	0	118	126	148.68	136.79999999999998	193.68	144.35999999999999	0.96721886
2195	005897f9-cbb7-4fce-af15-d00824587e37	0	127	131	196.92	136.79999999999998	218.51999999999998	144.35999999999999	0.96855919
2196	005897f9-cbb7-4fce-af15-d00824587e37	0	132	143	56.519999999999996	154.44	111.96	164.16	0.96724136
2197	005897f9-cbb7-4fce-af15-d00824587e37	0	144	149	115.56	154.79999999999998	143.64	162.35999999999999	0.9664456199999999
2198	005897f9-cbb7-4fce-af15-d00824587e37	0	150	156	147.96	154.79999999999998	175.32	162.35999999999999	0.9328338599999999
2199	005897f9-cbb7-4fce-af15-d00824587e37	0	157	162	179.64	154.79999999999998	200.16	162.35999999999999	0.91262268
2200	005897f9-cbb7-4fce-af15-d00824587e37	0	163	166	56.16	182.88	72.72	190.44	0.9643734700000001
2201	005897f9-cbb7-4fce-af15-d00824587e37	0	167	178	76.32	182.88	129.6	192.23999999999998	0.9643734700000001
2202	005897f9-cbb7-4fce-af15-d00824587e37	0	179	183	133.2	182.88	145.79999999999998	190.44	0.96839973
2203	005897f9-cbb7-4fce-af15-d00824587e37	0	184	185	149.4	184.68	154.07999999999998	190.44	0.9620804599999999
2204	005897f9-cbb7-4fce-af15-d00824587e37	0	186	189	157.68	182.88	173.16	192.23999999999998	0.9620804599999999
2205	005897f9-cbb7-4fce-af15-d00824587e37	0	190	194	176.76	182.88	193.68	190.44	0.96880875
2206	005897f9-cbb7-4fce-af15-d00824587e37	0	195	201	197.28	182.88	220.67999999999998	190.44	0.96291489
2207	005897f9-cbb7-4fce-af15-d00824587e37	0	202	208	224.28	184.68	254.16	192.23999999999998	0.96885277
2208	005897f9-cbb7-4fce-af15-d00824587e37	0	209	211	257.76	182.88	264.24	190.07999999999998	0.95694626
2209	005897f9-cbb7-4fce-af15-d00824587e37	0	212	214	268.2	184.68	278.28	190.44	0.9322410600000001
2210	005897f9-cbb7-4fce-af15-d00824587e37	0	215	228	282.24	182.88	343.08	190.44	0.91637596
2211	005897f9-cbb7-4fce-af15-d00824587e37	0	229	233	346.68	184.68	366.12	190.44	0.96741081
2212	005897f9-cbb7-4fce-af15-d00824587e37	0	234	238	369.71999999999997	182.88	389.88	190.44	0.9684596999999999
2213	005897f9-cbb7-4fce-af15-d00824587e37	0	239	245	393.12	182.88	418.68	192.23999999999998	0.9673912
2214	005897f9-cbb7-4fce-af15-d00824587e37	0	246	254	56.519999999999996	200.88	87.47999999999999	208.44	0.96906677
2215	005897f9-cbb7-4fce-af15-d00824587e37	0	255	257	56.879999999999995	218.88	68.39999999999999	226.44	0.96721619
2216	005897f9-cbb7-4fce-af15-d00824587e37	0	258	267	72.36	218.88	121.67999999999999	226.44	0.96182419
2217	005897f9-cbb7-4fce-af15-d00824587e37	0	268	272	124.92	218.88	141.48	226.44	0.96182419
2218	005897f9-cbb7-4fce-af15-d00824587e37	0	273	276	144.35999999999999	218.88	157.68	226.44	0.9676257300000001
2219	005897f9-cbb7-4fce-af15-d00824587e37	0	277	283	161.28	218.88	185.76	226.44	0.96563797
2220	005897f9-cbb7-4fce-af15-d00824587e37	0	284	288	189	220.67999999999998	209.88	226.44	0.96673302
2221	005897f9-cbb7-4fce-af15-d00824587e37	0	289	290	213.84	220.67999999999998	218.51999999999998	226.44	0.96683441
2222	005897f9-cbb7-4fce-af15-d00824587e37	0	291	294	222.12	218.88	235.44	226.44	0.96683441
2223	005897f9-cbb7-4fce-af15-d00824587e37	0	295	299	239.04	220.67999999999998	256.68	228.23999999999998	0.94722946
2224	005897f9-cbb7-4fce-af15-d00824587e37	0	300	308	56.16	779.04	102.6	786.24	0.9327645099999999
2225	005897f9-cbb7-4fce-af15-d00824587e37	0	309	310	105.83999999999999	782.64	108.36	784.0799999999999	0.91996506
2226	005897f9-cbb7-4fce-af15-d00824587e37	0	311	314	111.6	779.04	129.96	786.24	0.9563408699999999
2227	005897f9-cbb7-4fce-af15-d00824587e37	0	315	316	132.84	779.4	138.6	785.88	0.9696981800000001
2228	005897f9-cbb7-4fce-af15-d00824587e37	0	317	321	142.2	779.4	165.96	785.88	0.96528801
2229	005897f9-cbb7-4fce-af15-d00824587e37	0	322	328	169.2	779.04	207.35999999999999	786.24	0.9669410700000001
2230	a90b75d7-46a2-4770-81da-aca9d369d5df	0	0	8	56.519999999999996	47.879999999999995	112.67999999999999	56.519999999999996	0.9252815200000001
2231	a90b75d7-46a2-4770-81da-aca9d369d5df	0	9	10	116.64	52.199999999999996	119.88	54	0.90853508
2232	a90b75d7-46a2-4770-81da-aca9d369d5df	0	11	14	124.19999999999999	47.879999999999995	146.16	56.519999999999996	0.9604008500000001
2233	a90b75d7-46a2-4770-81da-aca9d369d5df	0	15	16	149.76	48.239999999999995	157.32	56.16	0.9516628300000001
2234	a90b75d7-46a2-4770-81da-aca9d369d5df	0	17	21	161.28	48.239999999999995	190.07999999999998	56.16	0.9493257900000001
2235	a90b75d7-46a2-4770-81da-aca9d369d5df	0	22	28	194.4	47.879999999999995	240.84	56.519999999999996	0.95979477
2236	a90b75d7-46a2-4770-81da-aca9d369d5df	0	29	40	56.879999999999995	69.84	132.12	80.28	0.96538483
2237	a90b75d7-46a2-4770-81da-aca9d369d5df	0	41	49	138.24	69.84	197.64	80.28	0.96123589
2238	a90b75d7-46a2-4770-81da-aca9d369d5df	0	50	56	56.879999999999995	90.72	87.84	98.28	0.96382385
2239	a90b75d7-46a2-4770-81da-aca9d369d5df	0	57	63	91.8	90.72	117.72	98.28	0.96382385
2240	a90b75d7-46a2-4770-81da-aca9d369d5df	0	64	71	121.32	90.36	151.56	98.28	0.96977417
2241	a90b75d7-46a2-4770-81da-aca9d369d5df	0	72	82	56.879999999999995	108.72	104.03999999999999	116.28	0.92622147
2242	a90b75d7-46a2-4770-81da-aca9d369d5df	0	83	100	108.36	108.72	205.56	116.28	0.91207901
2243	a90b75d7-46a2-4770-81da-aca9d369d5df	0	101	105	56.879999999999995	136.79999999999998	76.67999999999999	144.35999999999999	0.96909218
2244	a90b75d7-46a2-4770-81da-aca9d369d5df	0	106	108	80.28	136.44	90.36	144.35999999999999	0.96978676
2245	a90b75d7-46a2-4770-81da-aca9d369d5df	0	109	116	94.32	136.79999999999998	125.28	146.16	0.96618622
2246	a90b75d7-46a2-4770-81da-aca9d369d5df	0	117	119	129.96	136.79999999999998	139.32	144	0.95655884
2247	a90b75d7-46a2-4770-81da-aca9d369d5df	0	120	128	143.64	136.79999999999998	188.64	144.35999999999999	0.95655884
2248	a90b75d7-46a2-4770-81da-aca9d369d5df	0	129	133	191.88	136.79999999999998	213.48	144.35999999999999	0.96782631
2249	a90b75d7-46a2-4770-81da-aca9d369d5df	0	134	145	56.879999999999995	164.88	105.47999999999999	172.44	0.96205513
2250	a90b75d7-46a2-4770-81da-aca9d369d5df	0	146	149	108.72	166.68	126	172.44	0.96304298
2251	a90b75d7-46a2-4770-81da-aca9d369d5df	0	150	158	129.96	164.88	166.68	172.44	0.96304298
2252	a90b75d7-46a2-4770-81da-aca9d369d5df	0	159	161	170.64	164.88	177.12	172.07999999999998	0.96499191
2253	a90b75d7-46a2-4770-81da-aca9d369d5df	0	162	172	180.72	164.88	228.23999999999998	172.44	0.96266373
2254	a90b75d7-46a2-4770-81da-aca9d369d5df	0	173	178	232.2	164.88	256.32	172.44	0.96685638
2255	a90b75d7-46a2-4770-81da-aca9d369d5df	0	179	180	259.92	166.68	264.59999999999997	172.44	0.96920975
2256	a90b75d7-46a2-4770-81da-aca9d369d5df	0	181	188	268.2	164.88	302.76	174.23999999999998	0.96579971
2257	a90b75d7-46a2-4770-81da-aca9d369d5df	0	189	194	306.36	164.88	325.44	172.44	0.96711868
2258	a90b75d7-46a2-4770-81da-aca9d369d5df	0	195	197	328.68	165.23999999999998	336.59999999999997	172.44	0.94791237
2259	a90b75d7-46a2-4770-81da-aca9d369d5df	0	198	199	343.08	166.68	344.88	172.44	0.94791237
2260	a90b75d7-46a2-4770-81da-aca9d369d5df	0	200	210	347.76	164.88	398.52	172.44	0.96319946
2261	a90b75d7-46a2-4770-81da-aca9d369d5df	0	211	214	56.16	182.88	72.72	190.44	0.9674430099999999
2262	a90b75d7-46a2-4770-81da-aca9d369d5df	0	215	221	76.32	184.68	105.47999999999999	190.44	0.9663286600000001
2263	a90b75d7-46a2-4770-81da-aca9d369d5df	0	222	227	109.08	182.88	135	190.44	0.96042229
2264	a90b75d7-46a2-4770-81da-aca9d369d5df	0	228	231	138.96	183.23999999999998	151.92	190.44	0.9696986400000001
2265	a90b75d7-46a2-4770-81da-aca9d369d5df	0	232	234	155.16	183.23999999999998	162.72	190.44	0.9677563499999999
2266	a90b75d7-46a2-4770-81da-aca9d369d5df	0	235	237	166.68	182.88	176.76	190.44	0.96563759
2267	a90b75d7-46a2-4770-81da-aca9d369d5df	0	238	243	180.72	182.88	209.88	190.44	0.9592018899999999
2268	a90b75d7-46a2-4770-81da-aca9d369d5df	0	244	247	213.84	182.88	229.32	190.44	0.9625138099999999
2269	a90b75d7-46a2-4770-81da-aca9d369d5df	0	248	250	233.28	182.88	239.39999999999998	190.44	0.96142441
2270	a90b75d7-46a2-4770-81da-aca9d369d5df	0	251	254	243.35999999999999	183.23999999999998	256.32	190.44	0.96655281
2271	a90b75d7-46a2-4770-81da-aca9d369d5df	0	255	260	259.92	182.88	289.44	190.44	0.9680411499999999
2272	a90b75d7-46a2-4770-81da-aca9d369d5df	0	261	266	293.4	182.88	314.64	190.44	0.96887947
2273	a90b75d7-46a2-4770-81da-aca9d369d5df	0	267	275	56.16	779.04	102.6	786.24	0.9269371
2274	a90b75d7-46a2-4770-81da-aca9d369d5df	0	276	277	105.83999999999999	782.64	108.36	784.0799999999999	0.9269371
2275	a90b75d7-46a2-4770-81da-aca9d369d5df	0	278	281	111.6	779.04	129.96	786.24	0.96533958
2276	a90b75d7-46a2-4770-81da-aca9d369d5df	0	282	283	132.84	779.4	138.6	785.88	0.96432167
2277	a90b75d7-46a2-4770-81da-aca9d369d5df	0	284	288	142.2	779.4	165.96	785.88	0.94789612
2278	a90b75d7-46a2-4770-81da-aca9d369d5df	0	289	295	169.2	779.04	207.35999999999999	786.24	0.9598123900000001
\.


--
-- Data for Name: organization; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.organization (id, name, kind, created_at) FROM stdin;
506fb6a2-277a-4e89-9201-98e9b2b2c35d	Mumbai Police	police	2026-12-13 19:01:27.703481+00
66224de5-312f-4839-aa3c-220719b9e554	Public Prosecutor's Office, Mumbai	prosecution	2026-12-13 19:01:27.703481+00
3eb2680d-13e5-4f40-9875-a40148a97ef5	Regional Forensic Science Laboratory, Mumbai	forensic	2026-12-14 01:56:33.296116+00
69f8b825-e102-4a96-a25d-6b9714180eb6	Metropolitan Magistrate Courts, Mumbai	court	2026-12-14 01:56:33.296116+00
\.


--
-- Data for Name: party; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.party (id, case_id, role, display_name, aadhaar_last4, ncrb_reference, external_reference, recorded_by, recorded_at, withdrawn_by, withdrawn_at) FROM stdin;
a85718cf-a3bb-45f8-a316-51b7d3a2ca8f	6113afa2-2e96-41a5-b843-4c50f0285815	complainant	Ramesh Gawde	4821	\N	\N	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.951389+00	\N	\N
33a6a211-897c-48d8-b01e-028035d56030	6113afa2-2e96-41a5-b843-4c50f0285815	witness	Sushila Tambe	\N	\N	\N	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.969361+00	\N	\N
e40a98ac-faa5-4d7f-b594-029e4c4180c8	6113afa2-2e96-41a5-b843-4c50f0285815	accused	Vijay Salunkhe	\N	\N	Station record 118/2026	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:07.985286+00	\N	\N
ab0ecd09-4013-4701-bff3-5f780dc5126e	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	complainant	Sunita Bhoir	\N	\N	\N	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:19.386334+00	\N	\N
ad68eb25-7afc-4143-ac02-0d1237914108	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	witness	Dinesh Mhatre	\N	\N	\N	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:19.40218+00	\N	\N
37d4ef91-26af-40e4-8053-992967e32a5c	589797f6-d2e6-4093-bdfd-edbfcb46480a	complainant	Fatima Ansari	\N	\N	\N	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:32.524893+00	\N	\N
039657c8-8875-4b0b-a6dc-9e1d4b6a5142	42a14bbb-2edb-44ce-8aa3-67e938c9a303	complainant	Prakash Shinde	\N	\N	\N	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.833694+00	\N	\N
75908d59-b52b-42ed-a885-09aa8429d925	42a14bbb-2edb-44ce-8aa3-67e938c9a303	witness	Anita Lokhande	\N	\N	\N	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.848814+00	\N	\N
f762c0ed-3b9a-4bad-853a-2338fa0d5370	42a14bbb-2edb-44ce-8aa3-67e938c9a303	accused	Kishor Bhosale	\N	\N	\N	6f19135b-7bf4-4dcd-9dea-520b76c424bd	2026-12-19 22:15:43.863633+00	\N	\N
\.


--
-- Data for Name: passkey_credential; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.passkey_credential (id, user_id, credential_id, public_key, sign_count, name, created_at, last_used_at) FROM stdin;
\.


--
-- Data for Name: password_reset; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.password_reset (token_hash, user_id, expires_at) FROM stdin;
\.


--
-- Data for Name: policy_decision; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.policy_decision (seq, decided_at, subject_user_id, subject_post_id, resource_type, resource_id, action, effect, policy_id, policy_version, rule_id, correlation_id) FROM stdin;
1	2026-12-14 02:22:21.116182+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a7a3517638c8424d896832ca3fb23321
3	2026-12-14 02:22:21.192954+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	2c3cc42cdab24c0198af70c1cdb35219
4	2026-12-14 02:22:21.22196+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d74fe8e798284c57af81e452f03ad61d
5	2026-12-14 02:22:21.243096+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	d259ce80-d644-46c0-9a51-637bc15e7ac6	supervision.counts	allow	ordin.capabilities	1	exploring-administrator:supervision.counts	3299deab7ba540cea00f33dd50881c5b
6	2026-12-14 05:00:20.064877+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	967ce174996942c593c14c96a43d7253
8	2026-12-14 05:00:20.159148+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bd51590f228141309e200c2770a9b7f5
9	2026-12-14 05:00:20.190245+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7450e5b7fd8f45a789cba53602e2e257
10	2026-12-14 05:00:20.228393+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	d259ce80-d644-46c0-9a51-637bc15e7ac6	supervision.counts	allow	ordin.capabilities	2	exploring-administrator:supervision.counts	4c0d869b3775414aa4ba1d15b893bf54
11	2026-12-14 05:00:33.677665+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0cf3ec12f00f464d959b7a9e56d2659e
12	2026-12-14 05:00:33.719981+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	c2466410f6024fa0a83b267971cb4e1e
13	2026-12-14 05:08:55.334305+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	fe3ecbeae5724d5a850df932c9e71d15
14	2026-12-14 05:08:55.334305+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	document.upload	allow	ordin.capabilities	2	exploring-administrator:document.upload	fe3ecbeae5724d5a850df932c9e71d15
15	2026-12-14 05:08:57.192788+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e5a05f3085934d2581c0deb82faa303f
16	2026-12-14 05:08:57.427763+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	71b4481cc32d4196ae79f775bf99f7d4
17	2026-12-14 05:08:57.423583+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7f44db8b3b034012bc86ae1733774269
18	2026-12-14 05:08:57.462777+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	31952863fca04a328b78a98aeca88f2c
19	2026-12-14 05:08:57.471119+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b51361ee2ad14fcbae194f1ed46b0fe2
20	2026-12-14 05:08:57.477875+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	096773c146a14caa9381da2c27746f41
21	2026-12-14 05:08:57.547135+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bd18596fd9674b0297ecd3c4875bfd2b
22	2026-12-14 05:08:58.101467+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6bf733c94a1b4295a4aaf2e0f81da3ba
23	2026-12-14 05:08:58.220707+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	eba10c2b161d49c9a5377b912c42f73d
24	2026-12-14 05:08:58.220032+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f8637314b933462f8e0e6db93196c3aa
25	2026-12-14 05:08:58.22344+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	be7b29252c00410eae4482001b539125
26	2026-12-14 05:08:58.225411+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9b916b46cb1744e5b0b065a0e1cbbbe5
27	2026-12-14 05:08:58.226915+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	27b14cfe08574cf4a0c12fe12b879aa8
28	2026-12-14 05:08:58.34888+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d578274bdee745509c8ebad032a20768
29	2026-12-14 05:08:58.525589+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7cd33a64a9b240abb55753a69fc88894
30	2026-12-14 05:09:14.481148+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	07aeec385efd4d96985906f51cba18a8
31	2026-12-14 05:09:14.650465+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3081401d2c3b48d098c8d8faefde6446
32	2026-12-14 05:09:14.806633+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	20461c8145a54529b22a97661961afc6
33	2026-12-14 05:09:14.81498+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	67eaf05a5a2047d2bbcfee1fc2163f80
34	2026-12-14 05:09:14.827713+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d8799378973047ce93c02c62cbd1aff6
35	2026-12-14 05:09:14.824725+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	46b5d5bf0fd541f8a7f8e43fb5ba7848
36	2026-12-14 05:09:14.932882+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ba6b9b01c0664eb180ec594ba1b5e0f3
37	2026-12-14 05:09:15.095388+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1c80488cd585401791f5578f9430a9ea
38	2026-12-14 05:09:59.734986+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	02a35cf2dd1c474987d15a3737c57ded
39	2026-12-14 05:09:59.774517+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1a9b7bc0d812485eb8adedd212a43d1c
54	2026-12-14 05:13:14.42639+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b03aa9444443426d849b16019a06db6e
59	2026-12-14 05:13:14.658674+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	84993140bc3747d4a926a2ebf4f672bb
66	2026-12-14 05:13:18.843394+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a9fdd85625514b7a8acd3960dcc08d88
72	2026-12-14 05:13:19.068587+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e393f3bf080640458711edc012f0497e
73	2026-12-14 05:13:23.201301+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f0468c16f29142e29f8b8dc396a62cf1
74	2026-12-14 05:13:23.201301+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	document.redact	allow	ordin.capabilities	2	exploring-administrator:document.redact	f0468c16f29142e29f8b8dc396a62cf1
79	2026-12-14 05:13:23.708989+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	36b8df71e98c40aaa3173f558ecf5fb7
85	2026-12-14 05:13:33.048178+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	edd15540f37344ba9030a7d0fdece942
92	2026-12-14 05:13:38.493067+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	548ec079f539479e9bc9077b4ad7bf91
99	2026-12-14 05:13:43.321621+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ecf9e1617f6f460fafc4c268a640fbb1
100	2026-12-14 05:13:43.321621+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	2	exploring-administrator:case.move	ecf9e1617f6f460fafc4c268a640fbb1
112	2026-12-14 05:13:47.786211+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bedcfe976aaa4681b21ae3c6fa7d5725
113	2026-12-14 05:13:47.786211+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	2	exploring-administrator:case.assign	bedcfe976aaa4681b21ae3c6fa7d5725
40	2026-12-14 05:09:59.822102+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e3da312708fa473fad5e5a65117049b8
46	2026-12-14 05:10:00.018467+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b35883438cdc4623bf560cf7408962c4
51	2026-12-14 05:13:06.209344+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	c893e154acfa410184a1999a6679125e
57	2026-12-14 05:13:14.650728+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	374b72afcda546d687c843f46718b15f
61	2026-12-14 05:13:14.738906+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	578eef9504d143448e4481f22b9138e0
67	2026-12-14 05:13:18.846704+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9036f9a24bc0421eae7d9441ddd9d975
71	2026-12-14 05:13:18.987639+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	2ae3c936c42b43a5a7ebebb9c5bffbf2
77	2026-12-14 05:13:23.709914+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	8c149748b46c4c78b6263ae78cfdee50
80	2026-12-14 05:13:23.75927+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d213c4989ad947deaa92ab47db58bb0e
86	2026-12-14 05:13:33.070402+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	105448d4df6f458fa0d6549e933ac755
87	2026-12-14 05:13:33.144567+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f418fc724d9541b3a65d9c6634373fff
89	2026-12-14 05:13:38.415775+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	c37933b4ac264cee9ab5a037c93b983a
103	2026-12-14 05:13:47.587451+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	458b350e81474c88a26239ad4c1c4af3
104	2026-12-14 05:13:47.587451+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	2	exploring-administrator:case.move	458b350e81474c88a26239ad4c1c4af3
106	2026-12-14 05:13:47.729087+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0c1ad1b8b39e42dca2c3061261a2ef7f
41	2026-12-14 05:09:59.824313+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0c029b45da14409b8a30beba899de6e8
44	2026-12-14 05:09:59.882253+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	2e8b369dfb29466cb53f9238df9762f8
53	2026-12-14 05:13:06.309177+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	d259ce80-d644-46c0-9a51-637bc15e7ac6	supervision.counts	allow	ordin.capabilities	2	exploring-administrator:supervision.counts	71a5374359f64f0b8ae37f77fd4e3c1c
55	2026-12-14 05:13:14.614185+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9af22fa1826645128aae9b7e8e25a787
60	2026-12-14 05:13:14.715059+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1301b0f203d94d56a310a55e902e3928
63	2026-12-14 05:13:18.789891+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0d70c46ec1854abf81d5ab4cc60cd107
68	2026-12-14 05:13:18.852799+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	42dcde41a3054cdb97241e7ceb50f8bd
78	2026-12-14 05:13:23.711696+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	c22ae85c82634b2ea6785ab3736e9123
83	2026-12-14 05:13:33.026295+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	61b75377c9294bcf894fa2705994cf65
93	2026-12-14 05:13:38.515978+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	d259ce80-d644-46c0-9a51-637bc15e7ac6	supervision.counts	allow	ordin.capabilities	2	exploring-administrator:supervision.counts	af933c1d3a784f078138b11ff37979d3
97	2026-12-14 05:13:43.3026+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	5990d97c775a4344b0f2782039be2aa3
105	2026-12-14 05:13:47.671846+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	00c4f9added54553a78b363efeed280c
108	2026-12-14 05:13:47.737887+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	90fd91fd4a7546aabd990f2f21841114
109	2026-12-14 05:13:47.737887+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	2	exploring-administrator:case.move	90fd91fd4a7546aabd990f2f21841114
42	2026-12-14 05:09:59.820625+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9bfdf9632b9f4a949e1cf9ba0cf253ff
45	2026-12-14 05:09:59.911401+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	704e272075044324821650a26c6c6cc3
48	2026-12-14 05:12:40.719149+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	review	allow	ordin.review	2	exploring-administrator	bf2595ada3e2416e8c1163973e4e6cfb
49	2026-12-14 05:13:06.154409+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	8519ffcd54674d3aadc1a0ae2a299d45
56	2026-12-14 05:13:14.651899+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e3c44f4c72e043c084e87d6e52bcc831
62	2026-12-14 05:13:14.83339+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	abf3666577c94d85907efbed81bc8a72
64	2026-12-14 05:13:18.836569+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9a1c4542072d4554a4b0823db154d746
81	2026-12-14 05:13:23.829124+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6fc8c97fa6304cfd9121d335297efb51
94	2026-12-14 05:13:43.242017+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	161d90373af1458dbf146c77c33bd114
98	2026-12-14 05:13:43.309329+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	be2b4a08187a4da68a7d4c9f036f9430
107	2026-12-14 05:13:47.736914+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ff2af93ca0d04d72ad1374bfb4af1e9d
43	2026-12-14 05:09:59.831029+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ae44f3ab9ed14055b6e393423d5bb2c5
47	2026-12-14 05:12:40.516468+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	review	allow	ordin.review	2	exploring-administrator	085089cc1c2d42ee81703f0cd393fa21
52	2026-12-14 05:13:06.256773+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	df6a4edeab114b109c0645d4c04f4a4c
58	2026-12-14 05:13:14.65385+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1a33ba9fc2484b81aaf39aa164de154b
65	2026-12-14 05:13:18.841603+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	fd15591905c443aaac5602d6e2706f4c
69	2026-12-14 05:13:18.940048+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6ccd28382d8549669c78a62111f191bd
70	2026-12-14 05:13:18.940048+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	document.redact	allow	ordin.capabilities	2	exploring-administrator:document.redact	6ccd28382d8549669c78a62111f191bd
75	2026-12-14 05:13:23.634917+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	c974a2d1b59044c49e606a191a358322
76	2026-12-14 05:13:23.703882+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	db8f682671b4480dbcd9d808e9a76d00
82	2026-12-14 05:13:29.627995+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6fbb731ff86942c390a527c912d3d66d
84	2026-12-14 05:13:33.025745+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f013b9b8888a4251afc920baafa366a0
88	2026-12-14 05:13:33.144783+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7deede43177940b5857f09379a68f625
91	2026-12-14 05:13:38.472722+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	8032492b135346d39e86fde2424d540b
95	2026-12-14 05:13:43.301725+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	91279d42f45b42e0be8024803f38ae75
101	2026-12-14 05:13:43.365526+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	5e8182e93fff4233a04cb449a1f3d195
102	2026-12-14 05:13:43.365526+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	2	exploring-administrator:case.assign	5e8182e93fff4233a04cb449a1f3d195
110	2026-12-14 05:13:47.736239+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f2ae76721b804ff6943662205aa5c165
114	2026-12-14 05:14:25.036024+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	41390e015a594f1198e67868d3f46f22
115	2026-12-14 05:14:25.106216+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	96fb0a2c4d4d4579bd6000dcb722d6e7
116	2026-12-14 05:14:25.107176+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f8408257844e4d228ff44dc2661f3790
117	2026-12-14 05:14:25.106798+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	479146bf002b4b14ae83fc92db22eadc
118	2026-12-14 05:14:25.108982+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	76818ee1b90b4b508fa6a5cf75fcaec4
119	2026-12-14 05:14:25.124109+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a0fe6e0479bd4977b0fa8d97323b3340
120	2026-12-14 05:14:25.171174+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7365914bb8ae4856b7789bbbbb515c50
121	2026-12-14 05:14:25.198276+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	683893576426430da94db4c62353c452
122	2026-12-14 05:14:25.277087+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	2e9e446087c44686893ced4c9dd5637a
123	2026-12-14 05:14:34.246402+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9a950725a6d7412dab2e396e460f2f76
124	2026-12-14 05:14:34.246402+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	9a950725a6d7412dab2e396e460f2f76
125	2026-12-14 05:14:34.332583+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d7f1547b0bb94301a6779696505fad9e
126	2026-12-14 05:14:34.379102+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3cd9522b6c324748be21b003d3020692
127	2026-12-14 05:14:34.486098+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9c398990ae3b450a9c7b07fbdd5f698e
128	2026-12-14 05:14:34.526942+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f8734b6976784316adada39d5f55527e
129	2026-12-14 05:14:34.494613+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	4091606818ab4923b254137146c263ff
130	2026-12-14 05:14:34.565923+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	11e53f44aad7443da17af7a6c467fe79
131	2026-12-14 05:14:34.643348+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bde9b2e95a644469912c0997520e2e30
132	2026-12-14 05:14:34.691908+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	603952a49844472099c09cb3485eb865
133	2026-12-14 05:14:34.794886+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f7c9d3476d86481e88abc29d10b8d1a0
134	2026-12-14 05:14:38.63969+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a37e91b8df814d16a0fca5ae57e0f58b
135	2026-12-14 05:14:38.71178+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6e95a90a3a8c449498df6bd319b2ed1a
143	2026-12-14 05:14:40.929667+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3e4ce2c02983413488a878da59a58253
144	2026-12-14 05:14:40.929667+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	3e4ce2c02983413488a878da59a58253
146	2026-12-14 05:14:41.081678+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	228e80e8b27e4666abc65d10a1cb0b82
153	2026-12-14 05:14:41.232975+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	beee73a689614de0a52de462d3c283fc
157	2026-12-14 05:14:43.371671+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	cc05b69ed1e74b1493484a98f425268d
161	2026-12-14 05:14:43.474603+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	394b33ad35c44c6bbeae142f358a507b
165	2026-12-14 05:14:45.450257+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b0107a49e2914ee79680da0fab4ce942
167	2026-12-14 05:14:45.513238+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bc32aeba5ca54e5fab568569bb76ab2d
173	2026-12-14 05:14:45.701419+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	fdf34661065543abb56777c8fa8e42dd
178	2026-12-14 05:14:48.162644+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e7e06999ae4a4de4a82c94f2c8664be0
183	2026-12-14 05:14:51.411933+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3e8f7636215d4192a384c7ccb66d4d7e
184	2026-12-14 05:14:51.411933+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	3e8f7636215d4192a384c7ccb66d4d7e
190	2026-12-14 05:14:51.561188+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	41fef5ee2d994c0798ae0183a2b35cdd
136	2026-12-14 05:14:38.720438+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ca57251441c24f619476a1962a3b96a4
147	2026-12-14 05:14:41.079232+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	65c05eab9a5e4d409347a8ed6a76e217
156	2026-12-14 05:14:43.37267+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	02f321ab05da4bd5acc11967beec12db
160	2026-12-14 05:14:43.428671+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	8171e39123b346668d7f8c5248b78dae
168	2026-12-14 05:14:45.522181+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	725d775eac1b49c09baeecad6d17d07f
171	2026-12-14 05:14:45.596257+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	46868ae77ad24c1894a54afa79e66209
174	2026-12-14 05:14:48.087162+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9a96b389157a41d290a3d8ddfdd6be14
177	2026-12-14 05:14:48.161267+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7915f7752c3e4dc1bd74c1a25550dcf0
180	2026-12-14 05:14:48.211896+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	dd7e05ea4b9d4423b72026e80161d0ab
186	2026-12-14 05:14:51.552107+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ef573f33aa1b4d3aa24943e5247eaa03
191	2026-12-14 05:14:51.60912+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7be0408c798b4811bba524c6a57d1957
137	2026-12-14 05:14:38.714953+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1f03aaa4581e4b89a6071d2551e0bcc1
142	2026-12-14 05:14:38.906358+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ec4024d55d4842bc9d07fcbc1b6d9376
150	2026-12-14 05:14:41.103491+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	50b9f733050543689b2e1f12effaf860
154	2026-12-14 05:14:43.303074+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	5f4d9de824c64eac9bf179de00e68e84
159	2026-12-14 05:14:43.37867+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3b6fa80eb9c147b68ebeae03c1a4d3dc
163	2026-12-14 05:14:45.356357+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0344aa5a44b34a908b81a5c69245ce5a
164	2026-12-14 05:14:45.356357+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	0344aa5a44b34a908b81a5c69245ce5a
166	2026-12-14 05:14:45.512944+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6ad3da21e32d4796a36ee4023f1b6a3c
179	2026-12-14 05:14:48.156934+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e85e0c2854034c02b18cef517244c610
181	2026-12-14 05:14:48.237788+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	454ea31eaa6d45b389bdda019a81fc54
185	2026-12-14 05:14:51.480725+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	aa399d2a51a34ccaab18198f8119f4da
188	2026-12-14 05:14:51.555841+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6e85425f874e43bb9831ee462925ab87
193	2026-12-14 05:14:51.706689+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	865da508bd954635b975b6218a70a031
138	2026-12-14 05:14:38.725965+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	38ecf0d5ed6b4b349cf723e576f50ec4
140	2026-12-14 05:14:38.778928+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bb2a9c10eb514c1692b4a509df0b8021
148	2026-12-14 05:14:41.080765+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a12875e6ddc648b19d4292e523c935e6
152	2026-12-14 05:14:41.171636+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3bccdbdee0ae41158d075b7b27430400
155	2026-12-14 05:14:43.372441+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3f2020308d064912ba11342da0cc5a23
169	2026-12-14 05:14:45.519759+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0881824d7f32456fbaa34dd4ccedf3ee
172	2026-12-14 05:14:45.62262+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	04ac6257f96a451f883e4f5c96dcdd6a
176	2026-12-14 05:14:48.150217+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	95e818a4707546d0bf046ef5ad67cf80
189	2026-12-14 05:14:51.552706+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e7c517cfec68432593968b334b13cae0
192	2026-12-14 05:14:51.629539+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	74c950a3b6a444b5b362d2fc85b84f36
139	2026-12-14 05:14:38.726253+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	813fd9c32e6a4480a436d4ba5e322e19
141	2026-12-14 05:14:38.805423+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	54c156fd14694940a1783f6928b881b0
145	2026-12-14 05:14:41.008742+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	4e40d3138bb94173a47026e7e2c0719d
149	2026-12-14 05:14:41.095717+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	eb6033f61df44c2faf1e93479da1b382
151	2026-12-14 05:14:41.145255+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6a9352591955403e8963fea8865fbbd3
158	2026-12-14 05:14:43.371437+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	5559f1de70264a6c9bd421fe37dba2c8
162	2026-12-14 05:14:43.545655+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e61df62e5e644be6916ecd072d8cfdb6
170	2026-12-14 05:14:45.528914+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6ce52fadffcc4a02a2c97a7d876e0b0d
175	2026-12-14 05:14:48.147483+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	29cc33bef24a47b4ac86b4b3017d90c8
182	2026-12-14 05:14:48.311566+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	45880742c2c14335809703e149c2f5b9
187	2026-12-14 05:14:51.553744+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ec214b089ae9440fa1b384620c79da24
194	2026-12-14 05:14:54.00924+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	127bfb0ed62d451db1febc6a708b9761
195	2026-12-14 05:14:54.074201+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f58afb7afe2a487d9e49f8ea6d1946cf
196	2026-12-14 05:14:54.07774+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b0b32a2f858041f98780c95a5573464e
197	2026-12-14 05:14:54.074531+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	07fcd34bde1341c89f7a9de662fdbfa3
198	2026-12-14 05:14:54.079138+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6c17aea7b5db48c789b2d3bcae3758b9
199	2026-12-14 05:14:54.082635+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	95076eca6f894be1a1da5dc26063eec3
200	2026-12-14 05:14:54.127909+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1b6dd2fd05584e4ca8860986ab43e655
201	2026-12-14 05:14:54.153736+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b2eeeb19594847e8acd5d6e3cfa35361
202	2026-12-14 05:14:54.235451+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9291dc753d494ec4b703b3a3dcff2346
203	2026-12-14 05:14:56.697308+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	72ce578962fa4ca78a7413c21ae4789c
204	2026-12-14 05:14:56.697308+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	72ce578962fa4ca78a7413c21ae4789c
205	2026-12-14 05:14:56.774112+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	8e15c443905746b5ba2b218253208ec1
206	2026-12-14 05:14:56.904003+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	5b8ee0dec8ec430ab866e692c7801f90
207	2026-12-14 05:14:56.923798+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d5c23072f137406cb237f3480bd71323
208	2026-12-14 05:14:56.922113+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	218bd4f72f5746e09c7bfd3ffd0ea6df
209	2026-12-14 05:14:56.925748+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	2e596a64f6b84718982fb5cdf30c9313
210	2026-12-14 05:14:56.923846+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6b4fcecc4d6543ed8aeee1059f86c3c2
211	2026-12-14 05:14:56.979019+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1a391e9a6a5e419cbff6c4b806136814
212	2026-12-14 05:14:56.996552+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	208255ef68c04b2494a432d0b3a1a4ef
213	2026-12-14 05:14:57.077215+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d7a5ec922a4f460cb90cf9fe03128cf9
214	2026-12-14 05:14:59.859225+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0fc3e507e8654244abda82bdb905559f
215	2026-12-14 05:14:59.920392+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0abce1d0fade4982996727d9855771fc
216	2026-12-14 05:14:59.925395+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	23fba3e6f54f4a0da4c5b6f6e781f7ff
217	2026-12-14 05:14:59.917155+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0aefe03efe7d4a72ba12b457a64a9dda
218	2026-12-14 05:14:59.918077+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	2ea6b63d13034d029c46836f2958770f
219	2026-12-14 05:14:59.931325+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7b286f9282724355b3294daf61547a5e
220	2026-12-14 05:14:59.975938+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	724c7ea46a7b4a69950c9bf30202a401
221	2026-12-14 05:15:00.013055+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	debc65070d97442f826b112a4d487901
225	2026-12-14 05:15:03.413726+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bd25950854f74927afc44cfa69aaa7eb
229	2026-12-14 05:15:03.493931+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9c55cf4e7f2f4c3bba268b53d9ad5713
231	2026-12-14 05:15:03.574657+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	541fa5104d1b4a6895fb70debd1be5a0
237	2026-12-14 05:15:07.657374+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	60e15d8b8a984b8fa35bac6a9825dbaf
240	2026-12-14 05:15:07.707518+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7ee018426de049f08cc2c32c5fa337b1
247	2026-12-14 05:15:11.642701+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7f286cb9ef0d4de0864db62170d16e81
255	2026-12-14 05:15:14.730601+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	790f2c9e031546cdabedbf418c58f420
269	2026-12-14 05:15:17.039374+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	018f666f08bb42429637834f67970785
272	2026-12-14 05:15:17.116504+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bfaf972856f34d21a70f450901efaef2
277	2026-12-14 05:15:19.784917+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	90c255b0c3f74e869a88b78b1578e30b
282	2026-12-14 05:15:19.944084+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a3b42c5f0fb547389339c1b9711eef15
286	2026-12-14 05:15:22.370567+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a1b28f2b38d84ab3a9c893715ed46379
295	2026-12-14 05:15:26.147379+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e43aa87ef8da4b13b71af6671ae12f39
301	2026-12-14 05:15:26.231923+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ee54180a96a74614a78347f84af32b5f
305	2026-12-14 05:15:30.166754+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3d1b5a0e653a465ba092acea16935fbe
310	2026-12-14 05:15:30.293508+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	980b00e1953a4449baa51de5cc9a8568
314	2026-12-14 05:15:42.839997+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	cf53207b284d4b8593c58295f194fd85
319	2026-12-14 05:15:42.985179+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	12e93039b6964f8cba290896f8160fb9
323	2026-12-14 05:15:49.085759+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d8d8dedc5d894481bac34476efb177bb
328	2026-12-14 05:15:49.1622+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b030707bf96944a3aea4d8ffaea71648
222	2026-12-14 05:15:00.133158+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	03d7bb7b77954ba3a4b9c8626265e53c
226	2026-12-14 05:15:03.491293+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0ba1200139a64ff1a5275e1c34d38b06
235	2026-12-14 05:15:07.651133+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f0788390602a4cbfb0af44737114eda6
246	2026-12-14 05:15:11.6426+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bd5c7a042afc40498c5c5775182113d2
253	2026-12-14 05:15:11.855758+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	417f2b9565214da6bc50481f90cd7e46
256	2026-12-14 05:15:14.730868+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	2c5936d2a5f04e608918b7f1e2ab8034
260	2026-12-14 05:15:14.7923+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b39312c2663847f697d5919308687e2b
270	2026-12-14 05:15:17.043564+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b57a2c637db84b0cb8ddb4482fd7fd11
276	2026-12-14 05:15:19.786645+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	12593c38f7404fe49c2bffe49bd89672
280	2026-12-14 05:15:19.845742+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	864211a34ca54133b7468392c4fa3066
288	2026-12-14 05:15:22.398311+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	2220a9c3c2a3422a9b2b0e96223cbb56
291	2026-12-14 05:15:22.586521+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	20e27d9b767146f98a6457a7ecf0a982
297	2026-12-14 05:15:26.149672+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a4ccd753f5dd42d1b19ed658613d4cb3
300	2026-12-14 05:15:26.208702+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b9fcdd0d517848d784a0f32cb5542f89
307	2026-12-14 05:15:30.280937+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1131671936ed48c0aa3d387bf3ff8cf9
315	2026-12-14 05:15:42.965461+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9b4981d6a5c1467d9b4c07300cfbf732
325	2026-12-14 05:15:49.137704+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	4a83c27267a24f5ba80783d11a2183af
330	2026-12-14 05:15:49.21593+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	159b8e2e405743118db937cf9591ce84
223	2026-12-14 05:15:03.277612+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	852ef9e1fadf4385957903a61b4bd97e
224	2026-12-14 05:15:03.277612+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	852ef9e1fadf4385957903a61b4bd97e
227	2026-12-14 05:15:03.491524+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9dbe4ac355714c7391e674af8018cd0a
233	2026-12-14 05:15:03.679809+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b4612f695b4c4d1cb43ccf9b3dc3501a
236	2026-12-14 05:15:07.656012+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d5e3281cc64a41a6b676b704bf6f876a
241	2026-12-14 05:15:07.729276+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	fe946a52675b475290a5c6f985cc2a9a
245	2026-12-14 05:15:11.550561+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	92936ab6630c4a33bb56f44085859364
249	2026-12-14 05:15:11.645536+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	734946f47c30442db09e1545a6df29ce
254	2026-12-14 05:15:14.665092+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3fbf6b5e862941178ebd213ab0a425ed
259	2026-12-14 05:15:14.732033+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b3060109e75a4f23a652177921b7a1fc
263	2026-12-14 05:15:16.896326+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	80a42660c7b24970845626d2a8c03f50
264	2026-12-14 05:15:16.896326+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	80a42660c7b24970845626d2a8c03f50
266	2026-12-14 05:15:17.037225+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e5532ad2c53e4c52b9b14dbf7ae11970
271	2026-12-14 05:15:17.095338+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	327918a167944442b8aff89c561c5ee8
274	2026-12-14 05:15:19.714283+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1a496004a71a44a081d7cc655991bf52
279	2026-12-14 05:15:19.806474+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a16b252af355435d9beada49b2867fe9
283	2026-12-14 05:15:22.080106+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0e78d0474040458ea18ad15cbd8005e7
284	2026-12-14 05:15:22.080106+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	0e78d0474040458ea18ad15cbd8005e7
287	2026-12-14 05:15:22.369296+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f0478d36e80047d7938bb8c20ba26432
294	2026-12-14 05:15:26.099493+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b39de5c22379453eb6fa7857554af8a1
298	2026-12-14 05:15:26.160069+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	23b3a76ee7824ce2ad03a0328c6af77f
302	2026-12-14 05:15:26.323479+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7e3bc77cd6294ee58847aa813f956934
308	2026-12-14 05:15:30.28431+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e3fda3bdceaa4f18a2881a9792e384e9
311	2026-12-14 05:15:30.331903+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	fdf38c93a4c641f5baa1bca5b082b5d0
317	2026-12-14 05:15:42.967399+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b55d87d060f84f31a5d762ebdeed8ad4
321	2026-12-14 05:15:43.044065+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	707461fba9a64b14abec6add6c87586f
327	2026-12-14 05:15:49.138642+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	4ddd62f9e32d47fc8616162200e47e1f
329	2026-12-14 05:15:49.193503+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7508f04ca1fa4694b268c2dd2970f0f5
228	2026-12-14 05:15:03.490925+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	881fa95b388c49af907cf8d39f0ed8e9
232	2026-12-14 05:15:03.602971+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	cc24efc8d04d4f82aae7f700157b2ef1
238	2026-12-14 05:15:07.657882+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f4839d7483f54a8891cac95cc2d9a24a
242	2026-12-14 05:15:07.80976+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a540301c60da4331b5146ca8e3473798
248	2026-12-14 05:15:11.643147+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	df0c4853f8694bb3a78ea2e4e2ba7f58
251	2026-12-14 05:15:11.745367+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	26dbb90c2c204fa5a2cb62d470cf9165
258	2026-12-14 05:15:14.731324+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3b1a2e1c91674578bc19e1d125aaded1
261	2026-12-14 05:15:14.814086+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9b1be5141f134772b3623e88b63d197d
265	2026-12-14 05:15:16.96267+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	63e71932d50244d58254702d90618a03
267	2026-12-14 05:15:17.037522+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	fd85fc0d81bd462ca968a8dc9ea3645c
278	2026-12-14 05:15:19.796163+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e672466d00734af38ed608032144259f
281	2026-12-14 05:15:19.867605+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	124676d395f3485081f8da4565e1f5ab
285	2026-12-14 05:15:22.1489+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	c106adb35c0b473f9196ea3a2e159484
289	2026-12-14 05:15:22.367015+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	78189a4896c54975bf1a655bae4aeaf4
292	2026-12-14 05:15:22.605645+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f238a011b8834e6fb9a0ff4cbc8cc396
299	2026-12-14 05:15:26.149874+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	8f8317cc09a348ecb949673a6aad4d31
303	2026-12-14 05:15:30.102782+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6631701f515f4f3986c4b263e8f8c5c5
304	2026-12-14 05:15:30.102782+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	6631701f515f4f3986c4b263e8f8c5c5
306	2026-12-14 05:15:30.268277+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	edfcbaeafd81403a836852a16b7d46de
312	2026-12-14 05:15:30.363589+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	5d8585f8b89b4a48870fd71804fd78ce
318	2026-12-14 05:15:42.97453+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	84e14608d0464140a22a6dd60a9e6bdf
322	2026-12-14 05:15:43.111232+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	42911fb36a204655bd0eab25d1abaf87
326	2026-12-14 05:15:49.143695+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6f96fce9197f42c980a7664307c5bc37
331	2026-12-14 05:15:49.312471+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b83e997dfbbe4c13832cea3c30ffd676
230	2026-12-14 05:15:03.49171+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ad240d037b164fbf8260a78e5b8779a9
234	2026-12-14 05:15:07.594463+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7081cc73347f43c2bb4521641c28048b
239	2026-12-14 05:15:07.658093+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d8f0ca183c434b94bec5ba1bc9a5610e
243	2026-12-14 05:15:11.476791+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7f3a8d4de0f94800a6f075824c65a38d
244	2026-12-14 05:15:11.476791+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	field.write	allow	ordin.capabilities	2	exploring-administrator:field.write	7f3a8d4de0f94800a6f075824c65a38d
250	2026-12-14 05:15:11.645142+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e7e74ba87a064210800aaf18fdee07d1
252	2026-12-14 05:15:11.768874+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0f285d99e42249f9bdbce4521f88a207
257	2026-12-14 05:15:14.73415+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3c91c23b545f405bb3314fc54b86201f
262	2026-12-14 05:15:14.891178+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	fc0ef44689a94ebf929e0169b7fa7c48
268	2026-12-14 05:15:17.0378+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	4619eeafef544a249781fceb8552bc1d
273	2026-12-14 05:15:17.2094+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	914a1bc3d80b4306922c78b9f1a595c3
275	2026-12-14 05:15:19.784073+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	fcada751a85e40c2a436609b3dddffde
290	2026-12-14 05:15:22.464918+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	dc50a079f59e4e938024c253416e68af
293	2026-12-14 05:15:22.681331+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f6627af6f5294291b8856b5ed4172f9d
296	2026-12-14 05:15:26.149418+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	c2635e96ec8d4f0c8b136ac8d0abbe5f
309	2026-12-14 05:15:30.279298+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1cd4adf1f775439d9e5473f458dc8f5e
313	2026-12-14 05:15:30.424722+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bc2a1fb9e671499e851b1f962d5fb67b
316	2026-12-14 05:15:42.97547+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	d2a650c992e14d6fbc29190abd856595
320	2026-12-14 05:15:43.025657+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	187d6d965b394c07a58d590b67ce8ac6
324	2026-12-14 05:15:49.137956+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	c903483e2b534e5cb1553f2898179693
332	2026-12-14 05:16:21.112076+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	43510634ee4c4973865864084521ac0b
334	2026-12-14 05:16:21.160881+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	71044e171ce747aea5f1db1785a8d857
335	2026-12-14 05:16:21.184021+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	c169092935bc40a18edb2b7835010ba1
336	2026-12-14 05:16:21.216101+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	d259ce80-d644-46c0-9a51-637bc15e7ac6	supervision.counts	allow	ordin.capabilities	2	exploring-administrator:supervision.counts	3aa602babb2143cf98d76ea10bcc1eb0
337	2026-12-14 05:16:39.375751+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f661934d2ac4461fafa38324266a792e
338	2026-12-14 05:16:39.434855+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e6f863e1913e493a846d28a6a09efe8b
339	2026-12-14 05:16:39.438184+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ee98e9255b224e6b972df4e15a7ee904
341	2026-12-14 05:16:39.441419+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a225860b1c6d4dafb4031fc0ea76a39f
342	2026-12-14 05:16:39.450749+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	f6d97b5b401445369b6007329c3d1509
343	2026-12-14 05:16:39.450749+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	2	exploring-administrator:case.move	f6d97b5b401445369b6007329c3d1509
344	2026-12-14 05:16:39.492018+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	01c8d038a799446a828f73bd3c48f637
345	2026-12-14 05:16:39.492018+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	2	exploring-administrator:case.assign	01c8d038a799446a828f73bd3c48f637
346	2026-12-14 05:16:51.738277+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ea727618417a4f698acb3fd4224f3672
347	2026-12-14 05:16:51.743906+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ecf7effefaab43f2b7dc4286c1c95797
348	2026-12-14 05:16:58.425935+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	437b35a2a2c94c21b8d7938c50bc4bf0
350	2026-12-14 05:16:58.467603+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	a57f68edc87947ec8b56427ad8ca1994
358	2026-12-14 05:17:06.943211+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ec00b41ba912461e87dccb878daa585e
363	2026-12-14 05:17:10.110975+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	54579775ff2f4e84be98e7be968d1ac6
369	2026-12-14 05:17:13.028319+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	77d09770e5054bb99afd48885fee98e3
373	2026-12-14 05:17:13.094971+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	104c02049f0941e3a14284bb8d869d9b
376	2026-12-14 05:17:13.165591+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e4c8e419375f4e36a51530ee89ef1a21
351	2026-12-14 05:16:58.493454+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7baebe553cc94685b0ab04340e14776a
353	2026-12-14 05:17:05.48394+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	cd58816ed8b943ec83c735084bd90002
359	2026-12-14 05:17:06.965542+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	d259ce80-d644-46c0-9a51-637bc15e7ac6	supervision.counts	allow	ordin.capabilities	2	exploring-administrator:supervision.counts	3823ed3f185e41679ca8da4c4a10470c
361	2026-12-14 05:17:10.098214+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	425a9298a9344128b27c31ebf1c4e74f
372	2026-12-14 05:17:13.094734+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7abd59b7c20c44e8b0049265cd467d80
375	2026-12-14 05:17:13.142508+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	de33b416533c4e958bfe28a25ad36c51
352	2026-12-14 05:16:58.514934+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	d259ce80-d644-46c0-9a51-637bc15e7ac6	supervision.counts	allow	ordin.capabilities	2	exploring-administrator:supervision.counts	71cf2a7ad0064379be95e8c3f1791231
354	2026-12-14 05:17:05.562689+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	20fd6af544504f6f87f6f2ed142ed82b
355	2026-12-14 05:17:06.854961+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	31008c45958641ca8b3e4af015471e7f
374	2026-12-14 05:17:13.092538+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3dcb8b012b444152a8de0b0013a6a6de
377	2026-12-14 05:17:13.245703+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	42b151d66de146b891a7999746461126
360	2026-12-14 05:17:10.035178+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	6f0c2d031b574eb0b0b56ab113a9c08f
365	2026-12-14 05:17:10.11669+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	8a63c21305c043359c11326f3842c85b
366	2026-12-14 05:17:10.11669+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	2	exploring-administrator:case.move	8a63c21305c043359c11326f3842c85b
370	2026-12-14 05:17:13.092223+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	437982afee644e7686893160c452b0e5
357	2026-12-14 05:17:06.914845+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	1bc7cbbad7784e709f2885c8568bff76
362	2026-12-14 05:17:10.107997+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	b5dbe9f414db4302bbc23bface763521
367	2026-12-14 05:17:10.158182+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e0c8b5366336457d93859c14da310e46
368	2026-12-14 05:17:10.158182+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	2	exploring-administrator:case.assign	e0c8b5366336457d93859c14da310e46
371	2026-12-14 05:17:13.091134+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	ff63c23c29f145ddb1cc831c2fd3a7a4
378	2026-12-14 12:09:38.921481+00	e4390a98-2bd9-4dae-b0f4-dd4dabc3eed9	061711a0-d203-442d-aef1-13a59ccc6213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	0dc2b290e47e4010b80eac1248616e14
380	2026-12-14 12:09:39.094805+00	e4390a98-2bd9-4dae-b0f4-dd4dabc3eed9	061711a0-d203-442d-aef1-13a59ccc6213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	2b43210d36e940c58251eb463f9636dc
381	2026-12-14 12:09:39.153054+00	e4390a98-2bd9-4dae-b0f4-dd4dabc3eed9	061711a0-d203-442d-aef1-13a59ccc6213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	bd476695dd3e45fd909c3c237a546f9b
382	2026-12-14 12:09:39.2498+00	e4390a98-2bd9-4dae-b0f4-dd4dabc3eed9	061711a0-d203-442d-aef1-13a59ccc6213	jurisdiction	d259ce80-d644-46c0-9a51-637bc15e7ac6	supervision.counts	allow	ordin.capabilities	2	exploring-administrator:supervision.counts	790e0f7d3c7d499ba340d39c9df070a3
383	2026-12-14 12:09:41.895963+00	e4390a98-2bd9-4dae-b0f4-dd4dabc3eed9	061711a0-d203-442d-aef1-13a59ccc6213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	3d950aae515949c1a0bc44065f1d1445
384	2026-12-14 12:09:41.963652+00	e4390a98-2bd9-4dae-b0f4-dd4dabc3eed9	061711a0-d203-442d-aef1-13a59ccc6213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e060164f4e474533bcfea3b337fd8592
385	2026-12-14 12:09:44.555239+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	9ceca769d0f345b9b45f115612a36301
387	2026-12-14 12:09:44.841589+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	e739941c9f444631bb7db3fe3f5d3cd2
388	2026-12-14 12:09:45.080315+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	dd5b520c197742e198fec685422d857c
389	2026-12-14 12:09:45.403833+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	d259ce80-d644-46c0-9a51-637bc15e7ac6	supervision.counts	allow	ordin.capabilities	2	exploring-administrator:supervision.counts	299217ea8ee244e7a10786044df0f025
390	2026-12-14 12:09:48.005719+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	5428c50c54c8485a916adc2927747fc9
391	2026-12-14 12:09:48.090435+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	4	exploring-administrator	7af4a8ba1f8247cf89c947c7992eb9d2
393	2026-12-19 10:30:45.204799+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	9	exploring-administrator:case.transfer	c220895f7ad04fa5a0cf10729c1a92ff
392	2026-12-19 10:30:45.202207+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	9	exploring-administrator:supervision.counts	728a01f257594993b5ee0353b5dafad3
395	2026-12-19 10:30:45.37242+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	12ee69354f244a1ab618a3b4de259e9e
396	2026-12-19 10:30:45.381403+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	e32dc11f63654f88b5f8d613d82be6fb
397	2026-12-19 10:30:45.517399+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	2d41ac5ffa3c4ba4b33deb2014adbf4c
398	2026-12-19 10:36:09.727763+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	9	exploring-administrator:supervision.counts	dadaa41f4d7843cc811e057933107a1f
399	2026-12-19 10:36:09.750404+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	9	exploring-administrator:case.transfer	270d8954cf2f4b66b9595345bd20c61f
400	2026-12-19 10:36:09.932507+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d4a56a3ff8144a5d99e496acabd6aa80
402	2026-12-19 10:36:09.930182+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	9e4ad388b7664b57a8d8793fe3004248
403	2026-12-19 10:36:10.039608+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	e8b6ad8be3c14ac183f89da77f2425ac
404	2026-12-19 10:36:53.959923+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	9	exploring-administrator:supervision.counts	cb304f7192f143adb16ec0084662f7a7
405	2026-12-19 10:36:53.965196+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	9	exploring-administrator:case.transfer	7565b0c9f31c41eca0b73b1375daa78b
407	2026-12-19 10:36:54.095983+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	8719b67c13844fa48eef91c16f5b2f3e
408	2026-12-19 10:36:54.108539+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	c6daec55d8df43bb9a16fe2cbff1f609
409	2026-12-19 10:36:54.155718+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	076e8e794ea745d1a8a98564b89a11e8
410	2026-12-19 10:37:09.736677+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	9	exploring-administrator:custody.keep	030bf95896ca4e01acbb37d703eef23c
415	2026-12-19 10:37:26.052981+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	9	exploring-administrator:case.transfer	7675933c67d34792b787153f08236084
430	2026-12-19 10:37:46.521519+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	41a0f115286444e280256d4905e176ae
434	2026-12-19 10:39:35.603746+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d5762e18ff5944ffaf39995e9581ceb8
435	2026-12-19 10:39:35.603746+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	document.upload	allow	ordin.capabilities	9	exploring-administrator:document.upload	d5762e18ff5944ffaf39995e9581ceb8
448	2026-12-19 10:39:44.041336+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a9bd5e020feb4af2bda39e0ba5ba74c8
454	2026-12-19 10:39:51.096901+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a31f8b3b536d45178b3ca446e98fbdc8
458	2026-12-19 10:39:55.401354+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3bc035a805a4484ba3fbaac1eb0f03ad
462	2026-12-19 10:39:55.560672+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	f5448e2a8a74495ebe318f518bdd0e56
469	2026-12-19 10:40:11.791845+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3c1f4edc5b334b2ab0ecc283da652c80
474	2026-12-19 10:40:12.062223+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d2d6766386a64568ac076bd667b1509e
481	2026-12-19 10:41:19.158785+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	b889ac8a2faa448fb4e1109520002e62
411	2026-12-19 10:37:09.836163+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	9	exploring-administrator:custody.keep	e8b1b7001c054935a2c3be844bf46367
413	2026-12-19 10:37:17.209536+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	audit	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	audit.read	allow	ordin.capabilities	9	exploring-administrator:audit.read	92a6305df6b34005a8d8e96d7df3f68f
416	2026-12-19 10:37:26.053888+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	9	exploring-administrator:supervision.counts	e7094f754c4044edae0b7e592cbb705b
418	2026-12-19 10:37:26.120893+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	9fa97500dcb74e648897719945c7ed62
428	2026-12-19 10:37:44.03447+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	4cc450cd20f54e63a2f3f2c0d88a5962
436	2026-12-19 10:39:35.665498+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d5762e18ff5944ffaf39995e9581ceb8
437	2026-12-19 10:39:35.665498+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	document.upload	allow	ordin.capabilities	9	exploring-administrator:document.upload	d5762e18ff5944ffaf39995e9581ceb8
444	2026-12-19 10:39:44.039272+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	9a4bc91d39384af0bff68ff9e3f51bac
450	2026-12-19 10:39:44.198585+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	0017338039204f5bb43b170c404b72f1
455	2026-12-19 10:39:53.166798+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	819281736a564f128c21a317aa2aef72
463	2026-12-19 10:39:55.564672+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	0cdadd4264aa4d0aae0e7808e4becb12
467	2026-12-19 10:39:59.457266+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	review	allow	ordin.review	2	exploring-administrator	68bc6f975ea94e0cae5a774ee964aa42
473	2026-12-19 10:40:12.037098+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	586d92ba0a0749e182d6605dd8026afc
480	2026-12-19 10:41:19.14945+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	730df661464441079e9d753ffb28a6d6
486	2026-12-19 10:41:19.556248+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	5f08bfd840df4985a2551418162a2486
412	2026-12-19 10:37:13.938647+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	lab	d0298fe5-df38-46ec-acd1-a37a5130b213	custody.examine	allow	ordin.capabilities	9	exploring-administrator:custody.examine	d6898278e55d4a44a92f9f236a69992d
414	2026-12-19 10:37:23.503034+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	court	d0298fe5-df38-46ec-acd1-a37a5130b213	case.bundle.read	allow	ordin.capabilities	9	exploring-administrator:case.bundle.read	aab69a0b8180454db42c0611361c06f3
419	2026-12-19 10:37:26.126643+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	67d79be318cd480485d799d0a89e0175
427	2026-12-19 10:37:43.94659+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	72f3eefdf7a64e989dedd48cdd68948a
440	2026-12-19 10:39:35.803477+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	4511d484d3bb47c9b46ea2a199c95e4b
441	2026-12-19 10:39:35.803477+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	document.upload	allow	ordin.capabilities	9	exploring-administrator:document.upload	4511d484d3bb47c9b46ea2a199c95e4b
446	2026-12-19 10:39:44.049745+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	c577593dbb6842399b8cd044ba105081
451	2026-12-19 10:39:44.549221+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	50a275388269422fbab5860338a7751d
459	2026-12-19 10:39:55.536478+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	262bfad0d5f448da8ebe5ab83b22197e
466	2026-12-19 10:39:59.254807+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	review	allow	ordin.review	2	exploring-administrator	af4366ec2c42479488b2885e5752d6d4
471	2026-12-19 10:40:12.04267+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	0ab887e6601b47409532a5029049db66
478	2026-12-19 10:41:18.976058+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	798c2924b3864ba09fe4f185cf93a805
483	2026-12-19 10:41:19.16437+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	600310834d9a4320867120c8ef93926d
420	2026-12-19 10:37:26.177504+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	c6576ca5d577485a80ce6dc4e24ebad2
422	2026-12-19 10:37:37.875614+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	lab	d0298fe5-df38-46ec-acd1-a37a5130b213	custody.examine	allow	ordin.capabilities	9	exploring-administrator:custody.examine	bf4e5a20d961474ab51313c57dcb134a
423	2026-12-19 10:37:43.756366+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	9	exploring-administrator:case.transfer	6dde14fbfef24abfa1d8cd3036a64b23
429	2026-12-19 10:37:44.641743+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	court	d0298fe5-df38-46ec-acd1-a37a5130b213	case.bundle.read	allow	ordin.capabilities	9	exploring-administrator:case.bundle.read	e65573c35f85413594a930dc0ae281f2
431	2026-12-19 10:37:46.595889+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	49ac4fa5c22a4276935584145c47770d
442	2026-12-19 10:39:43.686419+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	37321afcf6884d9aaf281ec0cd33cc94
445	2026-12-19 10:39:44.044959+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	1d1eec43a32e4115a0cb7366836e4148
449	2026-12-19 10:39:44.124358+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	390fb05480804eadbc71a16c5809b324
421	2026-12-19 10:37:35.89879+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	audit	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	audit.read	allow	ordin.capabilities	9	exploring-administrator:audit.read	9e1c9b9702594fd08fe4cb07eb35c517
424	2026-12-19 10:37:43.757869+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	9	exploring-administrator:supervision.counts	8a10fab56b814f57b34cfafe99d80a0f
426	2026-12-19 10:37:43.944308+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	1d0e50380bb7459abedd3dfc4a4751b1
432	2026-12-19 10:39:35.455114+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	82ab94cefb64498d89a5fbccdf1211d7
433	2026-12-19 10:39:35.455114+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	document.upload	allow	ordin.capabilities	9	exploring-administrator:document.upload	82ab94cefb64498d89a5fbccdf1211d7
438	2026-12-19 10:39:35.755094+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	4511d484d3bb47c9b46ea2a199c95e4b
439	2026-12-19 10:39:35.755094+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	document.upload	allow	ordin.capabilities	9	exploring-administrator:document.upload	4511d484d3bb47c9b46ea2a199c95e4b
443	2026-12-19 10:39:43.816362+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	2c613d87c60742389e94763fdcf9446c
447	2026-12-19 10:39:44.059671+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d31f8e1e1eb645bebaf2dbae35564e3d
452	2026-12-19 10:39:46.925589+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	dac46f3b80bd47b4ae9364d268385a9b
453	2026-12-19 10:39:49.043222+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	705c39c9fe6744f7aea90bd2406dc527
456	2026-12-19 10:39:55.257144+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	56bf348dcda14b309f15cb5e2cdedae0
457	2026-12-19 10:39:55.35222+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	eb5aaf65d1b84946b8348345d7bbc34d
460	2026-12-19 10:39:55.542856+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d80f44214ba741ce8c3d61f2671b3596
461	2026-12-19 10:39:55.553011+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	42a32966a4884165bafe2a5a007b7e81
464	2026-12-19 10:39:55.641871+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	cac3d4ae34e348e29d0b620e5f905bfa
465	2026-12-19 10:39:55.698486+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	8f99f4dde3e4436293c90802532e0e95
468	2026-12-19 10:40:11.612234+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	367947b3e12849a6943e3376a5a786b9
470	2026-12-19 10:40:12.041314+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	48f39ebfc8d44e0ca007e9d664ae6c06
472	2026-12-19 10:40:12.045737+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3f505c99a0bf441190955bb73a5c0970
475	2026-12-19 10:40:12.143968+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	8f7fd7c5332a426db9edc0d28e1e2f07
476	2026-12-19 10:40:12.23599+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	f63a47f1c5df435e9dc2b1de2be5516c
477	2026-12-19 10:41:18.890974+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a76199ae8ac24571928603b2d7a15951
479	2026-12-19 10:41:19.161437+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d37b4fd1d2814d4599d51be725ccee0a
482	2026-12-19 10:41:19.173507+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	936747e119124606b7ec85e592ac8b6b
484	2026-12-19 10:41:19.274544+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	af70c2b5b4a7446187f4c5fc6cac272b
485	2026-12-19 10:41:19.357941+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	f97d36522ca141b9b2659fcc599f05d8
487	2026-12-19 10:41:27.045821+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a479aff95f5d42bbaf72c6ba78f06730
488	2026-12-19 10:41:27.139989+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	f1418576d3ab4850aa2dff46d0bfe8a4
489	2026-12-19 10:41:27.322685+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	292780ae875d4fbcbe519307fc02f7fd
490	2026-12-19 10:41:27.318843+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	8e39c8e332b54739900b05ddbc81da21
491	2026-12-19 10:41:27.484309+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	2ec562aa8bdc4a23b7c5d51613cad12d
492	2026-12-19 10:41:27.529322+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	32a00f77f6b6451e80c9c6f01254784e
493	2026-12-19 10:41:27.49828+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	1e0dfc8b0fb9431ba5b98d627a1dcad4
494	2026-12-19 10:41:27.561279+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	e79fa2771a904edba93df4b396c4c802
495	2026-12-19 10:41:27.78701+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	132e93902a5a44faa12de601756935c8
496	2026-12-19 10:41:28.019915+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	0457f9f7673b4a44ae0e4f912049bcb5
497	2026-12-19 11:41:11.886574+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	fa4b115e620a400b88851f4d38314d50
500	2026-12-19 11:41:12.193126+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	f57d11ca96a147819f045f9f3b0bb020
509	2026-12-19 11:43:05.965747+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	9	exploring-administrator:case.transfer	374e27b3adba4ffe81300fd2660e464f
514	2026-12-19 11:45:22.339174+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	9	exploring-administrator:case.transfer	d390a59e8f264da39a6a181cf8e6031d
515	2026-12-19 11:45:22.395663+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	b8a8523ef88a4715a12bdaab8e963d5f
498	2026-12-19 11:41:11.986308+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	30942bca94c24c2589a1a2ab4fd4300c
503	2026-12-19 11:41:12.42371+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	911ac785148a4f0ab560baaf56813b14
499	2026-12-19 11:41:12.182154+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a764f2d9092141fdb37c52414aa8fcf6
505	2026-12-19 11:41:12.583899+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	332d3bdc5a3a4dd59b9f0d97eb906229
507	2026-12-19 11:41:56.565089+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	review	allow	ordin.review	2	exploring-administrator	fb3edfd65fa5484bae274501bbe5c836
518	2026-12-19 11:45:22.459526+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	c478b8b48cc84eddbc123050a8bc164b
501	2026-12-19 11:41:12.176304+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	e1c9ae0955fd4fcca76fb07c6ba1e357
502	2026-12-19 11:41:12.183098+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	e8618534951a4cac9178147271dc1e00
504	2026-12-19 11:41:12.355183+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	28b36238f4a24e9392d0d406a60ac97b
506	2026-12-19 11:41:13.104281+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3575edc9ebd04a07a18a40b7b8186f45
508	2026-12-19 11:41:56.781134+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	review	allow	ordin.review	2	exploring-administrator	552674d8c5284f80a962f6bc2a2fc53c
510	2026-12-19 11:44:32.791271+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	court	d0298fe5-df38-46ec-acd1-a37a5130b213	case.bundle.read	allow	ordin.capabilities	9	exploring-administrator:case.bundle.read	386278dafa824ddea7d2763a2a2b65c4
511	2026-12-19 11:44:50.596855+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	audit	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	audit.read	allow	ordin.capabilities	9	exploring-administrator:audit.read	51e67429874a4356a0b5c46a1f4e2675
512	2026-12-19 11:45:07.748383+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	lab	d0298fe5-df38-46ec-acd1-a37a5130b213	custody.examine	allow	ordin.capabilities	9	exploring-administrator:custody.examine	8a6df03584c043b189fa975d2d307b5d
513	2026-12-19 11:45:22.31105+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	9	exploring-administrator:supervision.counts	66c2a7e948e540db99a1af75cba3edb0
516	2026-12-19 11:45:22.402215+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	7deecb3890a149d4a09ea783ee8e0811
519	2026-12-19 20:47:31.180885+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	566fd44659fd482090145ebde3d23395
520	2026-12-19 20:47:31.201123+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	4ac388c8cf57484a9bb8f2921cf67ada
521	2026-12-19 20:47:31.321409+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	0f6f1d9a0b9245bb83474761f248bc72
522	2026-12-19 20:47:31.327984+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	cb56305936f1415da16dae251dc46ba2
524	2026-12-19 20:47:31.467441+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	f05dc48e2ceb4f6f8f09dbedcb6d2fd4
525	2026-12-19 20:47:32.790213+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	998be8cf8be248e6b72fed6e4e099aca
526	2026-12-19 20:47:32.889941+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	c6b5e8860d93473e91573d5c8d5fa325
527	2026-12-19 20:47:32.900428+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	452e99e2240e4bc59f98b6f2cfa8703d
529	2026-12-19 20:47:32.888522+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d49a064098fd4ae5a4ff1f182639db34
530	2026-12-19 20:47:32.958138+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3f2cfc360e3240f1862bccae9e70276b
531	2026-12-19 20:47:32.958138+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	10	exploring-administrator:case.move	3f2cfc360e3240f1862bccae9e70276b
532	2026-12-19 20:47:33.010878+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	6b71ca6d7033437ebb6b84be02535c21
533	2026-12-19 20:47:33.010878+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	10	exploring-administrator:case.assign	6b71ca6d7033437ebb6b84be02535c21
534	2026-12-19 20:47:33.044796+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d938ee2d65a244caac3dbd82c58730b9
535	2026-12-19 20:47:33.095998+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	11304559a3a143b0876fc48f60165d16
536	2026-12-19 20:47:33.190734+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	ed4facf63c58499f8dfc9eb1c4f942af
537	2026-12-19 20:47:33.228712+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	35e9735445f74e6ba9397186daf4f065
538	2026-12-19 20:47:33.228712+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	35e9735445f74e6ba9397186daf4f065
539	2026-12-19 20:47:33.274371+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	720b833fcbdf4521abbdc897b52aa961
540	2026-12-19 20:47:33.312814+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	27152f6aa01c4a089d962081c0bc3edd
541	2026-12-19 20:47:33.312814+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assist	allow	ordin.capabilities	10	exploring-administrator:case.assist	27152f6aa01c4a089d962081c0bc3edd
542	2026-12-19 20:47:34.490599+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	98134dc88f924537b4b24dbea1287d63
543	2026-12-19 20:47:34.525885+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	4e7b8b78b30a42e2847e3d694e2056c0
544	2026-12-19 20:47:37.047775+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	f8219fe894424c39a06d07223f197fa2
549	2026-12-19 20:47:42.113404+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	634e515615fb41909632777e8c21349a
545	2026-12-19 20:47:37.142773+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	a3a73635ce4341299b5e3fb10b8f934e
686	2026-12-19 22:15:01.445363+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	new	case.create	allow	ordin.capabilities	10	sho:case.create	e075d825d2634a578469a7d521d3ea9d
546	2026-12-19 20:47:42.06018+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	8faf62fb2baa4995b695d853c7fd696f
550	2026-12-19 20:47:42.105416+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	013438fb158c4a5293cb65b84afddac5
562	2026-12-19 20:47:43.362357+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	6bbbf87c263b437a9994ece6d2c5b05d
573	2026-12-19 20:47:52.083891+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	fa7b2adcd34e479bb49eecac0d50e1f0
578	2026-12-19 20:47:52.282721+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	21abbbfa7c364aeba38e5019cd9767df
585	2026-12-19 20:47:53.469353+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	5cffe51c2c4f4a7182d44791dd7c1174
590	2026-12-19 20:47:53.771095+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	5a66128f9d994d5cb3e5f23bfb72ad9b
598	2026-12-19 20:47:57.233414+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	4889b6e1ae3c486eb212c03be3aebd4a
547	2026-12-19 20:47:42.067282+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	09d9e8cdfbc24c66b8c8edbc2ab481bc
552	2026-12-19 20:47:43.175085+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	ec0a2b4c6ae2434abf99270139043402
556	2026-12-19 20:47:43.241493+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	082d5523584f424f870d0c26b7d66429
564	2026-12-19 20:47:43.529395+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	200f58609e7d449caa156c02f5f1b5cc
565	2026-12-19 20:47:43.529395+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	200f58609e7d449caa156c02f5f1b5cc
569	2026-12-19 20:47:44.607892+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	1f7ed24541a64b528f2cfc6054a4b320
571	2026-12-19 20:47:47.087034+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	8a55d27b304c4c249d0f3e2f518723fe
580	2026-12-19 20:47:53.453368+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d64be8f84baa43a6a26031138f8d35f8
588	2026-12-19 20:47:53.586409+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	9dd340854c794674be7c6a21accd9aa2
594	2026-12-19 20:47:53.882661+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a37f4ae58e3e41299c356e10d55e75d5
595	2026-12-19 20:47:53.882661+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assist	allow	ordin.capabilities	10	exploring-administrator:case.assist	a37f4ae58e3e41299c356e10d55e75d5
551	2026-12-19 20:47:42.162962+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	dcb5b4e8865d4dbaae64a4eee17a9b9e
553	2026-12-19 20:47:43.229186+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	5a0c47d3461a442bbc40d7846f99fd71
561	2026-12-19 20:47:43.326206+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	58064bb515224eb6b45320ef52db7ea9
567	2026-12-19 20:47:43.611742+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	44360888f40b4226b4cc9a41b671d577
568	2026-12-19 20:47:43.611742+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assist	allow	ordin.capabilities	10	exploring-administrator:case.assist	44360888f40b4226b4cc9a41b671d577
555	2026-12-19 20:47:43.228514+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	0397ada5cfe346d38761d920fc87c618
559	2026-12-19 20:47:43.29536+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	703179f26be842dfb5ae5de46829164a
560	2026-12-19 20:47:43.29536+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	10	exploring-administrator:case.assign	703179f26be842dfb5ae5de46829164a
566	2026-12-19 20:47:43.57408+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	f5408a59dff9468db9e2e6bfa2854a2c
570	2026-12-19 20:47:44.652708+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	bf927a4ae9c641bb8dda5fdb96c882ad
572	2026-12-19 20:47:47.124448+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	f23d0e6c9b3d4743b913e1183f99f886
576	2026-12-19 20:47:52.171948+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	1afcc38703234488a756539f0ca24ba2
581	2026-12-19 20:47:53.456196+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	5ee34e5a6c5b49f695b46ff43b9c88cf
582	2026-12-19 20:47:53.456196+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	10	exploring-administrator:case.move	5ee34e5a6c5b49f695b46ff43b9c88cf
586	2026-12-19 20:47:53.551368+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	de7f7364818343f8b385f08b82f0bb01
587	2026-12-19 20:47:53.551368+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	10	exploring-administrator:case.assign	de7f7364818343f8b385f08b82f0bb01
593	2026-12-19 20:47:53.848942+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	37e4569909044126b153d6e451518d63
597	2026-12-19 20:47:54.984194+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	2de8352f927348a2877032b9734894b8
557	2026-12-19 20:47:43.23794+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	554bc73ea355452ba295b218e7f30a1a
558	2026-12-19 20:47:43.23794+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	10	exploring-administrator:case.move	554bc73ea355452ba295b218e7f30a1a
563	2026-12-19 20:47:43.492202+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	4077352684d044c8b446f01e434d35c8
574	2026-12-19 20:47:52.099409+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	dbf1cabaf0db4b64bd8b1bc46d796cce
577	2026-12-19 20:47:52.166163+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d1c1aacb7b60427eafad65af0e3f8449
579	2026-12-19 20:47:53.361097+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	cc9a47b9723b49a48ff98ff7feefe839
583	2026-12-19 20:47:53.459864+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	7477e07ef0034c55a64f204bc1aff111
589	2026-12-19 20:47:53.62672+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	914a2a48097b4575968ed776985d1189
591	2026-12-19 20:47:53.806801+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	2905435f613a4c68b6851b3989575201
592	2026-12-19 20:47:53.806801+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	2905435f613a4c68b6851b3989575201
596	2026-12-19 20:47:54.941556+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	c5439cdda70d48d4b2387f793b15feaf
599	2026-12-19 20:47:57.267092+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	5803a988f0f4407f987d4e08d546fade
600	2026-12-19 20:48:02.486676+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	76e1823976a24d2886dee81364dc009c
601	2026-12-19 20:48:34.462798+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	0e3e2c847c6849ffaa0e15692497d4a7
602	2026-12-19 20:48:35.740198+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	bac8d7d14d9046f7af7d288c88ba3277
603	2026-12-19 20:48:36.953065+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	5712c812ea5c431b8c03ad3be99c8928
605	2026-12-19 20:55:25.533139+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	2c4ff28fb565417bb859c1fac33418f7
604	2026-12-19 20:55:25.531972+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	7a7bfbb234c14386aa58b91dba27c468
606	2026-12-19 20:55:25.602108+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	9b8fdb94c3a341d382eadac10df14d9e
607	2026-12-19 20:55:25.602845+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	f82865ea175f4b4a8352373c51201599
609	2026-12-19 20:55:25.670736+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	4562db4575854d20ada5177d4a0d1acd
610	2026-12-19 20:55:26.314276+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3fe22effba1746a2a78e0b1a34460da3
611	2026-12-19 20:55:26.384172+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	7235bea6268e4491af414687b7896250
613	2026-12-19 20:55:26.383654+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3302554316984e39a0ee6da25dfab929
614	2026-12-19 20:55:26.383042+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d71398c93df24a77981724ba215e1aae
615	2026-12-19 20:55:26.409977+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d1756785bcaa406686e21252251a33ba
616	2026-12-19 20:55:26.409977+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	10	exploring-administrator:case.move	d1756785bcaa406686e21252251a33ba
617	2026-12-19 20:55:26.450988+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	7fa68c615dbe423b83c536bcdd958761
618	2026-12-19 20:55:26.450988+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	10	exploring-administrator:case.assign	7fa68c615dbe423b83c536bcdd958761
619	2026-12-19 20:55:26.480092+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	b345aaea2a8447089ba146512469ddd3
620	2026-12-19 20:55:26.527569+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a57b61f9410044d4b3174f7ff2dcc55d
621	2026-12-19 20:55:26.632916+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	24937136a51c4c93b06063f0b18c92b1
622	2026-12-19 20:55:26.657024+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	57eb22b3e4c8434ea3db58f0917eaf60
623	2026-12-19 20:55:26.657024+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	57eb22b3e4c8434ea3db58f0917eaf60
627	2026-12-19 20:55:27.224039+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	6de2410258ea409e9fa76e9f252bdc01
631	2026-12-19 20:55:30.371666+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	d379a9668e35490db31732e62f64e25f
633	2026-12-19 20:55:30.402362+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d7f7f0562f954adca2b6604cec0a2ae0
639	2026-12-19 20:55:30.919438+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	dbd7408e616b42b78e9d31698a1cdf59
641	2026-12-19 20:55:30.919438+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	10	exploring-administrator:case.move	dbd7408e616b42b78e9d31698a1cdf59
644	2026-12-19 20:55:30.969286+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a4ae309dfcac4c75b06dd329c0a4f7b2
645	2026-12-19 20:55:30.969286+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	10	exploring-administrator:case.assign	a4ae309dfcac4c75b06dd329c0a4f7b2
651	2026-12-19 20:55:31.101568+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	c9393cdcb1344b0aac9f5ac23c153591
655	2026-12-19 20:55:31.716629+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d4330a035eb54bc5b8ea378a65364d34
624	2026-12-19 20:55:26.682994+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	e20b40dead5042f49d8a5a13bbafd7b6
628	2026-12-19 20:55:27.246816+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	e5d060918b26445a8ebfb56e68c885e1
629	2026-12-19 20:55:28.320329+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	ef18f63d1e8e4e3cb01d88c604b4ecb5
638	2026-12-19 20:55:30.915215+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d3da7da425c14b28b3dd6bccc3e4bd54
646	2026-12-19 20:55:30.99081+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	ad1cef82ea684814912c68b55969b1ba
652	2026-12-19 20:55:31.123256+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	2192c8f4d0cc47c4ba58eeecacddca7c
653	2026-12-19 20:55:31.123256+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assist	allow	ordin.capabilities	10	exploring-administrator:case.assist	2192c8f4d0cc47c4ba58eeecacddca7c
661	2026-12-19 20:55:35.102695+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	8d22f7493e024efdbacf157c7ce075fa
668	2026-12-19 20:55:35.624386+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	159262551793423e9bcc3bccb83b7453
675	2026-12-19 20:55:35.801972+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	8fb752e357854bdfa231f5c5335a64f0
625	2026-12-19 20:55:26.707581+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	425dbc81f78a419d858c54382277c523
626	2026-12-19 20:55:26.707581+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assist	allow	ordin.capabilities	10	exploring-administrator:case.assist	425dbc81f78a419d858c54382277c523
630	2026-12-19 20:55:28.343117+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	5f43eb7f0ed741fdaa7dbe7ed1911d96
632	2026-12-19 20:55:30.376715+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	b0bfed0e6c0f47f590bedd2cf74a5099
634	2026-12-19 20:55:30.402783+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	6a02c4daeda84d8a95da3fa07a5dda85
636	2026-12-19 20:55:30.440993+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3af532ad7a06467d9d892e37f4747b21
637	2026-12-19 20:55:30.880643+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	2466071664f84daa8586e646dc56c1fc
642	2026-12-19 20:55:30.91724+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	60134d8d6b4147348b451ee002b0cf40
643	2026-12-19 20:55:30.932312+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	6fe4bb6c8c8b47b495f5bc48aa8915a5
647	2026-12-19 20:55:31.011522+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	bd644f62c5154e20b32c70bed4ffc8ac
648	2026-12-19 20:55:31.057181+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3f39565c76604104b0808ac90e5cdb87
649	2026-12-19 20:55:31.078903+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	16ff6b39f3544667a78af524feb499ed
650	2026-12-19 20:55:31.078903+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	16ff6b39f3544667a78af524feb499ed
654	2026-12-19 20:55:31.694759+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	8e2ec745b3af4c3da4aa32912392ced5
656	2026-12-19 20:55:32.827076+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	822c44f703d64314977b6c3fb4c0cb7b
657	2026-12-19 20:55:32.857316+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	fe16472c261b45e0950c66b785b69fcd
658	2026-12-19 20:55:35.07177+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	0d1d917588d747798ef0ed3cdefd5967
659	2026-12-19 20:55:35.077115+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	7cb44ef9ba354f359abbd858b13d649e
662	2026-12-19 20:55:35.103469+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	59d26e7401864dcdbb074804cac8c6b2
663	2026-12-19 20:55:35.141693+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	7d606417126d45da8ae7b8f10ccf57b4
664	2026-12-19 20:55:35.582822+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	96ebf93949534bb3a3aa64908c53bb45
666	2026-12-19 20:55:35.620164+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	7cf8c63486bd4cc898ae56460123c8e5
667	2026-12-19 20:55:35.620164+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.move	allow	ordin.capabilities	10	exploring-administrator:case.move	7cf8c63486bd4cc898ae56460123c8e5
669	2026-12-19 20:55:35.628345+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	981b8bbeb9db436193d7586bc33ec218
670	2026-12-19 20:55:35.618744+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	f956a55b7c6440b6a4d86a2d546029e2
671	2026-12-19 20:55:35.689708+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	9cd6a7b5d40343e88060f672a4cc222f
672	2026-12-19 20:55:35.689708+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assign	allow	ordin.capabilities	10	exploring-administrator:case.assign	9cd6a7b5d40343e88060f672a4cc222f
673	2026-12-19 20:55:35.714063+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	480f3e1aa2394ef09b16aa4036ca11b1
674	2026-12-19 20:55:35.735504+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	181d7298d82c435db8f485495e6d7b9f
676	2026-12-19 20:55:35.827018+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3c75c673e6f8438d83c59c8b18b69feb
677	2026-12-19 20:55:35.827018+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	3c75c673e6f8438d83c59c8b18b69feb
678	2026-12-19 20:55:35.854661+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	7452241c0299465fb4a73080307ad419
679	2026-12-19 20:55:35.880168+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	12a47a9c2d6947a7b03bd004cb099b45
680	2026-12-19 20:55:35.880168+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	case.assist	allow	ordin.capabilities	10	exploring-administrator:case.assist	12a47a9c2d6947a7b03bd004cb099b45
681	2026-12-19 20:55:36.437005+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	cfc350d165e74ffabf4357633329de4b
682	2026-12-19 20:55:36.466879+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	bb76cef647ac45f6a6fb3323996c862e
683	2026-12-19 20:55:37.747541+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	2a02b15e73fe4f39a672d5a860f55f51
684	2026-12-19 20:55:37.774332+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	malkhana	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	custody.keep	allow	ordin.capabilities	10	exploring-administrator:custody.keep	28b5a66218f0498a8ddfd9d4e3234768
685	2026-12-19 20:55:39.796794+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	841f9b5ea7444c569420618932fc3b2f
1195	2026-12-19 22:23:30.849183+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	9daabe061a074da0b873c11e73142fa5
1202	2026-12-19 22:23:31.070221+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	2d33342e8cf54490a3e9b7676726219b
1207	2026-12-19 22:23:31.125949+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	0ecb9d8657284f7cb64336bfdcdb739e
1216	2026-12-19 22:23:31.197789+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	5ac227064c944725929816eafd900f05
1221	2026-12-19 22:23:31.353443+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	f853327a1d6745f8ad6a537bafb9ee85
1226	2026-12-19 22:23:31.386318+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	abca2ff330c6445d83c280b4ad230218
1234	2026-12-19 22:26:15.766837+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	8a8c5f04892c4d30b01e86fa884763a4
1235	2026-12-19 22:26:15.747172+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	8aad7d30d5e94d15bd0bc28718e38ad4
1238	2026-12-19 22:26:15.819631+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	5fa244e3cbf143a7b3d91f95f9b81412
1249	2026-12-19 22:26:15.911952+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	eb4544399b394e13b7bc83ac694dff53
1252	2026-12-19 22:26:15.948615+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	06782d66a5154254b5bb2809a180e298
1258	2026-12-19 22:26:16.136286+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	0aeb4e796f7148bf8dd196320c80a1bc
1265	2026-12-19 22:26:37.516713+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	4255c986d88c4e2e9f866dad373459b1
1267	2026-12-19 22:26:37.53584+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	f5d458c2c07d45f3aa88e8d2c10de34a
1274	2026-12-19 22:26:37.604128+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	36216baff5634383878dfdcfb0fd5b5a
687	2026-12-19 22:15:01.474813+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	129f23a540d34b3cb909d0e4d126618f
688	2026-12-19 22:15:01.474813+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	6113afa2-2e96-41a5-b843-4c50f0285815	case.assign	allow	ordin.capabilities	10	sho:case.assign	129f23a540d34b3cb909d0e4d126618f
689	2026-12-19 22:15:01.788929+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	68596bb10b944c3fa28b9bb1086b0a20
690	2026-12-19 22:15:01.788929+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	case.move	allow	ordin.capabilities	10	io:case.move	68596bb10b944c3fa28b9bb1086b0a20
691	2026-12-19 22:15:01.848425+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	3082ddb734c343cdad7c50c45cae8af4
692	2026-12-19 22:15:01.848425+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	document.upload	allow	ordin.capabilities	10	io:document.upload	3082ddb734c343cdad7c50c45cae8af4
693	2026-12-19 22:15:02.508418+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	92efb1ad20d548d1aaca8b35cd3f0160
694	2026-12-19 22:15:02.508418+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	document.upload	allow	ordin.capabilities	10	io:document.upload	92efb1ad20d548d1aaca8b35cd3f0160
695	2026-12-19 22:15:02.787613+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	f60e7ca723ce486787a49f710e4c55b9
696	2026-12-19 22:15:02.787613+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	document.upload	allow	ordin.capabilities	10	io:document.upload	f60e7ca723ce486787a49f710e4c55b9
697	2026-12-19 22:15:02.968638+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	0206c913a4e147d294462b1635ac660c
698	2026-12-19 22:15:02.968638+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	document.upload	allow	ordin.capabilities	10	io:document.upload	0206c913a4e147d294462b1635ac660c
699	2026-12-19 22:15:03.008673+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	e9a7b00b958644e4b16351aee3e9f9e0
700	2026-12-19 22:15:03.029368+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	4153ad2b39f548a084d9297e3d8173b4
701	2026-12-19 22:15:03.045485+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	f3155bd5db134bd3938766fc904c67d9
702	2026-12-19 22:15:03.061916+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	19e3df1aa8894dc2955756c720756d7c
703	2026-12-19 22:15:05.079339+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	5fa4c0136edd4e0aa3d58621fe55ecb4
704	2026-12-19 22:15:05.097174+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	fa6f589a4dfd496c830b8bf143dc96d9
705	2026-12-19 22:15:05.113196+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	b59ca3c78a9e4ad5b7d2651568708f16
706	2026-12-19 22:15:05.128462+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	f8c3102097de4d039979a9f987943a08
707	2026-12-19 22:15:07.156702+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	dfd89fc31c1a4db8914c4633f0300dd8
708	2026-12-19 22:15:07.195141+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	26a4d0333580491fbe0b7f5d85b387e0
709	2026-12-19 22:15:07.217159+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	a13339f3bd1246f6b3a7bb95f8e226e8
710	2026-12-19 22:15:07.238611+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	9b09db238ab847dda063e2765ed17814
711	2026-12-19 22:15:07.238611+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	9b09db238ab847dda063e2765ed17814
712	2026-12-19 22:15:07.259989+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	77b478401f3847dea9fb24cf91ad179a
713	2026-12-19 22:15:07.259989+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	77b478401f3847dea9fb24cf91ad179a
714	2026-12-19 22:15:07.277593+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	8cf4df10e879460baa9fa7d227d46820
715	2026-12-19 22:15:07.277593+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	8cf4df10e879460baa9fa7d227d46820
716	2026-12-19 22:15:07.29558+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	f095abc94a4048e6b5d7c70e0a2274b9
717	2026-12-19 22:15:07.29558+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	f095abc94a4048e6b5d7c70e0a2274b9
718	2026-12-19 22:15:07.313074+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	2479623265b14a2a9a13ace739dea011
719	2026-12-19 22:15:07.313074+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	2479623265b14a2a9a13ace739dea011
720	2026-12-19 22:15:07.330188+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	b3e4a6857ca34826969a502f11993eb5
721	2026-12-19 22:15:07.330188+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	b3e4a6857ca34826969a502f11993eb5
722	2026-12-19 22:15:07.347435+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	476c16436cc04ae1b157a8708576b4d6
723	2026-12-19 22:15:07.347435+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	476c16436cc04ae1b157a8708576b4d6
724	2026-12-19 22:15:07.363402+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	e10e7b5a7e834eaa92f7bc3423df892d
725	2026-12-19 22:15:07.363402+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	e10e7b5a7e834eaa92f7bc3423df892d
726	2026-12-19 22:15:07.380712+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	ecb72327c9e5452a9ee142573a3c5b01
727	2026-12-19 22:15:07.396792+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	48899a4ecd1c4428943846f4890e53a3
728	2026-12-19 22:15:07.396792+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	48899a4ecd1c4428943846f4890e53a3
729	2026-12-19 22:15:07.413851+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	62ba0e0e535e45c08c1dd2267aca44b6
730	2026-12-19 22:15:07.413851+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	62ba0e0e535e45c08c1dd2267aca44b6
731	2026-12-19 22:15:07.430453+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	9b0b3fae1a0f4a47b5acd448f605b8a2
732	2026-12-19 22:15:07.430453+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	9b0b3fae1a0f4a47b5acd448f605b8a2
733	2026-12-19 22:15:07.447108+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	2e2e957055814e829ec211f5eacc2281
734	2026-12-19 22:15:07.447108+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	2e2e957055814e829ec211f5eacc2281
735	2026-12-19 22:15:07.463487+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	db974c080ee54b30875daba47cbe1150
736	2026-12-19 22:15:07.479714+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	1934ffed5577422b8218332efc139d0b
737	2026-12-19 22:15:07.479714+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	1934ffed5577422b8218332efc139d0b
738	2026-12-19 22:15:07.496144+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	b239c9b19ab04a3fa9eb2439abef941f
739	2026-12-19 22:15:07.496144+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	b239c9b19ab04a3fa9eb2439abef941f
740	2026-12-19 22:15:07.512597+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	d52ed33384a74a8bafa47925a28d10b3
741	2026-12-19 22:15:07.512597+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	d52ed33384a74a8bafa47925a28d10b3
742	2026-12-19 22:15:07.530135+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	c444a109f90b42e1b5e8e35a543a863c
743	2026-12-19 22:15:07.54665+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	894f93160a6b4a1dbc11c70aab5e594b
744	2026-12-19 22:15:07.54665+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	field.write	allow	ordin.capabilities	10	io:field.write	894f93160a6b4a1dbc11c70aab5e594b
745	2026-12-19 22:15:07.819283+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	6113afa2-2e96-41a5-b843-4c50f0285815	review	allow	ordin.review	2	station-reviewer	69b962f223ff4221b03cb8bac3540d04
746	2026-12-19 22:15:07.864017+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	6113afa2-2e96-41a5-b843-4c50f0285815	review	allow	ordin.review	2	station-reviewer	5c5ae9c070784166b99231b13f2d463e
747	2026-12-19 22:15:07.882293+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	6113afa2-2e96-41a5-b843-4c50f0285815	review	allow	ordin.review	2	station-reviewer	781051681f4748f292f5b517842067f9
748	2026-12-19 22:15:07.900218+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	6113afa2-2e96-41a5-b843-4c50f0285815	review	allow	ordin.review	2	station-reviewer	79e56f6852724558807a5235c4ad9e9c
749	2026-12-19 22:15:07.915121+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	6113afa2-2e96-41a5-b843-4c50f0285815	review	allow	ordin.review	2	station-reviewer	a7d982a9183b443a8a56bdcfbdd5261d
750	2026-12-19 22:15:07.932324+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	6113afa2-2e96-41a5-b843-4c50f0285815	review	allow	ordin.review	2	station-reviewer	dfdbe9dbef3c4e408585feb23cecc74f
751	2026-12-19 22:15:07.951389+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	1950ec961e49445bbd881db7e024c71a
752	2026-12-19 22:15:07.951389+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	case.people	allow	ordin.capabilities	10	io:case.people	1950ec961e49445bbd881db7e024c71a
753	2026-12-19 22:15:07.969361+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	5ed1fe77bcfe47789e7ad0b81b4d6b28
754	2026-12-19 22:15:07.969361+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	case.people	allow	ordin.capabilities	10	io:case.people	5ed1fe77bcfe47789e7ad0b81b4d6b28
755	2026-12-19 22:15:07.985286+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	467ca76bec904535ae71c855c2d791e0
756	2026-12-19 22:15:07.985286+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	case.people	allow	ordin.capabilities	10	io:case.people	467ca76bec904535ae71c855c2d791e0
757	2026-12-19 22:15:08.002117+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	9a01babdb88442d39ec21d64a833f67f
758	2026-12-19 22:15:08.002117+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	custody.seize	allow	ordin.capabilities	10	io:custody.seize	9a01babdb88442d39ec21d64a833f67f
759	2026-12-19 22:15:08.288323+00	c1a59bb9-9b71-4189-8214-677fefb124ce	7807a5b6-9146-4ddf-a743-60ca3f017776	custody_item	3aecdfb8-b25a-4f6c-aa13-2f74f190150c	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	1dfacf42171c4029b5a7efe7e264ff1b
760	2026-12-19 22:15:08.312475+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	858e5310f1a74be4b2f395b1b584ddb6
761	2026-12-19 22:15:08.312475+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	custody.seize	allow	ordin.capabilities	10	io:custody.seize	858e5310f1a74be4b2f395b1b584ddb6
762	2026-12-19 22:15:08.330938+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	f3f46799b42745a28bddc0015e06f9b3
763	2026-12-19 22:15:08.330938+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	diary.write	allow	ordin.capabilities	10	io:diary.write	f3f46799b42745a28bddc0015e06f9b3
764	2026-12-19 22:15:08.355689+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	b783ff662bc54437a705df0a6d2bd726
765	2026-12-19 22:15:08.355689+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	diary.write	allow	ordin.capabilities	10	io:diary.write	b783ff662bc54437a705df0a6d2bd726
766	2026-12-19 22:15:08.378932+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	new	case.create	allow	ordin.capabilities	10	sho:case.create	371f8b201cfe414ab376adf69b804589
767	2026-12-19 22:15:08.390841+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	8daa6a7767164281ab46a0735dce4478
768	2026-12-19 22:15:08.390841+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	case.assign	allow	ordin.capabilities	10	sho:case.assign	8daa6a7767164281ab46a0735dce4478
769	2026-12-19 22:15:08.413139+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	f4448fbbc3ef4ab5822a4146da0cd046
770	2026-12-19 22:15:08.413139+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	case.move	allow	ordin.capabilities	10	io:case.move	f4448fbbc3ef4ab5822a4146da0cd046
771	2026-12-19 22:15:08.702805+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	c41f0a4a75ab4674bad7e01489090844
772	2026-12-19 22:15:08.702805+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	document.upload	allow	ordin.capabilities	10	io:document.upload	c41f0a4a75ab4674bad7e01489090844
773	2026-12-19 22:15:08.901551+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	436e6d40bc534395b0e36f3655fbd374
774	2026-12-19 22:15:08.901551+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	document.upload	allow	ordin.capabilities	10	io:document.upload	436e6d40bc534395b0e36f3655fbd374
775	2026-12-19 22:15:08.939487+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	98e224eafd9448f1962734a18625a4b3
776	2026-12-19 22:15:08.956297+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	1f9d9f11c7464f6aaf76b3a90854a0b0
777	2026-12-19 22:15:10.975851+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	125f18d48a0346c7a3635404e0ce4d2f
778	2026-12-19 22:15:10.99322+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	a332e1166aaf41fa8e2fce82623c7fa7
779	2026-12-19 22:15:13.022105+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	3437ae83386c4a54855e538230df7b5d
780	2026-12-19 22:15:13.051997+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	115484e6fd3144dcaa6330bb3a01d9fb
781	2026-12-19 22:15:15.085633+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	f7b79f63ff2a460382d57590cccd7b54
782	2026-12-19 22:15:15.120754+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	9c3a32adf7ad4536961f6089796b195c
783	2026-12-19 22:15:17.138858+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	beee03b3ca744d9daa81bce144a32355
784	2026-12-19 22:15:17.153987+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	74a67fb7755744818885a0264c46e39d
785	2026-12-19 22:15:19.183542+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	c1af69088b3a416c983766ab10021d08
786	2026-12-19 22:15:19.217823+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	d93f28794f744dd78859aee4a4e64385
787	2026-12-19 22:15:19.236372+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	f0426c762d7c43a4b591b5c70a19ee29
788	2026-12-19 22:15:19.254518+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	aa0dffc0a11c4ed8acaa6e90f4804228
789	2026-12-19 22:15:19.254518+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	field.write	allow	ordin.capabilities	10	io:field.write	aa0dffc0a11c4ed8acaa6e90f4804228
790	2026-12-19 22:15:19.273686+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	bab76ef37dec462fad33bdf4e2a601bb
791	2026-12-19 22:15:19.273686+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	field.write	allow	ordin.capabilities	10	io:field.write	bab76ef37dec462fad33bdf4e2a601bb
792	2026-12-19 22:15:19.293794+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	62ee9413204b48788a770347e6641e9f
793	2026-12-19 22:15:19.293794+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	field.write	allow	ordin.capabilities	10	io:field.write	62ee9413204b48788a770347e6641e9f
794	2026-12-19 22:15:19.323697+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	review	allow	ordin.review	2	station-reviewer	2ad3075d86174a65adfbc89f09468441
795	2026-12-19 22:15:19.368302+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	review	allow	ordin.review	2	station-reviewer	1fc156a28f404992a8bcfa605006dc0d
796	2026-12-19 22:15:19.386334+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	bcd9c0dd572b400284e3b89609761bd7
797	2026-12-19 22:15:19.386334+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	case.people	allow	ordin.capabilities	10	io:case.people	bcd9c0dd572b400284e3b89609761bd7
798	2026-12-19 22:15:19.40218+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	48e4157c413545719b45f98e9daa863a
799	2026-12-19 22:15:19.40218+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	case.people	allow	ordin.capabilities	10	io:case.people	48e4157c413545719b45f98e9daa863a
800	2026-12-19 22:15:19.417829+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	d98e4db11bf84e1c988f457671ea1058
801	2026-12-19 22:15:19.417829+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	custody.seize	allow	ordin.capabilities	10	io:custody.seize	d98e4db11bf84e1c988f457671ea1058
802	2026-12-19 22:15:19.434769+00	c1a59bb9-9b71-4189-8214-677fefb124ce	7807a5b6-9146-4ddf-a743-60ca3f017776	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	78f4504a905f46cbb845ca393830b1e9
803	2026-12-19 22:15:19.448346+00	c1a59bb9-9b71-4189-8214-677fefb124ce	7807a5b6-9146-4ddf-a743-60ca3f017776	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	ee02395ec7514a048cb0312feced3d01
804	2026-12-19 22:15:19.718742+00	3ab23e01-8de8-4b5d-889f-ca1fae31d4b7	d56de590-3dbd-49e5-8b7a-b02a6ee767e4	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	custody.examine	allow	ordin.capabilities	10	fsl:custody.examine	3eeeab5ef499464d93252d5aa70c1f63
805	2026-12-19 22:15:19.758006+00	3ab23e01-8de8-4b5d-889f-ca1fae31d4b7	d56de590-3dbd-49e5-8b7a-b02a6ee767e4	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	custody.examine	allow	ordin.capabilities	10	fsl:custody.examine	da4e697d90944191a449984f58a1954c
806	2026-12-19 22:15:19.797377+00	c1a59bb9-9b71-4189-8214-677fefb124ce	7807a5b6-9146-4ddf-a743-60ca3f017776	custody_item	769076a9-2f5d-4b51-8ded-0ddd05b25239	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	200675f90994476ab2464549e4338827
807	2026-12-19 22:15:19.8111+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	new	case.create	allow	ordin.capabilities	10	sho:case.create	8cfa88e19cff47199e3d19b13509322c
808	2026-12-19 22:15:19.822581+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	415b84fc9f834c59a368dc6adce7759f
809	2026-12-19 22:15:19.822581+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	case.assign	allow	ordin.capabilities	10	sho:case.assign	415b84fc9f834c59a368dc6adce7759f
810	2026-12-19 22:15:19.850394+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	3702f2aad3f64d7881caa98c9e8db711
811	2026-12-19 22:15:19.850394+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	case.move	allow	ordin.capabilities	10	io:case.move	3702f2aad3f64d7881caa98c9e8db711
812	2026-12-19 22:15:19.898041+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	689ca088c5864d8cb99ffb03676bcadb
813	2026-12-19 22:15:19.898041+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	document.upload	allow	ordin.capabilities	10	io:document.upload	689ca088c5864d8cb99ffb03676bcadb
814	2026-12-19 22:15:19.981048+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	bf651e015ca64183855dbe6b3b58f4b5
815	2026-12-19 22:15:19.981048+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	document.upload	allow	ordin.capabilities	10	io:document.upload	bf651e015ca64183855dbe6b3b58f4b5
816	2026-12-19 22:15:20.037647+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	89fdc73063ae4cbd9d16a6847c98df1d
817	2026-12-19 22:15:20.060436+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	b474a83fc50c41e7ba41b814829feaa2
818	2026-12-19 22:15:22.09948+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	0c60b006453048f580e7396c3524f4cf
819	2026-12-19 22:15:22.129884+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	cce8f5ce0c2944c6be8dd5debef0ebc2
820	2026-12-19 22:15:24.168339+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	1e8337ace05d499d92c6e70bbea36d5c
821	2026-12-19 22:15:24.199378+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	65827e3a29f749559a62f29a6a934e78
822	2026-12-19 22:15:26.234994+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	8cc30c7edad84b018966afc9e2b391b8
823	2026-12-19 22:15:26.269994+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	b5e86dfdf5034c629f1475a6c982e4ba
824	2026-12-19 22:15:28.307325+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	8d5a202a1ab843fda750e711c19b5aa9
825	2026-12-19 22:15:28.339267+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	c31854bc59ac4d52aad3ec1259f8761a
826	2026-12-19 22:15:30.363374+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	6f5e65bfe8aa4abdb997d475971c769f
827	2026-12-19 22:15:30.381589+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	0200286fb92845609bc5b3e251fb08f6
968	2026-12-19 22:16:08.837408+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	70c2c7aadba04e9bad047082aa8ad116
979	2026-12-19 22:16:08.936631+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	6c8b01b158b44544b6a994b669dc9aab
984	2026-12-19 22:16:09.097616+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	ef8ff1b2be3a4f49b35db1f7fecd2dde
989	2026-12-19 22:16:09.140484+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	be909a12479a4e6c9069e2039ce86aa4
1000	2026-12-19 22:16:11.099656+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	906bf81b827f4313888736901bddc9a3
1008	2026-12-19 22:16:11.172047+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	ad17ed22609f4bb9aa7143a2b1638e70
1017	2026-12-19 22:16:11.336381+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	b950bac439434329a90716130e21f8e6
1196	2026-12-19 22:23:30.857125+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	f7df4e96c8cc45aebef19c85aa9f3ba6
1026	2026-12-19 22:16:11.696354+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	supervisory-post	2d66589260f049728c5fa93efa85d813
1198	2026-12-19 22:23:31.025618+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	d7f33faa9b624cc19b5a1e12d0cb9217
1206	2026-12-19 22:23:31.113383+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	f6e4a2ef506a43dcad6cd4b1216f37ac
1038	2026-12-19 22:16:11.786629+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	supervisory-post	569c44094e5c45f19148eb34de532e35
1039	2026-12-19 22:16:11.778506+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	supervisory-post	209ffa5db0a84164ae8846f314a64b30
1045	2026-12-19 22:16:11.900942+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	supervisory-post	3bf5452826764b0da90bd764a3a01c65
1212	2026-12-19 22:23:31.165371+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	34c9744a508d4ce6863e3f2f2e25a827
828	2026-12-19 22:15:32.41124+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	f0e0ceeaa9ec4e2d9833644596158e56
829	2026-12-19 22:15:32.448261+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	669539f19046423faa0c48070d27eed5
830	2026-12-19 22:15:32.468534+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	a99f458cd7b949b2941fa1e36be661a7
831	2026-12-19 22:15:32.468534+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	field.write	allow	ordin.capabilities	10	io:field.write	a99f458cd7b949b2941fa1e36be661a7
832	2026-12-19 22:15:32.488354+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	ad30f0a7f46041879250a8a08a3e6e8d
833	2026-12-19 22:15:32.488354+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	field.write	allow	ordin.capabilities	10	io:field.write	ad30f0a7f46041879250a8a08a3e6e8d
834	2026-12-19 22:15:32.506525+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	3fc7a340956f41b4bdb1b62928d68df5
835	2026-12-19 22:15:32.506525+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	field.write	allow	ordin.capabilities	10	io:field.write	3fc7a340956f41b4bdb1b62928d68df5
836	2026-12-19 22:15:32.524893+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	c8684644e07e4db9b1d1ae2ad4c338b1
837	2026-12-19 22:15:32.524893+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	case.people	allow	ordin.capabilities	10	io:case.people	c8684644e07e4db9b1d1ae2ad4c338b1
838	2026-12-19 22:15:32.563895+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	new	case.create	allow	ordin.capabilities	10	sho:case.create	bc86b699ff8c4cf6bce47ff4fbdc48cb
839	2026-12-19 22:15:32.57764+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	ed09d30ff7b94b4e8b95f280ee046330
840	2026-12-19 22:15:32.57764+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case.assign	allow	ordin.capabilities	10	sho:case.assign	ed09d30ff7b94b4e8b95f280ee046330
841	2026-12-19 22:15:32.600071+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	aff9b9929ba24739bd67dc5c89501031
842	2026-12-19 22:15:32.600071+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case.move	allow	ordin.capabilities	10	io:case.move	aff9b9929ba24739bd67dc5c89501031
843	2026-12-19 22:15:32.644876+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	a44e10dde6254a6ab52f0d848ce35e9d
844	2026-12-19 22:15:32.644876+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	document.upload	allow	ordin.capabilities	10	io:document.upload	a44e10dde6254a6ab52f0d848ce35e9d
845	2026-12-19 22:15:32.710114+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	7fd9ee4c3dba44e4a67b69444d9eac27
846	2026-12-19 22:15:32.710114+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	document.upload	allow	ordin.capabilities	10	io:document.upload	7fd9ee4c3dba44e4a67b69444d9eac27
847	2026-12-19 22:15:32.774863+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	f7bfbc1b6777453899093fc6dd0e7bf3
848	2026-12-19 22:15:32.774863+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	document.upload	allow	ordin.capabilities	10	io:document.upload	f7bfbc1b6777453899093fc6dd0e7bf3
849	2026-12-19 22:15:32.83802+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	0c60b1c962a84c02936a838780b62132
850	2026-12-19 22:15:32.83802+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	document.upload	allow	ordin.capabilities	10	io:document.upload	0c60b1c962a84c02936a838780b62132
851	2026-12-19 22:15:32.881231+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	bf755e6ea0634717ba40902025a65bfe
852	2026-12-19 22:15:32.897607+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	41414965705a43989d606f0887aa10ca
853	2026-12-19 22:15:32.914387+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	df3aeb620a784f29a7da1604ebe7c094
854	2026-12-19 22:15:32.92968+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	ccf80cdd7c854d1ba62fc10c8ace2489
855	2026-12-19 22:15:34.967156+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	39ad41f1c0e6479aa5e5fed2b396e42f
856	2026-12-19 22:15:35.000028+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	ea11ae32d7334d3f9f0c8956048eed9a
857	2026-12-19 22:15:35.017812+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	2d8fa61c977e4e4faa019632b2e8a7c1
858	2026-12-19 22:15:35.034347+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	34db9f0bd31a470e811a2661b4d1dd78
859	2026-12-19 22:15:37.054976+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	10266f20260143429e1f083d37e098bb
860	2026-12-19 22:15:37.077427+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	6ab205235ec440feab928d4083237502
861	2026-12-19 22:15:37.093896+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	51027be05a4942088d1a70684039b6f0
862	2026-12-19 22:15:37.110688+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	54b6b80b61cb45439112ed7f3d527065
863	2026-12-19 22:15:39.14529+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	b2e041b8626d4a15b6c8bf17cbd02852
864	2026-12-19 22:15:39.176284+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	a3bf21f100484bdb912fb468935a0f38
865	2026-12-19 22:15:39.194243+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	22ecce088221450a858f7e8b7dd84700
866	2026-12-19 22:15:39.210901+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	bc39f72f3b9244e2b0666ca7571fbdc8
867	2026-12-19 22:15:41.227729+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	e3ab7b345d254281bc015cb9f680323e
868	2026-12-19 22:15:41.244694+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	bcb5d9d6febb43febf79aa7308f846ff
869	2026-12-19 22:15:41.25894+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	d525072b9a5043f9966438a8a58ccbb7
870	2026-12-19 22:15:41.274489+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	195f24cd7b29497b911acc157c3be73b
871	2026-12-19 22:15:43.301428+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	1f40143731674a01a80b4e7f84f6d1fd
872	2026-12-19 22:15:43.336229+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	572a1778c38241f780358f427305a7c4
873	2026-12-19 22:15:43.352691+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	a61f0f352a56467d985bc2721cdf9c0e
874	2026-12-19 22:15:43.368772+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	22e42473d75c44339ae7716a7e9851e8
875	2026-12-19 22:15:43.385708+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	d5300bedca274dc09a62febd37fdef63
876	2026-12-19 22:15:43.385708+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	d5300bedca274dc09a62febd37fdef63
877	2026-12-19 22:15:43.402937+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	1dbbf16835074d2f962acad8c4cfd66e
878	2026-12-19 22:15:43.402937+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	1dbbf16835074d2f962acad8c4cfd66e
879	2026-12-19 22:15:43.419447+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	97688f62c95642ceb77fd07ca0010081
880	2026-12-19 22:15:43.419447+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	97688f62c95642ceb77fd07ca0010081
881	2026-12-19 22:15:43.436772+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	e04b8093b62a4edc86131b3439cdec30
882	2026-12-19 22:15:43.436772+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	e04b8093b62a4edc86131b3439cdec30
883	2026-12-19 22:15:43.453803+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	697c8bd585e64597b0eea9d617ab86b9
884	2026-12-19 22:15:43.453803+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	697c8bd585e64597b0eea9d617ab86b9
885	2026-12-19 22:15:43.471167+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	a84af35f12134a09af1f0e7418eeeec9
886	2026-12-19 22:15:43.471167+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	a84af35f12134a09af1f0e7418eeeec9
887	2026-12-19 22:15:43.488643+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	83807d8603c74286a4dd7d812bb78aee
888	2026-12-19 22:15:43.488643+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	83807d8603c74286a4dd7d812bb78aee
889	2026-12-19 22:15:43.505376+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	station-reviewer	bdfbaa90925042189179e3943110d386
890	2026-12-19 22:15:43.523205+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	station-reviewer	7465d70ae1124258b3d048552ec45a28
891	2026-12-19 22:15:43.53807+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	4e66fd5f501543fba28a1f240c77c89c
892	2026-12-19 22:15:43.553557+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	daa2b50fb9a547d381b592e139123592
893	2026-12-19 22:15:43.553557+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	daa2b50fb9a547d381b592e139123592
894	2026-12-19 22:15:43.569706+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	8e1ae993aabc4b3f9ec58c60043b58bc
895	2026-12-19 22:15:43.569706+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	8e1ae993aabc4b3f9ec58c60043b58bc
896	2026-12-19 22:15:43.58647+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	457166e249e745f58963aa1bb3a622aa
897	2026-12-19 22:15:43.58647+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	457166e249e745f58963aa1bb3a622aa
898	2026-12-19 22:15:43.604297+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	8aeaf722939945408379711ec36b26be
899	2026-12-19 22:15:43.604297+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	8aeaf722939945408379711ec36b26be
900	2026-12-19 22:15:43.621433+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	station-reviewer	dbf473da8b04474a8fbfcc9999322ff2
901	2026-12-19 22:15:43.638218+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	station-reviewer	2dd02b9bfc78417d88285bc1b564ab1b
902	2026-12-19 22:15:43.654034+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	8f7b761a6421416381d3990258ebd63d
903	2026-12-19 22:15:43.66869+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	d15305d920c84d0a995e3135ea7c96a7
904	2026-12-19 22:15:43.66869+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	d15305d920c84d0a995e3135ea7c96a7
905	2026-12-19 22:15:43.686295+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	a67580792b5c4a3d86d099b423fb2225
906	2026-12-19 22:15:43.686295+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	a67580792b5c4a3d86d099b423fb2225
907	2026-12-19 22:15:43.703903+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	station-reviewer	cba6f074b37943a99db1332f2c07825b
908	2026-12-19 22:15:43.721072+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	station-reviewer	1ee5c2f502364be68b98f044634ac2d5
909	2026-12-19 22:15:43.736523+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	791788c0fe5e4cb896400a97cb7c822c
910	2026-12-19 22:15:43.751875+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	59dac79abc4a47698e08c15518ac1710
911	2026-12-19 22:15:43.751875+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	59dac79abc4a47698e08c15518ac1710
912	2026-12-19 22:15:43.768656+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	e0ac1750a52c4d3686f37a28c737b121
913	2026-12-19 22:15:43.768656+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	e0ac1750a52c4d3686f37a28c737b121
914	2026-12-19 22:15:43.786216+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	5fe9d16bee7f44659a5875a8f324cf14
915	2026-12-19 22:15:43.786216+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	field.write	allow	ordin.capabilities	10	io:field.write	5fe9d16bee7f44659a5875a8f324cf14
916	2026-12-19 22:15:43.802246+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	station-reviewer	c374cce46a744c14b46ffe91b84e9434
917	2026-12-19 22:15:43.818141+00	2cd7441f-734d-414b-a69e-97827bd867a3	2e642c86-de9d-4451-a813-2670e497bba7	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	station-reviewer	05663d04b780426d88473dec6f182dc3
918	2026-12-19 22:15:43.833694+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	dee06703a5b94628bfb3690ecc6cc606
919	2026-12-19 22:15:43.833694+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case.people	allow	ordin.capabilities	10	io:case.people	dee06703a5b94628bfb3690ecc6cc606
920	2026-12-19 22:15:43.848814+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	a8759e9633d44a9ab063cfdf2a9afc51
921	2026-12-19 22:15:43.848814+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case.people	allow	ordin.capabilities	10	io:case.people	a8759e9633d44a9ab063cfdf2a9afc51
922	2026-12-19 22:15:43.863633+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	e1ea6fe445b04adeb9cb473787c3f54f
923	2026-12-19 22:15:43.863633+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case.people	allow	ordin.capabilities	10	io:case.people	e1ea6fe445b04adeb9cb473787c3f54f
924	2026-12-19 22:15:43.878467+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	4b91b312b96d41f98f616b965f7bef55
925	2026-12-19 22:15:43.878467+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	custody.seize	allow	ordin.capabilities	10	io:custody.seize	4b91b312b96d41f98f616b965f7bef55
926	2026-12-19 22:15:43.896172+00	c1a59bb9-9b71-4189-8214-677fefb124ce	7807a5b6-9146-4ddf-a743-60ca3f017776	custody_item	28e6d570-4793-445a-98c5-c96495b4366a	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	0c7adf0df39b454388042a10d3f7c228
927	2026-12-19 22:15:43.925729+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	fd7c72797cbf404d842fbc3aa5a0f56c
928	2026-12-19 22:15:43.925729+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case.move	allow	ordin.capabilities	10	sho:case.move	fd7c72797cbf404d842fbc3aa5a0f56c
929	2026-12-19 22:15:43.954168+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	2fcb59a7ac70438f9d5cf530a2f2083d
930	2026-12-19 22:15:43.954168+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case.bundle	allow	ordin.capabilities	10	sho:case.bundle	2fcb59a7ac70438f9d5cf530a2f2083d
931	2026-12-19 22:15:43.986963+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	new	case.create	allow	ordin.capabilities	10	sho:case.create	f905be9809444d428f83fa2cee766fa7
932	2026-12-19 22:15:44.000575+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	6d6b91c18afe4fd5a85dd6975fd58583
933	2026-12-19 22:15:44.000575+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	case.assign	allow	ordin.capabilities	10	sho:case.assign	6d6b91c18afe4fd5a85dd6975fd58583
934	2026-12-19 22:15:44.026153+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	bcaceef09ee24c4793cafe5878ca681d
935	2026-12-19 22:15:44.026153+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	case.move	allow	ordin.capabilities	10	io:case.move	bcaceef09ee24c4793cafe5878ca681d
936	2026-12-19 22:15:44.068447+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	d725c4ccaf9b473793ef55bab262b683
937	2026-12-19 22:15:44.068447+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	document.upload	allow	ordin.capabilities	10	io:document.upload	d725c4ccaf9b473793ef55bab262b683
938	2026-12-19 22:15:44.109282+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	new	case.create	allow	ordin.capabilities	10	sho:case.create	12c303e48bbe4475984d38b680a5c8a8
939	2026-12-19 22:15:44.123351+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	3a3105ca44034b40becfcdc0503c21dd
940	2026-12-19 22:15:44.123351+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	65be8a71-0002-4e35-9e40-cb6b7888169d	case.assign	allow	ordin.capabilities	10	sho:case.assign	3a3105ca44034b40becfcdc0503c21dd
941	2026-12-19 22:15:44.14679+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	a33c67d3c88d4f7ebae16ae73feeee33
942	2026-12-19 22:15:44.14679+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	case.move	allow	ordin.capabilities	10	io:case.move	a33c67d3c88d4f7ebae16ae73feeee33
943	2026-12-19 22:15:44.453982+00	3935c967-9a6d-4f09-8969-0c9cdd53c892	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	303516302a25469c9b4f228340621298
944	2026-12-19 22:15:44.453982+00	3935c967-9a6d-4f09-8969-0c9cdd53c892	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	65be8a71-0002-4e35-9e40-cb6b7888169d	document.upload	allow	ordin.capabilities	10	writer:document.upload	303516302a25469c9b4f228340621298
945	2026-12-19 22:15:44.494258+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	8f7fd630b217425f94193f16dfe9c799
946	2026-12-19 22:15:46.530589+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	4405143f217e4c6cad86084eacaa0ac9
947	2026-12-19 22:15:48.580498+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	82a6f8b42ecd4fd29474b9c3d255f186
948	2026-12-19 22:15:50.609817+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	ab1ca4e3b5424bf2b4a29b88461db365
949	2026-12-19 22:15:52.64979+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	4b03bce4f9cf4206b0b2d886ae0401c4
950	2026-12-19 22:15:54.682529+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	8fe51511ddf940d8b1a8d0606d18f223
951	2026-12-19 22:15:54.700313+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	973c2a51d1604afb8d24bc4202e4a68b
952	2026-12-19 22:15:54.700313+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	65be8a71-0002-4e35-9e40-cb6b7888169d	case.transfer	allow	ordin.capabilities	10	sho:case.transfer	973c2a51d1604afb8d24bc4202e4a68b
953	2026-12-19 22:15:54.723269+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	new	case.create	allow	ordin.capabilities	10	sho:case.create	fef750ab2116474d8751d9ce522d7d99
954	2026-12-19 22:15:54.735174+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	station-post	fa3564ef534641e38661824ff1b20f7d
955	2026-12-19 22:15:54.735174+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a70726-fcc7-429f-8bab-cde0d2f41183	case.assign	allow	ordin.capabilities	10	sho:case.assign	fa3564ef534641e38661824ff1b20f7d
956	2026-12-19 22:15:54.780816+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	station-post	bf77f491ff67416cbe1e82f3fd6f652e
957	2026-12-19 22:15:54.780816+00	5843b920-6d1f-4690-883b-1c65babd9582	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a70726-fcc7-429f-8bab-cde0d2f41183	document.upload	allow	ordin.capabilities	10	sho:document.upload	bf77f491ff67416cbe1e82f3fd6f652e
990	2026-12-19 22:16:09.127186+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	cae0f4bfc1664d519153a9002eac1d60
1046	2026-12-19 22:16:11.928642+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	supervisory-post	7e10ec6a95e54e1ba5244f76d7a1fea5
1101	2026-12-19 22:16:13.59666+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	a82e593762aa4c90bf63f2b76182351f
1109	2026-12-19 22:16:13.69288+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	3d54ce9db6754e41a6bebe5e435ead43
1116	2026-12-19 22:16:13.812196+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	c6e8fe3c927f4735915a7658271bc787
1126	2026-12-19 22:16:14.467236+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	e1bf892ae4964162af1c806c54cf4f5c
1133	2026-12-19 22:16:14.852086+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	supervisory-post	688d6cf8cab0461cb6724742d5e88d67
1142	2026-12-19 22:16:14.916029+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	supervisory-post	4f6996e6204c437fad58282ce0257ffc
1150	2026-12-19 22:16:15.055643+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	supervisory-post	64cdf45322cb462fbe47039aa4b3a614
1158	2026-12-19 22:16:15.393645+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	693d30bbf08b401eb3b06e65f580d7d9
1159	2026-12-19 22:16:15.400984+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	c18fc301e1bb44ba94192c29795a03bb
1197	2026-12-19 22:23:31.025358+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	478a9d9fc6694071b2924575e7cdf152
1209	2026-12-19 22:23:31.123779+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	4c38f36773ed4e0091de6bf430261744
1172	2026-12-19 22:16:15.501523+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	ab27f07c3c6040f5b7ea3737b74535d2
1174	2026-12-19 22:16:15.509523+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	732c49cf0bf2450a9093e31b214ff26a
1178	2026-12-19 22:16:15.561965+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	244cd3143c8c4f21870dc2ace846c61a
1183	2026-12-19 22:16:15.680045+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	b6d34a51173f4c7187539fb56cdfb3a6
1184	2026-12-19 22:16:15.692337+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	3a720c219a2344968c75203c9a4a398d
1188	2026-12-19 22:16:15.8373+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	85b92fb2d35c49a99e4ae01399df0f4b
1191	2026-12-19 22:16:15.843011+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	e16272fb87e2482fbea260592b4a0b43
1192	2026-12-19 22:16:15.886305+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	98c271f262ff4edb96a85eb0c8d45e8f
1215	2026-12-19 22:23:31.189958+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	263aedf5271e49f284c3eea9d465bdbd
1222	2026-12-19 22:23:31.356973+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	37c501efd2d74e2da38c1ad781d333c4
1227	2026-12-19 22:23:31.39921+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	aa760234ce6c4bcd8ee7e381b0bf8b3d
1230	2026-12-19 22:26:15.5675+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	48c6a2fad3f3400db0a91af883afc323
1232	2026-12-19 22:26:15.747476+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	360d59dd080a4ec5bbf167e6c8cda7f4
958	2026-12-19 22:16:08.606247+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	4f98136c6d3a4d4c8a561aa4f1d014ab
1200	2026-12-19 22:23:31.026719+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	284cc65bd1984de48056da77caf62abe
974	2026-12-19 22:16:08.904004+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	1bf087ced9e8438e9e848dfde66860da
982	2026-12-19 22:16:08.966881+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	d176337154844dada7b9e9c1bec2dbb8
991	2026-12-19 22:16:09.13517+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	fcaf3218bd4f4ca685a309012ae28fb0
1052	2026-12-19 22:16:12.264894+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	221c6cc7fb974cbdbf2b88eeee38e25c
1059	2026-12-19 22:16:12.325156+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	71838d56674e4d10a9595bd4e4dd2d32
1068	2026-12-19 22:16:12.445053+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	8706914829b44b019a84a556dac19f83
1072	2026-12-19 22:16:12.974701+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	a713d09a37064a11b0e77ed0b64b0e43
1080	2026-12-19 22:16:13.023602+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	932fa6cdf32c44d5a512f7b8847f2f81
1085	2026-12-19 22:16:13.0742+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	d2a49e9da74c40ebaeab8aae19c7896f
1091	2026-12-19 22:16:13.170428+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	d019471639de44acb894e36d0d5e134b
1102	2026-12-19 22:16:13.605546+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	ad6c04f734a249ddbf596bd31a602d05
1105	2026-12-19 22:16:13.647642+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	b892c6e8378a4a0aa22dc91313929fa3
1223	2026-12-19 22:23:31.359067+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	60093454d45c4cbfb547228ce3a0ee44
1115	2026-12-19 22:16:13.810616+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	c7b0bc24111d41e88c5ae36e0eb9d8ab
1117	2026-12-19 22:16:13.806697+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	5239701c18a84832ba6d26a4b4e78f75
1119	2026-12-19 22:16:13.839706+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	e58bb2887ced46f4baf2bab57cc66bd2
1122	2026-12-19 22:16:14.270003+00	10905888-2fe3-41e3-95ba-b5ff047105a9	cd621d6e-ebb1-4e4a-a1f5-7ea79c3d113a	jurisdiction	37843da0-0c2d-4b11-8f4f-607192fc6199	case.transfer	allow	ordin.capabilities	10	sho:case.transfer	ef97df51fb724cfea820ff5701bcc163
1134	2026-12-19 22:16:14.859312+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	supervisory-post	ba40d78015344da282208a877a56e44d
1228	2026-12-19 22:23:31.401832+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	fffae9e85a3942b8802bf2bb24c832fc
1145	2026-12-19 22:16:14.949298+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	supervisory-post	d267671a6c914e43aa9ebfbdc16d95ab
1170	2026-12-19 22:16:15.492986+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	97a80f2b07c143d182f6151bede7de9f
1181	2026-12-19 22:16:15.675743+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	dd464cd6ee14481faf38ca6b76c03f20
1186	2026-12-19 22:16:15.700563+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	75a882266ac04b9682e9f310f0dc9433
1189	2026-12-19 22:16:15.836184+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	13d5cd24192d4b5787e9e3590d5470f1
1193	2026-12-19 22:16:15.886725+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	37049db09e3f4071873da3528eaac1c7
1247	2026-12-19 22:26:15.894214+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	06fcb6057ef04af79a58279d48a26268
1255	2026-12-19 22:26:16.128896+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	4b63561eee8e48fda8bb16f1d7bd34c7
1266	2026-12-19 22:26:37.531887+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	29af4c99718040bb8a3d5ac70649500a
1271	2026-12-19 22:26:37.582676+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	5515328ccd4f4e7da6f4942a74e92b6e
959	2026-12-19 22:16:08.614664+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	04abca363710452b90ee0c912b4f44bf
960	2026-12-19 22:16:08.777905+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	16b9ec474fcf472aa836f205a9efda31
1201	2026-12-19 22:23:31.047778+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	8c4576fcd21749cf8b52d794ab9cb9b7
973	2026-12-19 22:16:08.885391+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	b45545d724da41768c6d451e1dd3dd89
980	2026-12-19 22:16:08.943793+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	2def9adec9a446f5a4d66c8d8e33c96f
988	2026-12-19 22:16:09.101513+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	ef4a3e8d1c92487eb48916fde55a7b6c
1204	2026-12-19 22:23:31.103633+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	29d9c988c9f547368242e6bf808d9065
998	2026-12-19 22:16:11.084244+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	850aed853897408f8c60e1d5fdff7289
1002	2026-12-19 22:16:11.12838+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	26089490a44740e8be430a34ce552557
1009	2026-12-19 22:16:11.180324+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	618d33d127584b039d646c14ed346f1c
1225	2026-12-19 22:23:31.369713+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	9dd958451404444688b419a0aac8e84e
1015	2026-12-19 22:16:11.333685+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	50c39a70bb9b4f5db44389ba391c13bf
1018	2026-12-19 22:16:11.342276+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	092cbc5d3cea4185a6469fe13447258b
1020	2026-12-19 22:16:11.366981+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	32df5dbf6fe943119587eb1b0e0ec770
1231	2026-12-19 22:26:15.745999+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	b9b9a9cf6a3746b7b9c0866ae3e4456f
1034	2026-12-19 22:16:11.762041+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	supervisory-post	5a6e96c291bf4924bce58761aa3565f1
1044	2026-12-19 22:16:11.902037+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	supervisory-post	44391dda79bf40e78293279834f91ce9
1050	2026-12-19 22:16:12.253211+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	9b0470a86fb54438b2c1f9c47cafcbd1
1053	2026-12-19 22:16:12.248191+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	dbcf6ece8c164ef784bd7d0db22a6294
1057	2026-12-19 22:16:12.304424+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	f502a2d724b04dc4956fe5000fee6869
1063	2026-12-19 22:16:12.366373+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	54b2a24eb795408ca30ced302aa37c28
1237	2026-12-19 22:26:15.76911+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	ecd44e671d6d45f086a761f726201901
1103	2026-12-19 22:16:13.607784+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	5e7d56554ba2458f946631d5f5da4746
1112	2026-12-19 22:16:13.704716+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	bca0b3721467496caf59c44221da5865
1245	2026-12-19 22:26:15.877544+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	ed635ffd10264dfd9213c74d00e081e7
1173	2026-12-19 22:16:15.496831+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	54ad90db399b4f998f6bd3cf4e51ce95
1180	2026-12-19 22:16:15.673637+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	611f09506ce74cf4b55c33a86ba2e7ec
1185	2026-12-19 22:16:15.71181+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	82a824725c0f421b8df473999d139fe6
1187	2026-12-19 22:16:15.706531+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	e54634b9f2c8424bbadf8268e8053916
1250	2026-12-19 22:26:15.901261+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	9b598b581a3a41a69e500eea524b06cc
1253	2026-12-19 22:26:15.970005+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	e1be3cd1ebe44e5181453de4e2feca4b
1256	2026-12-19 22:26:16.130992+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	9c56f5d2b35a49908f8136da1b8f7b09
1259	2026-12-19 22:26:16.146391+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	4f2f57d4528c4c69802bd61dbb7ca3d9
1260	2026-12-19 22:26:16.169034+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	2ea773e251274461b5cc34a14018849e
1263	2026-12-19 22:26:37.480175+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	0f90befdf30145c1814ce0f4977fe6d8
961	2026-12-19 22:16:08.779565+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	af548bd0df0a4d0fb5592cec0e7d84a5
969	2026-12-19 22:16:08.868662+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	723ef44dec2e434ab993cf7ea04f7276
978	2026-12-19 22:16:08.936306+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	15477bd1af64474a8061200e9f8b4b98
986	2026-12-19 22:16:09.102813+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	fab6f380b51c4dc09de840b7b0ca99a9
1001	2026-12-19 22:16:11.076329+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	f806fee24f6e485293596deaa560130e
1006	2026-12-19 22:16:11.149578+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	82ee1168528f4ef084793f611c4200f8
1011	2026-12-19 22:16:11.206997+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	station-post	188966f01cd649e292f4d965da2d828c
1016	2026-12-19 22:16:11.333057+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	171fa848ba8b4de8adf0f3899b6ed820
1025	2026-12-19 22:16:11.691908+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	supervisory-post	5b1743cd16554bfa98a3b758d207b1e3
1037	2026-12-19 22:16:11.770736+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	supervisory-post	6cfde330eea24218b04516f3b053c575
1043	2026-12-19 22:16:11.896739+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	supervisory-post	6db83de430f84404aeb2c51cc0a7f728
1049	2026-12-19 22:16:12.241185+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	c74fdfb194aa410396a5ce470c16f085
1055	2026-12-19 22:16:12.257702+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	20243c2d1e3b4f93b29a8e4becaa7929
1058	2026-12-19 22:16:12.315116+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	3a069c97fb904a1aace92fe053a9deb9
1208	2026-12-19 22:23:31.126279+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	25b107164caf482c884605c00f57ae90
1065	2026-12-19 22:16:12.443525+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	df3570328fe149cea9b98c124e6e53d4
1069	2026-12-19 22:16:12.450597+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	908e5388b3e845b685b1620afc78fc52
1219	2026-12-19 22:23:31.220919+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	e7964debfec8431d8e903a6eac1dfc17
1079	2026-12-19 22:16:13.017677+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	7f0603dd25d7413ca1e7e1f69750af25
1084	2026-12-19 22:16:13.057378+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	fc796c3405b64ccb99205fe2098d8dd1
1248	2026-12-19 22:26:15.898557+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	9f01d6ee09cc44fdad9efc98b50fe363
1089	2026-12-19 22:16:13.170181+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	6063013bea43424483fc0c6b815aa455
1094	2026-12-19 22:16:13.20171+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	211ec79109cf465b83327e5dbfaa9a16
1121	2026-12-19 22:16:14.098832+00	10905888-2fe3-41e3-95ba-b5ff047105a9	effde548-1355-4854-87c4-c81117c8a0b4	audit	ab930950-21a0-4e1a-a40c-ab95832e94ba	audit.read	allow	ordin.capabilities	10	auditor:audit.read	49a567762e3142688a47b28b60eae3e5
1125	2026-12-19 22:16:14.424668+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	fdf05993c4fb48e59088d3e9a2b42161
1128	2026-12-19 22:16:14.594135+00	10905888-2fe3-41e3-95ba-b5ff047105a9	7807a5b6-9146-4ddf-a743-60ca3f017776	malkhana	cd41c183-72b2-4196-9a52-208b1e9ef886	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	a461db9b0d9143b8a28291418dafb5e5
1130	2026-12-19 22:16:14.816964+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	supervisory-post	f5c7af8a31634b818711f66101b19d94
1138	2026-12-19 22:16:14.891902+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	supervisory-post	a45f41a4c42f45b39706c3abc622972b
1151	2026-12-19 22:16:15.055948+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	supervisory-post	e0e2ed060be3459da7132b22e6c60633
1154	2026-12-19 22:16:15.228656+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	8dd2c91b97df4a57b7b1f930e0d84891
1254	2026-12-19 22:26:15.980604+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	8c416a626dbb4b5f85019f56fa114d4a
1161	2026-12-19 22:16:15.416238+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	fbc3810d087543f39ada573579a5c7b7
1163	2026-12-19 22:16:15.4054+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	b224c6f3436441b39ad31b98653cb616
1257	2026-12-19 22:26:16.134678+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	ba16f7adf4984bbc990bb51ff66f49ee
1171	2026-12-19 22:16:15.495006+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	e561d5f831a94508935bede1dcd0b759
1176	2026-12-19 22:16:15.53071+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	d21ccdad35434428b9e10ba3600ebb9c
962	2026-12-19 22:16:08.78837+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	cda6d0c4750744b5bac9d4eabd115249
1214	2026-12-19 22:23:31.186113+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	abf0e5ac14864e8199cf81e95b35ab12
1224	2026-12-19 22:23:31.361632+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	d02825381e194be099b9b2db7d6bcec1
983	2026-12-19 22:16:08.979422+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	2a59bbedcc374d278a34809dcc23cddb
1021	2026-12-19 22:16:11.365582+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	station-post	0be035cb0983455184f322b38c7d80f2
1075	2026-12-19 22:16:12.969001+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	f1c54a5caa5a49eb886286cb1f805264
1086	2026-12-19 22:16:13.074493+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	0770f74b9c334f8cb1a3340bf9025497
1261	2026-12-19 22:26:16.16079+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	017da9a96b0c40dfa02474f1e1aa2514
1140	2026-12-19 22:16:14.909578+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	supervisory-post	6adba05fda1b4de488168a2bebe2f2a2
1152	2026-12-19 22:16:15.057721+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	supervisory-post	6216faab63604af6abc68196b6249575
1155	2026-12-19 22:16:15.229769+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	585224f9d8cf43118dcebd3f11aee26c
1157	2026-12-19 22:16:15.395793+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	997851fa31ea43e59d2265236f276eb0
1167	2026-12-19 22:16:15.450985+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a1cc619d2b2d49939e8f1c9ea0cddcba
1175	2026-12-19 22:16:15.523406+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	bade3605657d4f688b1cf7aed1ce8f99
1177	2026-12-19 22:16:15.547973+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	6e1e92f4bea1477db21483a7288f0234
1179	2026-12-19 22:16:15.565803+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	3613e5b9f8f842938c46c0edba316d16
1182	2026-12-19 22:16:15.678226+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	54ae7094dfbc4fd68ca17b25f6376628
1190	2026-12-19 22:16:15.836496+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	17c80c3aac094bb0b2983c19a057c871
1194	2026-12-19 22:16:15.887315+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	a72c0f70c931452eadf966565dbbcb56
1269	2026-12-19 22:26:37.530451+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	044f9bc1585a46d88333b2790d267c11
1276	2026-12-19 22:26:37.621861+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	f52ce10b5e494001a935452166be1732
1284	2026-12-19 22:26:37.740785+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	5a8c41309ddc4517b55061e528c070cd
1285	2026-12-19 22:26:37.745434+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	a37f0b122b1041f7acf489fd0348b92b
1287	2026-12-19 22:27:57.791851+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	bf65497ec232430ebe1f707d32a4fac5
1288	2026-12-19 23:14:39.61916+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	68568e66d198404e97f0b55e756000e6
1292	2026-12-19 23:14:39.791531+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	0bced1ee737648d486146baa6e2c289c
1293	2026-12-19 23:14:39.782946+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	72601ce114c0472395f09351f3113204
1294	2026-12-19 23:14:39.854786+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	8acdd7b7821e427da80f6bd2a60c22e6
1295	2026-12-19 23:14:39.851867+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	90f87973835b4e8ba6f69184b1bb189a
1296	2026-12-19 23:14:39.850349+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	9008032adaa0422f8c307bbaefda9a32
1297	2026-12-19 23:14:39.845892+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	0fb757afc2964f299922949910211817
1302	2026-12-19 23:14:39.93457+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	cbd096ecbc0b4f1b96f6cd9f4f2bd49b
963	2026-12-19 22:16:08.792436+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	80c043d42d944d2db776c6b63b0407dd
1220	2026-12-19 22:23:31.235394+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	97315f3df0194e11845e6e3fc67030ca
977	2026-12-19 22:16:08.924821+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	ef21931a0e93491dbb027b1a8d384573
985	2026-12-19 22:16:09.098804+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	064abedf44664bd8998ea1843a7362fe
993	2026-12-19 22:16:10.900945+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	jurisdiction	cd41c183-72b2-4196-9a52-208b1e9ef886	case.transfer	allow	ordin.capabilities	10	sho:case.transfer	73e687f81c8e4805bcc58994b0055b31
994	2026-12-19 22:16:11.017122+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	f0afe78894ca4b689334d90179050781
996	2026-12-19 22:16:11.07995+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	feaedcec94d64702906c6f0bc5e8351c
1004	2026-12-19 22:16:11.13848+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	station-post	f52f3aa95aec45fdba5f478ad120b5a4
1262	2026-12-19 22:26:16.164448+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	b54bb9aa8c074e1d8822d893a51fb1fb
1014	2026-12-19 22:16:11.219613+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	e98056cb2f0c4e4bab9f67f1d6004c72
1027	2026-12-19 22:16:11.685355+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	supervisory-post	6d2d53c6f9f748129e77592ef890413f
1036	2026-12-19 22:16:11.768775+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	supervisory-post	481310720ddd45bbb5e48b1c8dec1151
1042	2026-12-19 22:16:11.897835+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	supervisory-post	127aec0a82b9411c9f723f18b6cf76c0
1047	2026-12-19 22:16:12.20253+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	7c893db5aeb84c98917990cda7d140b5
1054	2026-12-19 22:16:12.280459+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	897bf0a89a994f9887c90720d52e8ea3
1270	2026-12-19 22:26:37.530139+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	81f5e5eae1654713bc7631e41d3d447c
1067	2026-12-19 22:16:12.444792+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	199bcc69ad6644749e1d917e231a48fd
1071	2026-12-19 22:16:12.928521+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	a1f7e3a81d0a49a189bdd7d70fe1bb76
1073	2026-12-19 22:16:12.982974+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	967ae6257f8b44cab0d1aac460bf7e3f
1076	2026-12-19 22:16:12.970705+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	0fcce2a7303541129ad6b48862461fea
1082	2026-12-19 22:16:13.037947+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	c2c3526aea5d42da8a8cf3a0316bd167
1090	2026-12-19 22:16:13.171238+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	station-post	2da2ee4524114d53a777ed558bc010e5
1093	2026-12-19 22:16:13.184399+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	station-post	2551aaea9ef84b2fb21ed4e519f0abdf
1095	2026-12-19 22:16:13.339419+00	10905888-2fe3-41e3-95ba-b5ff047105a9	3f1d7caf-eb60-4d75-a708-00398bddd7ef	jurisdiction	335da688-1fb2-4aca-86ec-ccc546d2c933	supervision.counts	allow	ordin.capabilities	10	dig:supervision.counts	ec466c906739429fb540cd766207673a
1283	2026-12-19 22:26:37.744693+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	dfc7a8f9b2f34add989deb6c55afe393
1099	2026-12-19 22:16:13.613711+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	ef07418c0715474fa7571ca7b23a5510
1286	2026-12-19 22:26:37.775781+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	bef3747ca2724e6a835093de024269bd
1106	2026-12-19 22:16:13.659274+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	4fb20a1038b64db2b9ecd1100bec599b
1289	2026-12-19 23:14:39.617464+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	case.transfer	allow	ordin.capabilities	10	exploring-administrator:case.transfer	8a9c375b87cf44cea94823ce1768674e
1111	2026-12-19 22:16:13.701955+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	6334681eb4574b22ba4d4c4f527a9bb2
1113	2026-12-19 22:16:13.721045+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	c8f02f23de614d4f83042b8a9fa33983
1118	2026-12-19 22:16:13.814466+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	20ff975b35d94f97b91df0801b14a90a
1124	2026-12-19 22:16:14.42064+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	d9c6f6ba805f463f90d472a403e9f7b1
1131	2026-12-19 22:16:14.842498+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	supervisory-post	7714f8afc80148ac8d8204848686caae
1290	2026-12-19 23:14:39.775573+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	a8eb181721cb421aa02e87e1b748b71c
1291	2026-12-19 23:14:39.78223+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	3cc9664bd59742b096a766f481c00864
1144	2026-12-19 22:16:14.925876+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	supervisory-post	beb460072ac84e48a43469a2a7dc8e96
1147	2026-12-19 22:16:14.957499+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	supervisory-post	c399ace2f80443ed89bd31faf5d40f65
965	2026-12-19 22:16:08.807239+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	24b778bd720c405298e3da604f063dd2
975	2026-12-19 22:16:08.904986+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	7b4e048d3ad645929bf6eb2a9acd94b5
987	2026-12-19 22:16:09.107921+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	c6ea84e499724d0c896b473cbb5ab007
992	2026-12-19 22:16:10.778021+00	10905888-2fe3-41e3-95ba-b5ff047105a9	566bb187-851a-4b5a-83fe-d9f17653aa2a	court	566bb187-851a-4b5a-83fe-d9f17653aa2a	case.bundle.read	allow	ordin.capabilities	10	court:case.bundle.read	0f5acfd26e32476ab222125591eeb2d1
995	2026-12-19 22:16:11.018858+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	6c0cf318757343f49bafe40af41d8041
1229	2026-12-19 22:26:15.555653+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	jurisdiction	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	supervision.counts	allow	ordin.capabilities	10	exploring-administrator:supervision.counts	3ccba79310164d9b97f5c20957fa294d
1233	2026-12-19 22:26:15.740698+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	df418212c6744e258977ec6e0176e348
1007	2026-12-19 22:16:11.166464+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	8cf6787c33654120a4d89026d0d2ea32
1019	2026-12-19 22:16:11.345658+00	10905888-2fe3-41e3-95ba-b5ff047105a9	42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	2c826fd631934610a28f31ef3d1c24a4
1022	2026-12-19 22:16:11.530798+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	jurisdiction	05653ee3-3d8f-4793-a5b1-088334b567b9	supervision.counts	allow	ordin.capabilities	10	sdpo:supervision.counts	09f347a546e548ab801615653ea05509
1024	2026-12-19 22:16:11.68508+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	supervisory-post	c9b2517de289429b9e99d40d516dffc1
1028	2026-12-19 22:16:11.690958+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	supervisory-post	ef9999ac976e4294b9b204799d8cad66
1251	2026-12-19 22:26:15.923459+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	54ca8b208f064aad9385d54fb5b3b7f5
1035	2026-12-19 22:16:11.766989+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	supervisory-post	e4619d84a9c045f596b0543a20d9f313
1040	2026-12-19 22:16:11.8146+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	supervisory-post	3b88e121297c438892fa2e7b06b7759c
1041	2026-12-19 22:16:11.896252+00	10905888-2fe3-41e3-95ba-b5ff047105a9	e855439f-58ce-4a69-af81-a88aa182d837	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	supervisory-post	c84087012ef74c988a01bab89d2fc900
1264	2026-12-19 22:26:37.500563+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	600d0fffd9064448b7700551b38204e3
1056	2026-12-19 22:16:12.290845+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	station-post	c11b2379e9054ec787e15d09a77939bc
1066	2026-12-19 22:16:12.443938+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	station-post	832f7b906f5c429ea8c619f0f4139633
1070	2026-12-19 22:16:12.477534+00	10905888-2fe3-41e3-95ba-b5ff047105a9	526f2152-b347-4075-9349-13dd46fba51e	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	38f859ec1458449ea5ee9d4335d92aa6
1083	2026-12-19 22:16:13.044575+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	station-post	259c33e5550a4c2fa328c7692991ee22
1092	2026-12-19 22:16:13.17151+00	10905888-2fe3-41e3-95ba-b5ff047105a9	8c8481f0-9a83-4b35-883b-77d23f35ba94	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	station-post	a6349b07a19b421c97eeb7f2d786106a
1277	2026-12-19 22:26:37.630676+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	dcbc02f26a2e4d30ac038eb731ec287f
1100	2026-12-19 22:16:13.618078+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	4b08591d3bf0478b8b1c4296f2e8164f
1108	2026-12-19 22:16:13.689523+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	98fc36d9adee4695a6da62e32df2da42
1114	2026-12-19 22:16:13.808807+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	1674cd8931ae45cab373a1d37c4307ff
1120	2026-12-19 22:16:13.963257+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d56de590-3dbd-49e5-8b7a-b02a6ee767e4	lab	d56de590-3dbd-49e5-8b7a-b02a6ee767e4	custody.examine	allow	ordin.capabilities	10	fsl:custody.examine	617467d9cfaa48e083c92edcdf9cb82f
1278	2026-12-19 22:26:37.637978+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	817f0119e48e478d9c4821a4a54dfd9f
1127	2026-12-19 22:16:14.577913+00	10905888-2fe3-41e3-95ba-b5ff047105a9	7807a5b6-9146-4ddf-a743-60ca3f017776	malkhana	cd41c183-72b2-4196-9a52-208b1e9ef886	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	e30f098cc66740908764db09f1280fa0
1129	2026-12-19 22:16:14.702154+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	jurisdiction	ab930950-21a0-4e1a-a40c-ab95832e94ba	supervision.counts	allow	ordin.capabilities	10	sp:supervision.counts	2b2c0a1b7d934ac5b411dd5f65ad0bfc
1281	2026-12-19 22:26:37.739362+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	68c9d7ad87ac4212b1522d75984bd5e9
1282	2026-12-19 22:26:37.740275+00	10905888-2fe3-41e3-95ba-b5ff047105a9	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	ad2ffa9df5264e659de77fce6cf38ca1
1139	2026-12-19 22:16:14.897096+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	supervisory-post	a2a979cfd2094b0bb932f60a09be4466
1146	2026-12-19 22:16:14.951113+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	supervisory-post	3ca84c36149746bab52fbc557cfdfc62
1148	2026-12-19 22:16:15.05499+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	supervisory-post	24341d62db8e423e875043ea8782a919
1149	2026-12-19 22:16:15.055283+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	supervisory-post	313e63226c4b43a3accb87792ffa9209
1153	2026-12-19 22:16:15.0841+00	10905888-2fe3-41e3-95ba-b5ff047105a9	0c3eda85-27b5-4a48-bff4-2eb54015c466	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	supervisory-post	262549e186dc4f8496f72b89a8d49025
1303	2026-12-19 23:14:39.927517+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	d5059d5f8a164d6cbac5b514c82242bb
1304	2026-12-19 23:14:39.936876+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	24bf390c1b82435fb0e9fe64a8035a77
1317	2026-12-19 23:14:40.157821+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	73745858f8e342e5b1ca7ccd68645b2b
1323	2026-12-19 23:14:51.215728+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	ad289ea3a35944a8841130fde2a70469
1328	2026-12-19 23:14:51.334074+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	83257dbe314f4dc1a40524fdf92e4aa7
1332	2026-12-19 23:14:51.471241+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	a214b2eda43e43e8aef79a99810d9828
1334	2026-12-19 23:15:39.037481+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	9f56cfcd0f7b4dd9b50d061281a512e4
1338	2026-12-19 23:15:39.183606+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	62f85e6b9c4340c694bce2d8ab90d322
1341	2026-12-19 23:15:39.229219+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	f04fa425b6204254bab19b8fa1be125e
1305	2026-12-19 23:14:39.949065+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	b69231b8b4ce47e8909f45d4817634f4
1314	2026-12-19 23:14:40.155914+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	exploring-administrator	ab03b2f6f7a3445d9ad1ce5a905cbd04
1319	2026-12-19 23:14:40.189296+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	feedc46abc0f44f68cd3ce63d1044b7d
1327	2026-12-19 23:14:51.325329+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	d81b876afb7b450ea3aadb39be39d84d
1333	2026-12-19 23:14:51.592813+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	a57b2ea6b93b4e4dab561d15eaa21b7f
1340	2026-12-19 23:15:39.186066+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	795685003153411aa59a2f9048cff291
1306	2026-12-19 23:14:39.953968+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	exploring-administrator	68b5783d64fd4570ad3124c6374e66b0
1318	2026-12-19 23:14:40.168021+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	exploring-administrator	fcfdf2469b274e7298f8d9af4853c566
1325	2026-12-19 23:14:51.32254+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	8e17842e8bcb409e82b3a846bd3cf22b
1331	2026-12-19 23:14:51.438051+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	6099fea7096d4660bef4a2419fe9dbef
1336	2026-12-19 23:15:39.178876+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	6f9825c23c75425d91454ff6c5e877b9
1345	2026-12-19 23:15:39.397556+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	acc440d04f174f08a30ea22a95666641
1348	2026-12-19 23:15:59.517393+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	de3b21e6d0a646158e6ced28e4658951
1356	2026-12-19 23:15:59.657083+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	a76dd2a225db4fdd8f0f2f110c9f7364
1363	2026-12-19 23:18:00.869063+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	522bb13688284dd58bd5a73a5079b504
1373	2026-12-19 23:18:06.234453+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	8f58ff31ee144ec785fe318f7b84d4b0
1377	2026-12-19 23:18:43.340102+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	9f88bf8db10346f882fa857d0f5a78c4
1382	2026-12-19 23:18:43.404704+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	86f5809e0b294f91b624fb6fd7e71b65
1384	2026-12-19 23:18:56.954083+00	10905888-2fe3-41e3-95ba-b5ff047105a9	7807a5b6-9146-4ddf-a743-60ca3f017776	malkhana	cd41c183-72b2-4196-9a52-208b1e9ef886	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	104cfa8bb4604a3cb1a2067f4e1bea59
1385	2026-12-19 23:20:22.810244+00	10905888-2fe3-41e3-95ba-b5ff047105a9	7807a5b6-9146-4ddf-a743-60ca3f017776	malkhana	cd41c183-72b2-4196-9a52-208b1e9ef886	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	d899374df1a74306b54d876ce81ac606
1390	2026-12-19 23:37:45.81434+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	88256dea2464498a92a7463c426d48b4
1403	2026-12-19 23:37:46.115781+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	7123de804b2b4ef5a88e48dbb1e3de56
1409	2026-12-19 23:37:46.285435+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	b42d83c62dcd4a6394ee57befc0acef1
1417	2026-12-19 23:37:49.164283+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	b3a8d94c982c4a3ea3b9eb05820e225a
1421	2026-12-19 23:37:49.750746+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	9f6ef1ed4b7243c7a23b0c7e1c824005
1432	2026-12-19 23:37:52.154475+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	98da9d3591a54b85b2402231c0bdcb28
1436	2026-12-19 23:37:53.887832+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	192ed60d58fb44208f022f96ef085188
1442	2026-12-19 23:37:54.034503+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	f277421d7bd34ac58b99a48ce576784d
1446	2026-12-19 23:37:57.264411+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	92bb658aa3b6425c986691714bec3e40
1454	2026-12-19 23:37:57.461413+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	4ebc60a0c9894148a675b94e731023dc
1458	2026-12-19 23:38:00.134747+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	063cf86589a04361a3f50bac4f776d12
1463	2026-12-19 23:38:00.227972+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	268b7421226f486fbba143e5b644b8ba
1307	2026-12-19 23:14:39.983804+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	4cd19bb3332942ae9c41a78abc36bac2
1316	2026-12-19 23:14:40.160138+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	exploring-administrator	e319c1f0f5054203abb06d33babcf1c1
1322	2026-12-19 23:14:51.171596+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	886e31bce12c476ea8c1b19f64a3209a
1324	2026-12-19 23:14:51.322337+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	1283af9e54044eb086acdce6ab6cd59a
1337	2026-12-19 23:15:39.182135+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	e78d2ef624044c59a3b2e45921d80119
1343	2026-12-19 23:15:39.278532+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	6310a2b1ddd04a92abc6e49d588fe2f6
1352	2026-12-19 23:15:59.52364+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	d52eeaa858754e7a87866cd06543fdf4
1355	2026-12-19 23:15:59.629004+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	5f38ad6a75e3401f89e7a176e0a79416
1367	2026-12-19 23:18:06.066683+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	52468fcc8b0f4caeb1e6c72ea6854766
1375	2026-12-19 23:18:43.331826+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	2f10ad57ab2041c8af0956034deeef4b
1383	2026-12-19 23:18:56.91785+00	10905888-2fe3-41e3-95ba-b5ff047105a9	7807a5b6-9146-4ddf-a743-60ca3f017776	malkhana	cd41c183-72b2-4196-9a52-208b1e9ef886	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	7378bfecab3f4ab795865aa54b54229f
1394	2026-12-19 23:37:45.908092+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	83245dd056fe4a5ebcccd871f37e338b
1405	2026-12-19 23:37:46.267214+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	b29e7ce7b2dc490d975cf3b19dd16625
1411	2026-12-19 23:37:48.50329+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	1d3da5766e7a438d9c3109a252a7bc1b
1415	2026-12-19 23:37:49.169+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	1f9a68d581c04e57b07662b37ab2b4dc
1425	2026-12-19 23:37:51.99349+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	4f48a48038fd43718fab0bf4d870b4c3
1431	2026-12-19 23:37:52.08172+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	1e01e4483cc543e58c9b676b9c703918
1437	2026-12-19 23:37:53.904535+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	7b5b04e9ae6048bfa28df69163781fe9
1440	2026-12-19 23:37:54.035262+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	7cd65456a8ac4697a48d329eb99fa6a0
1444	2026-12-19 23:37:57.166767+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	4a0e9dfd137942dba0a8745283198fda
1449	2026-12-19 23:37:57.306687+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	33f6894a335d4f449573f7c6c8d41885
1450	2026-12-19 23:37:57.306687+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	case.move	allow	ordin.capabilities	10	io:case.move	33f6894a335d4f449573f7c6c8d41885
1452	2026-12-19 23:37:57.375178+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	aa449123140145acbde77693261ec463
1461	2026-12-19 23:38:00.198882+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	9670c8d483f64aaca1e2ebf5ac3ab233
1308	2026-12-19 23:14:39.993472+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	bebb4efc-7445-464b-91bc-b693886e2b10	read	allow	ordin.case_read	6	exploring-administrator	9dffe2aea2884820968947e5be475277
1315	2026-12-19 23:14:40.159855+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	dd43895baeb44704838a301153817bbc
1326	2026-12-19 23:14:51.324016+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	8e16c175562c4e5b840fc238bfa1bf46
1335	2026-12-19 23:15:39.075401+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	a35bf6909ac04ceaaeb336dbb415ebea
1339	2026-12-19 23:15:39.193983+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	84795b189c8e4369adb8e1b2b3d09f19
1344	2026-12-19 23:15:39.302201+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	080e0292798948aab2c3ddedb166f680
1351	2026-12-19 23:15:59.527438+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	a0e8f6d1481c489a84195ec458a7b96a
1361	2026-12-19 23:18:00.829201+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	a6a5a10209f14450b275a8fa422163bf
1364	2026-12-19 23:18:06.009942+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	9dada911c6404bbe925b480cbe9f8d8c
1368	2026-12-19 23:18:06.066376+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	482b49f0243c42209fff56cab37fd627
1369	2026-12-19 23:18:06.066376+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	case.move	deny	ordin.capabilities	10	prosecutor:case.move	482b49f0243c42209fff56cab37fd627
1371	2026-12-19 23:18:06.1154+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	dee59bc002744a1bbaefc8a5fae0f680
1378	2026-12-19 23:18:43.337223+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	39df868d712b45f5b85cbd13d3ab09bc
1380	2026-12-19 23:18:43.395399+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	12c213a3da5443be9f9640678838082a
1389	2026-12-19 23:37:45.824815+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	a2dc8b14d7d8415d9a8faa5a28966e68
1396	2026-12-19 23:37:46.006692+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	16c28fefbabe41c5a9002db4ac5b0fd8
1408	2026-12-19 23:37:46.273885+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	e3dec9246348455893ab741da65e2601
1414	2026-12-19 23:37:49.14826+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	867d74467eb543c5a298b9fb2881cfe7
1426	2026-12-19 23:37:52.001151+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	e371f409599b4ccbb869b30e6bc167c9
1430	2026-12-19 23:37:52.062276+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	6566ddb512f14308b626938fb35872b8
1439	2026-12-19 23:37:53.919008+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	46bdbea706dc4871b5cd31cf9e4a7b5b
1443	2026-12-19 23:37:54.035064+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	a21c9bfd5de7437c9defbc58902307fb
1445	2026-12-19 23:37:57.26264+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	d4f6a159c8f044e29123db60272923fe
1453	2026-12-19 23:37:57.4303+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	995883f625234b2d98bae0b0eee780cb
1312	2026-12-19 23:14:40.036444+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	38952cfa1d644a5a9d157c550b7f4b50
1320	2026-12-19 23:14:40.197455+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a70726-fcc7-429f-8bab-cde0d2f41183	read	allow	ordin.case_read	6	exploring-administrator	138cbdbb95fc4bed8dbbf4d8ab6dd9c4
1321	2026-12-19 23:14:40.207654+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	exploring-administrator	e496c952a9e44f9a8b2bed2cd45429d4
1329	2026-12-19 23:14:51.361429+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	84a09cb9a0d5444d94870e62c1c347de
1330	2026-12-19 23:14:51.366773+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	04aa7e9040ed41cb8220068ea6d64b53
1342	2026-12-19 23:15:39.218663+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	24049ae7cccd4d53970308e6a03f3baf
1346	2026-12-19 23:15:59.364335+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	4a123c684881479a8cc16fd0a97b0b0f
1347	2026-12-19 23:15:59.424728+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	31e8384f066048f19a77331115c89c41
1349	2026-12-19 23:15:59.525318+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	f925de86818f4b8589ba3d2a3fe27005
1350	2026-12-19 23:15:59.525514+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	5cdd87c9da73471db8c9192725750ee4
1353	2026-12-19 23:15:59.563975+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	78618c1752564d959582f252fe7f5757
1354	2026-12-19 23:15:59.565193+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	e0aacb4c990941e0901d1652ac854d2f
1357	2026-12-19 23:15:59.743154+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	exploring-administrator	8e8c9774e0c24b579f9fb0f495f5cd73
1358	2026-12-19 23:17:17.706517+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	exploring-administrator	960e20969caf47cc961f6c1b46532762
1359	2026-12-19 23:17:17.828769+00	10905888-2fe3-41e3-95ba-b5ff047105a9	d0298fe5-df38-46ec-acd1-a37a5130b213	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	review	allow	ordin.review	2	exploring-administrator	3f96398730c04f99b1ce01abb8486fe8
1362	2026-12-19 23:18:00.831012+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	8b26a364f4194ba5a098481a9f084fdb
1365	2026-12-19 23:18:06.0605+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	3d9d5539ba494024bb6786aea46cdb04
1370	2026-12-19 23:18:06.071465+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	eb1a0f6fe6134918a40c6a80cb63931c
1372	2026-12-19 23:18:06.159909+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	38448a453cd648ce916b8f6c3f47b381
1374	2026-12-19 23:18:06.258066+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	77c49e731f784389bcebc84165ff719e
1376	2026-12-19 23:18:43.327077+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	6e55157e174048379f4be2fb207f3748
1379	2026-12-19 23:18:43.397379+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	582aa409ddac4e018026ee4c6c728558
1381	2026-12-19 23:18:43.395844+00	10905888-2fe3-41e3-95ba-b5ff047105a9	c6685852-def2-4153-a21e-7be136dbc5cb	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	prosecution-grant	13df4b5af5814e3c8a08d85a6170ff5c
1386	2026-12-19 23:20:22.853156+00	10905888-2fe3-41e3-95ba-b5ff047105a9	7807a5b6-9146-4ddf-a743-60ca3f017776	malkhana	cd41c183-72b2-4196-9a52-208b1e9ef886	custody.keep	allow	ordin.capabilities	10	malkhana:custody.keep	d42289891c134e599b06b4b3849a9c2b
1391	2026-12-19 23:37:45.861259+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	16b150acc6c2488e86d0e9fccec2f724
1392	2026-12-19 23:37:45.888953+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	5a2f966613a44d4b925dd2c3c546283c
1393	2026-12-19 23:37:45.829313+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	c959b09712fe435f8ede0a068d30b157
1395	2026-12-19 23:37:45.842334+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	d5bd3afa879b4e4499569a2b576e8730
1397	2026-12-19 23:37:46.024501+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	858402595b7f45fcaad235900c369447
1401	2026-12-19 23:37:46.08174+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	3b4af534a39a41e4b1240942646bc828
1404	2026-12-19 23:37:46.098892+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	ef0100159b6f4786a5214bf2dc59dc1b
1406	2026-12-19 23:37:46.268564+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	5e4171d20b6a4c8e8379d482545d38b6
1407	2026-12-19 23:37:46.269035+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	3e9d9fc0abf54ae3a4fcde9e4cfb6e4f
1410	2026-12-19 23:37:46.340425+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	da266b7488534af8ac5de0dad4765bf0
1412	2026-12-19 23:37:48.551024+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	52ad1ddeec744ed5896f1396cd94fb11
1413	2026-12-19 23:37:49.133927+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	a18d846081db43abae7baa233788f123
1420	2026-12-19 23:37:49.6511+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	6e764770fc3445a7bb30901b4e7ec880
1423	2026-12-19 23:37:51.922767+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	448095c62e4945cebbe3150ff50a643d
1428	2026-12-19 23:37:52.02514+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	976ab36ccd3c420b8dd710a92cb228b4
1429	2026-12-19 23:37:52.02514+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	case.move	allow	ordin.capabilities	10	io:case.move	976ab36ccd3c420b8dd710a92cb228b4
1433	2026-12-19 23:37:52.170572+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	e63fc0de0a39498883653e2249289b2a
1438	2026-12-19 23:37:53.890154+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	d3bc48c1d8004995b472cb098c4acfd0
1447	2026-12-19 23:37:57.265104+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	2f895d8a91604a4489d832c39540e13b
1455	2026-12-19 23:37:57.487536+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	967b90a8027e42a79ac3fa4377b3eaa4
1456	2026-12-19 23:37:57.487536+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	case.assist	allow	ordin.capabilities	10	io:case.assist	967b90a8027e42a79ac3fa4377b3eaa4
1459	2026-12-19 23:38:00.149812+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	30706a5bfe4a415dad270c359293a560
1465	2026-12-19 23:38:00.256564+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	51ea667b403f4e07aec9b682f2f4f3db
1416	2026-12-19 23:37:49.135222+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	9c406c7949a348598ba4209e70e0899f
1418	2026-12-19 23:37:49.340635+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	79b3d2c90bc6426ebf4bbaa22bf1ce66
1419	2026-12-19 23:37:49.349432+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	53c326f423204fc5ace8033a1fa548d7
1422	2026-12-19 23:37:50.041887+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	25ed09016e814c7a82724f6dd85f6db6
1427	2026-12-19 23:37:51.994558+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	02fa852f636c4c8daa0c400daec9a16a
1434	2026-12-19 23:37:52.190404+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	bae028e45f1b4aca88a104fcf22dc9b3
1435	2026-12-19 23:37:52.190404+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	case.assist	allow	ordin.capabilities	10	io:case.assist	bae028e45f1b4aca88a104fcf22dc9b3
1441	2026-12-19 23:37:54.038609+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	4b3263d6e0c64fd190cd79d7cdeebf90
1451	2026-12-19 23:37:57.348831+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	2d1ea78326cd44669fb2266545e0bb1a
1460	2026-12-19 23:38:00.159593+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	ebf731c9642b41ae9bc4205ecad99bbf
1462	2026-12-19 23:38:00.227353+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	7b9aaaaa4a3e4decaef70d02c7670191
1464	2026-12-19 23:38:00.179628+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	dc8b3137d25943108d116dddfc359b15
1467	2026-12-19 23:38:00.271911+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	89332cc372a04f20a7ff56f7bbfd4ffb
1469	2026-12-19 23:38:00.308557+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	81cc33fd28bf4b618fc9e71b7e4ceb76
1470	2026-12-19 23:38:00.331583+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	7f8280fcaea04ee289e22f9c0764a212
1474	2026-12-19 23:38:00.36515+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	44264398c99c42edbc37dcca97f01a13
1475	2026-12-19 23:38:00.805025+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	589797f6-d2e6-4093-bdfd-edbfcb46480a	read	allow	ordin.case_read	6	designated-officer	723203fc5d894ce8aca983bd6b36607e
1476	2026-12-19 23:38:00.806344+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	read	allow	ordin.case_read	6	designated-officer	5a9951a39d9443f1bb419df78c56ebb7
1477	2026-12-19 23:38:00.808653+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	6113afa2-2e96-41a5-b843-4c50f0285815	read	allow	ordin.case_read	6	designated-officer	fb5d64d6e78e4f2f880582e994085ba7
1478	2026-12-19 23:38:00.814058+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	42a14bbb-2edb-44ce-8aa3-67e938c9a303	read	allow	ordin.case_read	6	designated-officer	ce7f1d54d3014e51bee75619c968e62c
1479	2026-12-19 23:38:00.856576+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	read	allow	ordin.case_read	6	designated-officer	90608cd7cee04ae886fab955d2835aea
1480	2026-12-19 23:38:00.862755+00	6f19135b-7bf4-4dcd-9dea-520b76c424bd	1069315f-8f48-47e2-8278-ac1d60fc895f	case	65be8a71-0002-4e35-9e40-cb6b7888169d	read	allow	ordin.case_read	6	designated-officer	7e53178833454996bbc541d279aa8f2e
\.


--
-- Data for Name: post; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.post (id, organization_id, jurisdiction_id, title, is_administrative, is_reviewer, kind, rank, rank_code) FROM stdin;
e534ecc5-1466-4a6a-a606-03f8b92dffb1	506fb6a2-277a-4e89-9201-98e9b2b2c35d	deed0703-4866-408b-be17-b3e3f134ed7d	Assistant Commissioner, Colaba Division	f	f	sdpo	6	acp
739c399d-c63f-4c37-9eda-0db97afa7ba3	506fb6a2-277a-4e89-9201-98e9b2b2c35d	0760fe66-49bf-4ac0-b0f9-cc6a29be00a4	Assistant Commissioner, Azad Maidan Division	f	f	sdpo	6	acp
f7eb27ba-6862-41fe-9058-22691bba6a6e	506fb6a2-277a-4e89-9201-98e9b2b2c35d	2a42f6df-ceda-4788-a337-b5eaa238e0dc	Assistant Commissioner, Dadar Division	f	f	sdpo	6	acp
e855439f-58ce-4a69-af81-a88aa182d837	506fb6a2-277a-4e89-9201-98e9b2b2c35d	05653ee3-3d8f-4793-a5b1-088334b567b9	Assistant Commissioner, Bandra Division	f	f	sdpo	6	acp
ba2d7a06-2646-4684-a484-c581e93d2618	506fb6a2-277a-4e89-9201-98e9b2b2c35d	b821d5e2-0037-4788-bb38-c89b6159f2b1	Assistant Commissioner, Juhu Division	f	f	sdpo	6	acp
0f37429a-e557-4c3a-9832-b71499d546fa	506fb6a2-277a-4e89-9201-98e9b2b2c35d	5647433c-4fd8-4fc2-90a0-22b1aa3fe126	Deputy Commissioner, Zone 1	f	f	sp	7	dcp
55b6bc8e-fedd-484d-a297-91e37a5e5ee8	506fb6a2-277a-4e89-9201-98e9b2b2c35d	9ef860bb-bd6c-442d-8302-2c1d6d37160f	Deputy Commissioner, Zone 5	f	f	sp	7	dcp
865ef1e8-0f39-48b2-836e-c512ea2f0cdd	69f8b825-e102-4a96-a25d-6b9714180eb6	5647433c-4fd8-4fc2-90a0-22b1aa3fe126	Court Officer	f	f	court	\N	\N
b9f4aa64-ae58-481c-b58c-5624bd03e423	3eb2680d-13e5-4f40-9875-a40148a97ef5	51c0ef49-2a38-4be8-a066-f098211f8a2f	Forensic Examiner	f	f	fsl	\N	\N
cce600a5-d0a1-4bde-9724-aecfccbe6850	66224de5-312f-4839-aa3c-220719b9e554	5647433c-4fd8-4fc2-90a0-22b1aa3fe126	Public Prosecutor	f	f	prosecutor	\N	\N
3f1cc05c-7877-4d7a-bd10-1ede9beae85b	3eb2680d-13e5-4f40-9875-a40148a97ef5	b2f37f70-d526-4440-a12c-062658e51d92	Forensic Examiner	f	f	fsl	\N	\N
41f3ab99-85d9-470e-a5f8-b429c7056c33	66224de5-312f-4839-aa3c-220719b9e554	9ef860bb-bd6c-442d-8302-2c1d6d37160f	Public Prosecutor	f	f	prosecutor	\N	\N
b6fcd2ab-ecbf-43d2-b4bf-51961673f6ba	69f8b825-e102-4a96-a25d-6b9714180eb6	9ef860bb-bd6c-442d-8302-2c1d6d37160f	Court Officer	f	f	court	\N	\N
d56de590-3dbd-49e5-8b7a-b02a6ee767e4	3eb2680d-13e5-4f40-9875-a40148a97ef5	335da688-1fb2-4aca-86ec-ccc546d2c933	Forensic Examiner	f	f	fsl	\N	\N
c6685852-def2-4153-a21e-7be136dbc5cb	66224de5-312f-4839-aa3c-220719b9e554	ab930950-21a0-4e1a-a40c-ab95832e94ba	Public Prosecutor	f	f	prosecutor	\N	\N
566bb187-851a-4b5a-83fe-d9f17653aa2a	69f8b825-e102-4a96-a25d-6b9714180eb6	ab930950-21a0-4e1a-a40c-ab95832e94ba	Court Officer	f	f	court	\N	\N
d0298fe5-df38-46ec-acd1-a37a5130b213	506fb6a2-277a-4e89-9201-98e9b2b2c35d	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	System Administrator	t	f	unit_admin	\N	\N
061711a0-d203-442d-aef1-13a59ccc6213	506fb6a2-277a-4e89-9201-98e9b2b2c35d	c064f74b-2ef9-4597-bf63-fa26c6fefb6e	Unit Administrator	t	f	unit_admin	\N	\N
0c3eda85-27b5-4a48-bff4-2eb54015c466	506fb6a2-277a-4e89-9201-98e9b2b2c35d	ab930950-21a0-4e1a-a40c-ab95832e94ba	Deputy Commissioner, Zone 9	f	f	sp	7	dcp
0a593a24-806c-4c05-99a7-396635c13db6	506fb6a2-277a-4e89-9201-98e9b2b2c35d	51c0ef49-2a38-4be8-a066-f098211f8a2f	Additional Commissioner, South Region	f	f	dig	8	addl_cp
79bc3fdb-4033-4c2a-8dc4-c2137182ec35	506fb6a2-277a-4e89-9201-98e9b2b2c35d	b2f37f70-d526-4440-a12c-062658e51d92	Additional Commissioner, Central Region	f	f	dig	8	addl_cp
3f1d7caf-eb60-4d75-a708-00398bddd7ef	506fb6a2-277a-4e89-9201-98e9b2b2c35d	335da688-1fb2-4aca-86ec-ccc546d2c933	Additional Commissioner, West Region	f	f	dig	8	addl_cp
49fe2285-aeec-4e75-94d3-618c3b8222d5	506fb6a2-277a-4e89-9201-98e9b2b2c35d	d259ce80-d644-46c0-9a51-637bc15e7ac6	Senior Police Inspector	f	f	sho	5	senior_inspector
3cd4f57a-c510-490a-80db-fef7363ea46d	506fb6a2-277a-4e89-9201-98e9b2b2c35d	85fee918-509d-4efa-82ff-0ca883b41cfd	Senior Police Inspector	f	f	sho	5	senior_inspector
71ecb731-05c5-48da-895a-7debc16501fa	506fb6a2-277a-4e89-9201-98e9b2b2c35d	56545fdc-6ae2-45cf-a98d-f5edb3e86845	Senior Police Inspector	f	f	sho	5	senior_inspector
7dca4a06-f706-425e-89b3-0f062c8cc755	506fb6a2-277a-4e89-9201-98e9b2b2c35d	1d60e8fa-f494-4029-95e3-a6e486d7483b	Senior Police Inspector	f	f	sho	5	senior_inspector
ef319a52-6c6c-4403-915a-68eaa54245e3	506fb6a2-277a-4e89-9201-98e9b2b2c35d	f4c392d5-5c60-49e6-b5ad-dcdf88c486b0	Senior Police Inspector	f	f	sho	5	senior_inspector
100ebec7-a244-42be-a7c8-8f586ab66ef9	506fb6a2-277a-4e89-9201-98e9b2b2c35d	34922406-7dba-489f-80e7-8312421b3997	Senior Police Inspector	f	f	sho	5	senior_inspector
3d77dd24-faf0-45ac-8aee-0a93d8cc45b6	506fb6a2-277a-4e89-9201-98e9b2b2c35d	9535747f-f7be-49f8-8e38-b5c5f0500fa4	Senior Police Inspector	f	f	sho	5	senior_inspector
42bd9ce0-13a0-4638-a1c5-0eb2c5ef39fc	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	Senior Police Inspector	f	f	sho	5	senior_inspector
cd621d6e-ebb1-4e4a-a1f5-7ea79c3d113a	506fb6a2-277a-4e89-9201-98e9b2b2c35d	37843da0-0c2d-4b11-8f4f-607192fc6199	Senior Police Inspector	f	f	sho	5	senior_inspector
ccd19e59-f050-43bb-b8b3-e28f2c771b1d	506fb6a2-277a-4e89-9201-98e9b2b2c35d	ee4fd8a5-09be-4016-9325-3fd0382575c5	Senior Police Inspector	f	f	sho	5	senior_inspector
90d26bc9-5148-4577-bda6-dc77b1ad7685	506fb6a2-277a-4e89-9201-98e9b2b2c35d	12fbce56-b732-49ee-b34c-11422da4a620	Senior Police Inspector	f	f	sho	5	senior_inspector
821dd010-5b8d-44ce-8673-6ab0bab39031	506fb6a2-277a-4e89-9201-98e9b2b2c35d	7f3dbaa1-43fa-43e5-9f77-161097190927	Senior Police Inspector	f	f	sho	5	senior_inspector
1069315f-8f48-47e2-8278-ac1d60fc895f	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	Investigating Officer	f	f	io	5	inspector
8c8481f0-9a83-4b35-883b-77d23f35ba94	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	Station Writer	f	f	writer	2	head_constable
7807a5b6-9146-4ddf-a743-60ca3f017776	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	Malkhana In-charge	f	f	malkhana	2	head_constable
2e642c86-de9d-4451-a813-2670e497bba7	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	Evidence Examiner	f	t	reviewer	\N	\N
526f2152-b347-4075-9349-13dd46fba51e	506fb6a2-277a-4e89-9201-98e9b2b2c35d	cd41c183-72b2-4196-9a52-208b1e9ef886	Station Records Officer	f	f	records_officer	3	asi
effde548-1355-4854-87c4-c81117c8a0b4	506fb6a2-277a-4e89-9201-98e9b2b2c35d	ab930950-21a0-4e1a-a40c-ab95832e94ba	Auditor	f	f	auditor	\N	\N
\.


--
-- Data for Name: processing_job; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.processing_job (id, document_version_id, stage, status, idempotency_key, attempts, provider, maturity, error_code, created_at, updated_at, started_at, finished_at, output_ref) FROM stdin;
c835fed9-9280-41b5-bead-8b3eb296e089	ff45ab4f-e632-47d1-b7d7-81e52e521503	ocr	succeeded	27d05254364e0602f1aa89d7270b0af77144d1260e7b0dde8159f09d0e800ffe	1	tesseract	mvp	\N	2026-12-14 05:08:59.778753+00	2026-12-14 05:08:59.778753+00	2026-12-14 05:08:59.840332+00	2026-12-14 05:09:42.032171+00	ocr_text:ff45ab4f-e632-47d1-b7d7-81e52e521503
904bf381-e056-412a-a569-1f9812aba476	ff45ab4f-e632-47d1-b7d7-81e52e521503	extract	succeeded	2d29bd9dcc18c86e868d2ce93526476e34fc196039f52f134b1459027b46f9e5	1	ordin.regex	mvp	\N	2026-12-14 05:08:59.778753+00	2026-12-14 05:08:59.778753+00	2026-12-14 05:09:42.034508+00	2026-12-14 05:09:42.110996+00	extracted_field:10
3a9241ba-2c61-4c25-ad41-b2a45fd63741	ff45ab4f-e632-47d1-b7d7-81e52e521503	sign	succeeded	af95bdd9230283de90669562ed07ecd8af0ea3dc59d8059567eb91ee43dfdb49	1	LocalEd25519Signer	mvp	\N	2026-12-14 05:08:59.778753+00	2026-12-14 05:08:59.778753+00	2026-12-14 05:09:42.112935+00	2026-12-14 05:09:42.150114+00	0ee36bb5-5670-4c63-9d05-260e5b597830
7f7abf11-5a59-44ae-8f70-00736e8fc8f7	ff45ab4f-e632-47d1-b7d7-81e52e521503	anchor	succeeded	2d76faa18ab091c1a7bb98102ccdb5c319bac01732aba8932ad3c99d402a6e87	1	LocalAnchorStore	mvp	\N	2026-12-14 05:08:59.778753+00	2026-12-14 05:08:59.778753+00	2026-12-14 05:09:42.151373+00	2026-12-14 05:09:42.17129+00	anchor:2885bbbe758283bd
2762a087-aab5-41d9-987c-e8452b9eb77c	2c228ed0-a6b6-4316-a417-b48052ebc136	ocr	succeeded	1796635839690a41d51c6926efc843ab5cb7cf1982afffbac42379e6a16e743f	1	tesseract	mvp	\N	2026-12-19 10:39:45.546482+00	2026-12-19 10:39:45.546482+00	2026-12-19 10:39:45.862246+00	2026-12-19 10:39:54.188247+00	ocr_text:2c228ed0-a6b6-4316-a417-b48052ebc136
99209890-f325-4e88-a27a-d1054974e025	2c228ed0-a6b6-4316-a417-b48052ebc136	extract	succeeded	f4574cf680341de1f013d38719e89615a09233acc91603d4fd779007f6ad2247	1	ordin.regex	mvp	\N	2026-12-19 10:39:45.546482+00	2026-12-19 10:39:45.546482+00	2026-12-19 10:39:54.191367+00	2026-12-19 10:39:54.211591+00	extracted_field:0
030f5ea7-8ec4-42f7-bc5e-07586b729144	2c228ed0-a6b6-4316-a417-b48052ebc136	sign	succeeded	6bb50abb47cfa8f34015830512f3bd8a006c79d1f901ee281be843e89e90c2d2	1	LocalEd25519Signer	mvp	\N	2026-12-19 10:39:45.546482+00	2026-12-19 10:39:45.546482+00	2026-12-19 10:39:54.213613+00	2026-12-19 10:39:54.250023+00	638a0c89-0fb1-4a82-a421-b783bd8d3c1d
1b1a5d55-100f-4a17-abf5-8f84382d3df5	2c228ed0-a6b6-4316-a417-b48052ebc136	anchor	succeeded	13ce2464ae11ca874e8486f44847551002d2a5991bdaa47cc1d011f0b32c0b00	1	LocalAnchorStore	mvp	\N	2026-12-19 10:39:45.546482+00	2026-12-19 10:39:45.546482+00	2026-12-19 10:39:54.251728+00	2026-12-19 10:39:54.291934+00	anchor:d0143a69864d7892
46eff56d-a609-4305-aee4-281302ba75ad	892a22f5-d3a2-44f9-bc4a-116192a82040	ocr	succeeded	a82e1952d811985e02333df3d5c4a43f9f116b8340d1fc73228d6301d36843dd	1	tesseract	mvp	\N	2026-12-19 22:15:02.833189+00	2026-12-19 22:15:02.833189+00	2026-12-19 22:15:02.87733+00	2026-12-19 22:15:03.964387+00	ocr_text:892a22f5-d3a2-44f9-bc4a-116192a82040
e35e18ff-5b5b-4e02-8c10-3a7d74303c6b	892a22f5-d3a2-44f9-bc4a-116192a82040	extract	succeeded	b96b1564cd5e7be29fa1a4af94386737a01918306a8fd06621424d0f0cd01331	1	ordin.regex	mvp	\N	2026-12-19 22:15:02.833189+00	2026-12-19 22:15:02.833189+00	2026-12-19 22:15:03.964962+00	2026-12-19 22:15:03.975545+00	extracted_field:8
2c9128d0-76e0-4a80-adea-179b95d3697b	892a22f5-d3a2-44f9-bc4a-116192a82040	sign	succeeded	f581f84b7529859a2e99946a4a1ee9024cba0126478cf0b2b878cd4787487cc2	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:02.833189+00	2026-12-19 22:15:02.833189+00	2026-12-19 22:15:03.976177+00	2026-12-19 22:15:03.985723+00	5e5ed094-e769-493f-a93b-85fef47a0608
9aedc878-6fe6-4487-9fdc-c4d272c54b4b	892a22f5-d3a2-44f9-bc4a-116192a82040	anchor	succeeded	d74e19bb73a87bc017477bdc37261994b066e42f94583afb9d192838eb9ac730	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:02.833189+00	2026-12-19 22:15:02.833189+00	2026-12-19 22:15:03.986329+00	2026-12-19 22:15:03.998876+00	anchor:5bde288ba0d40794
4267cdb1-77b1-45e1-9f17-feeed0a9edf8	f21c1fca-97e7-4481-8117-b3e9b4911467	ocr	succeeded	32aa7af2ae2712b2dfba5ff165e5757ac3c7ac62a29489a143a1f74bc6e28248	1	tesseract	mvp	\N	2026-12-19 22:15:04.029744+00	2026-12-19 22:15:04.029744+00	2026-12-19 22:15:04.039278+00	2026-12-19 22:15:04.883849+00	ocr_text:f21c1fca-97e7-4481-8117-b3e9b4911467
8da23b88-42d5-4207-8b2b-1e4a5175cf99	f21c1fca-97e7-4481-8117-b3e9b4911467	extract	succeeded	7ccf05653fc761bcb06c5908603f9d6fffdcfbd05437e6b863589d7d325fd5c0	1	ordin.regex	mvp	\N	2026-12-19 22:15:04.029744+00	2026-12-19 22:15:04.029744+00	2026-12-19 22:15:04.884486+00	2026-12-19 22:15:04.894812+00	extracted_field:4
74f94006-7586-4699-bd5a-993e22e4c13c	f21c1fca-97e7-4481-8117-b3e9b4911467	sign	succeeded	89dd8eb2e5c0717de895052f2a9feb52aa0f31be19b8048d62b6cd4f62e786f1	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:04.029744+00	2026-12-19 22:15:04.029744+00	2026-12-19 22:15:04.895375+00	2026-12-19 22:15:04.903274+00	6f29b66b-4a53-41a6-b2e8-7887cb5e5aa4
eca8aca2-99d9-4954-8bc2-6d92be7efc86	f21c1fca-97e7-4481-8117-b3e9b4911467	anchor	succeeded	2fba11d05ffd3da479e062a22b8b47d10641379a7f4081dcf763d3a130289cbd	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:04.029744+00	2026-12-19 22:15:04.029744+00	2026-12-19 22:15:04.903864+00	2026-12-19 22:15:04.917217+00	anchor:e3bce2c267d55edc
edb4ee74-95e7-4681-92a0-805a35802306	f73433d7-f339-468a-a239-eca7a4da2c67	ocr	succeeded	39ddc78c0d48b8c1448cb4b8cf9260e196f911c8ae4d9527902597e84f9bcde1	1	tesseract	mvp	\N	2026-12-19 22:15:04.941243+00	2026-12-19 22:15:04.941243+00	2026-12-19 22:15:04.947726+00	2026-12-19 22:15:05.792968+00	ocr_text:f73433d7-f339-468a-a239-eca7a4da2c67
25ab3d7f-6711-4c40-93c2-b99318c83654	f73433d7-f339-468a-a239-eca7a4da2c67	extract	succeeded	6bece7de2f077c9c34ad98b3d778608cc72cd54380056ffbde51ae4e598695fe	1	ordin.regex	mvp	\N	2026-12-19 22:15:04.941243+00	2026-12-19 22:15:04.941243+00	2026-12-19 22:15:05.793611+00	2026-12-19 22:15:05.800467+00	extracted_field:3
42196887-b312-4d33-82f0-698de3d41648	f73433d7-f339-468a-a239-eca7a4da2c67	sign	succeeded	66c1c86c231bccf1183de8dfdbeeb385f5b663e432e2291a36305560093ae2ab	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:04.941243+00	2026-12-19 22:15:04.941243+00	2026-12-19 22:15:05.801013+00	2026-12-19 22:15:05.806379+00	101db5de-c687-4a67-bccf-40356b4ba084
919a144a-69dd-44fd-a7e4-f7492d7b8ca2	f73433d7-f339-468a-a239-eca7a4da2c67	anchor	succeeded	b600d99fa26fad24e3315af40f6d67363904c6a8c92160e134b8e4b10d8ad69e	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:04.941243+00	2026-12-19 22:15:04.941243+00	2026-12-19 22:15:05.806867+00	2026-12-19 22:15:05.814405+00	anchor:3575d52f3c3abb11
936009a4-2074-46fb-ade9-a72142240a73	07683782-d97d-4c8f-930e-390d169ec3d5	ocr	succeeded	edb96825719ec62cb3090ddd34e5b9cdf109698dc1d50b3e2856bec6544ee6e6	1	tesseract	mvp	\N	2026-12-19 22:15:05.830853+00	2026-12-19 22:15:05.830853+00	2026-12-19 22:15:05.835941+00	2026-12-19 22:15:06.445739+00	ocr_text:07683782-d97d-4c8f-930e-390d169ec3d5
44ab0784-e2de-4068-badd-01e2d141c96b	07683782-d97d-4c8f-930e-390d169ec3d5	extract	succeeded	2fb9784874090eb77892847f6518682f1d857e505a0141d5bb0f1498f9c0fafd	1	ordin.regex	mvp	\N	2026-12-19 22:15:05.830853+00	2026-12-19 22:15:05.830853+00	2026-12-19 22:15:06.446283+00	2026-12-19 22:15:06.452789+00	extracted_field:3
42ddcef9-d255-4c22-a571-bef08e0b58e5	07683782-d97d-4c8f-930e-390d169ec3d5	sign	succeeded	0fec8b5ec7d974b48b4ee1d693b4ef39f70eb79cf60a8faea62627575aa939a7	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:05.830853+00	2026-12-19 22:15:05.830853+00	2026-12-19 22:15:06.453337+00	2026-12-19 22:15:06.459543+00	59567ea6-df70-487b-93a7-1d325eeb0700
282767c2-1b2a-409d-8c3e-db2334cb455c	07683782-d97d-4c8f-930e-390d169ec3d5	anchor	succeeded	50deff7216ab74a670d5d12bd6d7c73173b29ea47866c899b6ac09ba655ab7e9	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:05.830853+00	2026-12-19 22:15:05.830853+00	2026-12-19 22:15:06.460121+00	2026-12-19 22:15:06.468938+00	anchor:88cb4b9b4a1d4abe
93096fb4-7b08-49c0-a564-9ffe9cca03e9	c907702b-a877-454c-aeaa-35b42f8607cc	ocr	succeeded	07877b0e5046d830df19081be2d9017066900a64aef5442318bf75d41746ee25	1	tesseract	mvp	\N	2026-12-19 22:15:16.540255+00	2026-12-19 22:15:16.540255+00	2026-12-19 22:15:16.553373+00	2026-12-19 22:15:17.665654+00	ocr_text:c907702b-a877-454c-aeaa-35b42f8607cc
dde8babf-e288-4b7a-a044-3d95069fd3a9	c907702b-a877-454c-aeaa-35b42f8607cc	extract	succeeded	672912e69b124fdaece94586de1424a65000877e03d320becadf5c3425345e00	1	ordin.regex	mvp	\N	2026-12-19 22:15:16.540255+00	2026-12-19 22:15:16.540255+00	2026-12-19 22:15:17.666194+00	2026-12-19 22:15:17.67384+00	extracted_field:3
55a44c12-9144-4bd0-a3a5-36b7a5fa0331	c907702b-a877-454c-aeaa-35b42f8607cc	sign	succeeded	1fdbea0d30e3fb2edcff6998e091699da9a0394a807451256051d6bd31c50829	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:16.540255+00	2026-12-19 22:15:16.540255+00	2026-12-19 22:15:17.674537+00	2026-12-19 22:15:17.680442+00	5fe7538c-245c-498a-a3f9-0bf6f010354a
757be5ad-147d-49f5-a70b-395618e76ae3	c907702b-a877-454c-aeaa-35b42f8607cc	anchor	succeeded	3a951059f718008d234b78acc4f1d1878a9008514bfd82250e429eb57402bc4d	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:16.540255+00	2026-12-19 22:15:16.540255+00	2026-12-19 22:15:17.680954+00	2026-12-19 22:15:17.690241+00	anchor:ab9c51f5fda0f4c2
9fb5971d-2573-4ed9-b202-b3fa85e6d406	3f4aa017-f14d-4eef-819e-19745760b3f2	ocr	succeeded	6476ca86e82d048f9f83f6ecb684b2e69a1d0cb52708546ad00ec9c96acef7cc	1	tesseract	mvp	\N	2026-12-19 22:15:17.714451+00	2026-12-19 22:15:17.714451+00	2026-12-19 22:15:17.72067+00	2026-12-19 22:15:18.323691+00	ocr_text:3f4aa017-f14d-4eef-819e-19745760b3f2
ba975ad5-2435-484b-b373-fd924f44c7a1	3f4aa017-f14d-4eef-819e-19745760b3f2	extract	succeeded	5164c56e0f7d636916dec539796ced830a1b6305917a6af1f77368a5af5eee7d	1	ordin.regex	mvp	\N	2026-12-19 22:15:17.714451+00	2026-12-19 22:15:17.714451+00	2026-12-19 22:15:18.324568+00	2026-12-19 22:15:18.335904+00	extracted_field:4
82296aa5-71d7-431f-beb3-a447af0f675c	3f4aa017-f14d-4eef-819e-19745760b3f2	sign	succeeded	4dfc2949e2fa88d7ad1ad8b5453c60ef04cc1ac630c250f43159ce54fcac3b10	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:17.714451+00	2026-12-19 22:15:17.714451+00	2026-12-19 22:15:18.336745+00	2026-12-19 22:15:18.345058+00	595ba36d-c6ba-450a-b292-eeecf32bacc5
c9e66453-2303-4612-8f46-d6a96e865aa9	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	ocr	succeeded	26aed3e27c208bdc3ea57d0349eafebaeccd568c985628f3cdcc4c09ed7f09c3	1	tesseract	mvp	\N	2026-12-19 22:15:29.059455+00	2026-12-19 22:15:29.059455+00	2026-12-19 22:15:29.066239+00	2026-12-19 22:15:29.740015+00	ocr_text:18d2b8e7-94cf-40e1-95b5-377b1092f3f0
c5c50338-5f4a-4076-8816-b30009302a6e	3f4aa017-f14d-4eef-819e-19745760b3f2	anchor	succeeded	1933a098a5ab6df3a653a4d757476885e172f53d34254e3d885446bebfde532d	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:17.714451+00	2026-12-19 22:15:17.714451+00	2026-12-19 22:15:18.345636+00	2026-12-19 22:15:18.356262+00	anchor:0cb7de4d971f4530
7b74174b-a0c8-4b85-837f-606f12fdc1c3	97477ae5-15b2-4281-8d9d-07c0052537d1	ocr	succeeded	aa3d36cb8993c24fd80bfd2d627d40ab7b428e101bd6a77583670f5fdd8c8a94	1	tesseract	mvp	\N	2026-12-19 22:15:28.413846+00	2026-12-19 22:15:28.413846+00	2026-12-19 22:15:28.424822+00	2026-12-19 22:15:29.007915+00	ocr_text:97477ae5-15b2-4281-8d9d-07c0052537d1
1ff3c512-a3d7-44b9-9181-eb5462ae808d	97477ae5-15b2-4281-8d9d-07c0052537d1	extract	succeeded	b3b87be47dd3c7c745efe72ff3d35d17405f3b54e2f3f399c568f78c454fb9cb	1	ordin.regex	mvp	\N	2026-12-19 22:15:28.413846+00	2026-12-19 22:15:28.413846+00	2026-12-19 22:15:29.008728+00	2026-12-19 22:15:29.01696+00	extracted_field:2
1ed573aa-34bf-4bcf-9593-05e10384bb15	97477ae5-15b2-4281-8d9d-07c0052537d1	sign	succeeded	5d554e8c77a428a6f8510b24ad4fd4c4f3c10a9d5d469b7501e18f0383f2ce5d	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:28.413846+00	2026-12-19 22:15:28.413846+00	2026-12-19 22:15:29.017505+00	2026-12-19 22:15:29.023963+00	e1b07991-d5f0-42bc-83fc-77967f52a7ef
7a10daf2-8e41-4697-9150-7ec3a48ab04e	97477ae5-15b2-4281-8d9d-07c0052537d1	anchor	succeeded	e41ff1822dd358be9bcb4cf1f4a5fe95bc95d210961b0f9310f566bda21f9c59	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:28.413846+00	2026-12-19 22:15:28.413846+00	2026-12-19 22:15:29.024489+00	2026-12-19 22:15:29.034237+00	anchor:d42eb78be7e5276d
749bdbc2-249a-48e0-b6ba-54a1ccb6740d	75c44d4d-6c56-455a-81a2-15089c17f214	ocr	succeeded	b44bb12ddc091b293b2f4904a2f2a121ff8f66abd185967179b687bdf8c7572c	1	tesseract	mvp	\N	2026-12-19 22:15:29.787566+00	2026-12-19 22:15:29.787566+00	2026-12-19 22:15:29.792115+00	2026-12-19 22:15:30.390604+00	ocr_text:75c44d4d-6c56-455a-81a2-15089c17f214
53395681-a8b0-4cc2-a5ee-f36f427c1162	75c44d4d-6c56-455a-81a2-15089c17f214	extract	succeeded	e36f30ab150da5d68188edf5fa3eb84826688a3948ec30829947e133f7c10136	1	ordin.regex	mvp	\N	2026-12-19 22:15:29.787566+00	2026-12-19 22:15:29.787566+00	2026-12-19 22:15:30.391119+00	2026-12-19 22:15:30.396444+00	extracted_field:2
c5dc767b-6266-4c7c-84c8-7f871ca88ccf	75c44d4d-6c56-455a-81a2-15089c17f214	sign	succeeded	3b46146899d06682ad45ec03f6cb5b4b7286fe5d0cd334797824dc5d124d51a4	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:29.787566+00	2026-12-19 22:15:29.787566+00	2026-12-19 22:15:30.39687+00	2026-12-19 22:15:30.401336+00	bf368747-9cd9-4a11-b3a6-dc4854132585
40c63065-72fb-412c-8af8-cbec513dc886	75c44d4d-6c56-455a-81a2-15089c17f214	anchor	succeeded	be08ad0dddf9764c9a5db1a028fe68f0e43ad5408c364ea077e60189b4112823	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:29.787566+00	2026-12-19 22:15:29.787566+00	2026-12-19 22:15:30.401796+00	2026-12-19 22:15:30.409983+00	anchor:2bdfdaaf75cf3c81
cf4c778c-1bca-4eea-95ad-361c55c708ef	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	extract	succeeded	34356bdb217258d41c88531c673876a35f2ccc043bb5dca1297c54eb2ccd5b53	1	ordin.regex	mvp	\N	2026-12-19 22:15:29.059455+00	2026-12-19 22:15:29.059455+00	2026-12-19 22:15:29.740586+00	2026-12-19 22:15:29.752608+00	extracted_field:7
8ea80e65-8a83-4eb6-8a89-0bceff92926c	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	sign	succeeded	533c27e39e6bd8c1b4aacdc3f802495646c2d6a2750ce138bcc834186b6fc8cb	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:29.059455+00	2026-12-19 22:15:29.059455+00	2026-12-19 22:15:29.753236+00	2026-12-19 22:15:29.759321+00	212a6699-bb55-4a40-b8c4-f053222fcf8e
86959d92-806b-4a4e-8072-d75163eedde7	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	anchor	succeeded	a4f6bda9bad70d4eaabfc2dfffad6b4da85e9b9d55ab5e1111926ac119e24dd5	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:29.059455+00	2026-12-19 22:15:29.059455+00	2026-12-19 22:15:29.759948+00	2026-12-19 22:15:29.768828+00	anchor:43d716efdf970017
14827307-7a08-4639-9c09-db30dab47356	b00752b8-b2bc-407d-84a1-2752de7c3487	ocr	succeeded	2542ea03a8dea765c2e68aa552413304539655e65c5a66097d45aa243213320e	1	tesseract	mvp	\N	2026-12-19 22:15:40.478278+00	2026-12-19 22:15:40.478278+00	2026-12-19 22:15:40.497911+00	2026-12-19 22:15:41.131994+00	ocr_text:b00752b8-b2bc-407d-84a1-2752de7c3487
c3800d72-3ce3-495d-80f9-9b18c1df0911	b00752b8-b2bc-407d-84a1-2752de7c3487	extract	succeeded	38bad0bff56f7d8b6e803b184fe68cf9d44d41c5489b144f752e700548182e4d	1	ordin.regex	mvp	\N	2026-12-19 22:15:40.478278+00	2026-12-19 22:15:40.478278+00	2026-12-19 22:15:41.132522+00	2026-12-19 22:15:41.14337+00	extracted_field:7
745e4b7c-1f08-4431-b77f-805758d28cc7	b00752b8-b2bc-407d-84a1-2752de7c3487	sign	succeeded	403032895b0ab4ea1c267c9d4c3468f86bddb3182e046bd2e9c25492337077b1	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:40.478278+00	2026-12-19 22:15:40.478278+00	2026-12-19 22:15:41.144098+00	2026-12-19 22:15:41.149862+00	301d3aac-2368-406d-931d-f1bbd2826938
d9525a03-28db-4455-b5cd-396f9be05e5a	b00752b8-b2bc-407d-84a1-2752de7c3487	anchor	succeeded	5a4060a0a4cf9ebab4207ce267097b749f38aa82f2ce1a77baf63ff63d074800	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:40.478278+00	2026-12-19 22:15:40.478278+00	2026-12-19 22:15:41.150463+00	2026-12-19 22:15:41.158636+00	anchor:fa1412205f546228
4cd01d72-76ff-4349-aac4-54662474f4e8	cff3109f-15c4-465f-a098-bc1b2c6838cf	ocr	succeeded	ca0cfa29f30618ed8bc6adec1ee7e6450b9fcb368dbe58007c098a28d6cb94e3	1	tesseract	mvp	\N	2026-12-19 22:15:41.181594+00	2026-12-19 22:15:41.181594+00	2026-12-19 22:15:41.19002+00	2026-12-19 22:15:41.752548+00	ocr_text:cff3109f-15c4-465f-a098-bc1b2c6838cf
821b52a3-f77c-4ff4-9fb5-f592665df572	cff3109f-15c4-465f-a098-bc1b2c6838cf	extract	succeeded	6740ba9829f48eaafffef90dcfd6bd7e2668d6663371cfe75de3a2a33145bec5	1	ordin.regex	mvp	\N	2026-12-19 22:15:41.181594+00	2026-12-19 22:15:41.181594+00	2026-12-19 22:15:41.753144+00	2026-12-19 22:15:41.761385+00	extracted_field:4
b87f063b-8ef3-40d6-9df9-76480f5d3828	cff3109f-15c4-465f-a098-bc1b2c6838cf	sign	succeeded	51727c5f6cd4a251e709d65e73deaa27d9810f0a502f3379440486fa37809e80	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:41.181594+00	2026-12-19 22:15:41.181594+00	2026-12-19 22:15:41.761913+00	2026-12-19 22:15:41.768098+00	fa4462b0-edad-42a0-aebd-845b1a71ef44
97f045bf-2d7c-46e8-ae9d-9bb8b1b1e3df	cff3109f-15c4-465f-a098-bc1b2c6838cf	anchor	succeeded	8ee10bf1a0e73ef0e254ce546180a3d073c7291f94605ce378cef597acc88b75	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:41.181594+00	2026-12-19 22:15:41.181594+00	2026-12-19 22:15:41.768633+00	2026-12-19 22:15:41.780269+00	anchor:b9c0c68f3fbd2a91
96d576cb-6ac1-4aff-93dc-4a409629780b	f60148b6-7257-4386-903a-eff07af5ea0c	ocr	succeeded	5fbd88bbfa260d9555f6ba550594d5f7ff9fb52d40f2dd69797764a39064b164	1	tesseract	mvp	\N	2026-12-19 22:15:41.804113+00	2026-12-19 22:15:41.804113+00	2026-12-19 22:15:41.809397+00	2026-12-19 22:15:42.39408+00	ocr_text:f60148b6-7257-4386-903a-eff07af5ea0c
c9ddb322-2a85-4b0a-a740-9a43fbf89008	f60148b6-7257-4386-903a-eff07af5ea0c	extract	succeeded	3574284549c7f11835e78d43cf889e18e2c98d8170d87a3b90f67f5f105c4640	1	ordin.regex	mvp	\N	2026-12-19 22:15:41.804113+00	2026-12-19 22:15:41.804113+00	2026-12-19 22:15:42.39471+00	2026-12-19 22:15:42.401083+00	extracted_field:2
c0d21dc0-7093-4d34-a86f-0ba454f094e3	f60148b6-7257-4386-903a-eff07af5ea0c	sign	succeeded	0f32cdfb1fbe2c3374a4802b3f83e801894e0190aa999f0091235ad64b55965e	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:41.804113+00	2026-12-19 22:15:41.804113+00	2026-12-19 22:15:42.401691+00	2026-12-19 22:15:42.407946+00	3756ee6a-c3eb-4ab7-9b57-997a450f08f1
607181d5-fe55-4e5e-94e0-cb27e5ee4263	f60148b6-7257-4386-903a-eff07af5ea0c	anchor	succeeded	6b498cfdefce6b86f5cf9d640ec6fc34ea249dc247316426aa7b9f08f0b76e3d	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:41.804113+00	2026-12-19 22:15:41.804113+00	2026-12-19 22:15:42.408564+00	2026-12-19 22:15:42.418423+00	anchor:709bb9c18f55798f
cce2d0b8-98fd-466f-88cb-3f5958cf2569	8f8c39a4-0bf4-4a59-88be-17434203e303	ocr	succeeded	9b632bc55bad0324c02f7d267a5ac2eb313436f1a7b664dd0e6a6f7e5077462d	1	tesseract	mvp	\N	2026-12-19 22:15:42.438778+00	2026-12-19 22:15:42.438778+00	2026-12-19 22:15:42.444635+00	2026-12-19 22:15:43.033928+00	ocr_text:8f8c39a4-0bf4-4a59-88be-17434203e303
109e8856-ce68-4bcb-8280-245e0ce54a78	8f8c39a4-0bf4-4a59-88be-17434203e303	extract	succeeded	8e4c1a9cc031995dcaca49c76511c49764efc8c825e6d3dfae738299aa1e5cf8	1	ordin.regex	mvp	\N	2026-12-19 22:15:42.438778+00	2026-12-19 22:15:42.438778+00	2026-12-19 22:15:43.034478+00	2026-12-19 22:15:43.041401+00	extracted_field:3
c682ad45-353b-42a9-9f0f-d1a9014e5e9f	8f8c39a4-0bf4-4a59-88be-17434203e303	sign	succeeded	32149a3b3d93b972dce7b596d0b7f1051c7573714a0aeedafc1b2babfba4aa90	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:42.438778+00	2026-12-19 22:15:42.438778+00	2026-12-19 22:15:43.041931+00	2026-12-19 22:15:43.047698+00	3331e0d9-76c1-4a77-9146-d9349c394a4c
3050a0e7-480b-4aa8-940b-d743d2085456	8f8c39a4-0bf4-4a59-88be-17434203e303	anchor	succeeded	dd55884db5a6b48f89688d69676d91c90ae3efa285b1f7212c0af9a0061f2b9d	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:42.438778+00	2026-12-19 22:15:42.438778+00	2026-12-19 22:15:43.048254+00	2026-12-19 22:15:43.056805+00	anchor:e904bba84388dade
ea958a78-cfd6-4151-a683-ab94124f09a2	0c762b2e-0e16-4b20-b373-0056ada4d4c6	ocr	succeeded	648a06b041bc9c24a6011b610eeadf50a3bd79a5ee3a149c094f93fa1eb19b70	1	tesseract	mvp	\N	2026-12-19 22:15:53.117194+00	2026-12-19 22:15:53.117194+00	2026-12-19 22:15:53.128967+00	2026-12-19 22:15:53.694964+00	ocr_text:0c762b2e-0e16-4b20-b373-0056ada4d4c6
a674a28c-96eb-49ff-ae1f-de4df2cfcd7a	0c762b2e-0e16-4b20-b373-0056ada4d4c6	extract	succeeded	4b3456406dfc80e55ad32fc12e1ac6ea4657602ee563e30a215786ee6fa5a6a7	1	ordin.regex	mvp	\N	2026-12-19 22:15:53.117194+00	2026-12-19 22:15:53.117194+00	2026-12-19 22:15:53.695463+00	2026-12-19 22:15:53.703329+00	extracted_field:5
e96d03c1-82d9-43ef-b124-380094519c36	0c762b2e-0e16-4b20-b373-0056ada4d4c6	sign	succeeded	1078735107372131e12102f0bfddcda8e12abfb5cc6d98572e2b6bb5aca45d4d	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:53.117194+00	2026-12-19 22:15:53.117194+00	2026-12-19 22:15:53.703829+00	2026-12-19 22:15:53.712034+00	69fed57b-d26f-463c-80bc-17baf7b15b91
ccc9e286-6b09-47cf-8ee1-52c1cb9a9ac3	0c762b2e-0e16-4b20-b373-0056ada4d4c6	anchor	succeeded	0f5a19b00159a5b02e125c9dd98cb7cea4a4b310ebb359c2267b06c624751778	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:53.117194+00	2026-12-19 22:15:53.117194+00	2026-12-19 22:15:53.712696+00	2026-12-19 22:15:53.721174+00	anchor:28f407003233249f
7836f1b5-e3bc-41df-b66d-23434758993f	005897f9-cbb7-4fce-af15-d00824587e37	ocr	succeeded	bf35d1b1db948896268f03dd81d8b78e8d967d7baa3e6afb3528fb52794ca6d9	1	tesseract	mvp	\N	2026-12-19 22:15:53.746725+00	2026-12-19 22:15:53.746725+00	2026-12-19 22:15:53.751973+00	2026-12-19 22:15:54.30501+00	ocr_text:005897f9-cbb7-4fce-af15-d00824587e37
ada51f4c-95b5-4d9a-918f-2ff60c4332be	005897f9-cbb7-4fce-af15-d00824587e37	extract	succeeded	71dc6bb048dcb5293ad71686954f4bf908bbf31ed45c2881ba947b78f8f28fc8	1	ordin.regex	mvp	\N	2026-12-19 22:15:53.746725+00	2026-12-19 22:15:53.746725+00	2026-12-19 22:15:54.305679+00	2026-12-19 22:15:54.313391+00	extracted_field:3
32060943-1787-4906-9223-c5ccd8b4f858	005897f9-cbb7-4fce-af15-d00824587e37	sign	succeeded	ffb30645814cb10c5d7eeb6692c943532031e9cfaf86200ebe8064c3a763571f	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:15:53.746725+00	2026-12-19 22:15:53.746725+00	2026-12-19 22:15:54.314046+00	2026-12-19 22:15:54.32058+00	2263c2e6-af74-41ad-96c9-b15f914abcab
9080a9c1-89f5-464e-8d35-5295aaeaaa46	005897f9-cbb7-4fce-af15-d00824587e37	anchor	succeeded	1a99006a2f49390faaf938c4fa2a2f0e3f32cc5322d9b02287d8894289e4dbe5	1	LocalAnchorStore	mvp	\N	2026-12-19 22:15:53.746725+00	2026-12-19 22:15:53.746725+00	2026-12-19 22:15:54.321231+00	2026-12-19 22:15:54.330167+00	anchor:67d6c12e388f47b4
8059f58d-fb95-4daa-9c8b-509fdf7d16d6	a90b75d7-46a2-4770-81da-aca9d369d5df	ocr	succeeded	3117b37682e385af51ab1204786e847c5f035a6cec7f70f45473e7cdce750f62	1	tesseract	mvp	\N	2026-12-19 22:16:04.396044+00	2026-12-19 22:16:04.396044+00	2026-12-19 22:16:04.407207+00	2026-12-19 22:16:04.925432+00	ocr_text:a90b75d7-46a2-4770-81da-aca9d369d5df
62c2cf91-d7b4-49fc-90cc-78b6404de5a2	a90b75d7-46a2-4770-81da-aca9d369d5df	extract	succeeded	d2b403845661611d6391352323fd1275a1723c6200e3b6751d239f591e8743eb	1	ordin.regex	mvp	\N	2026-12-19 22:16:04.396044+00	2026-12-19 22:16:04.396044+00	2026-12-19 22:16:04.925999+00	2026-12-19 22:16:04.933572+00	extracted_field:2
3f4c6b80-fbaf-458e-9089-eabecb21df3d	a90b75d7-46a2-4770-81da-aca9d369d5df	sign	succeeded	8b1336fd372dd1f42d61659aa378fb7d47b69e0516c44c6928256de1710ee6d2	1	LocalEd25519Signer	mvp	\N	2026-12-19 22:16:04.396044+00	2026-12-19 22:16:04.396044+00	2026-12-19 22:16:04.934106+00	2026-12-19 22:16:04.939596+00	e685f932-cc1d-4051-a469-816e0f311efc
46179ae6-0b5f-4bf1-bc9a-54985bb0f3a2	a90b75d7-46a2-4770-81da-aca9d369d5df	anchor	succeeded	b6a6aa43913fdb3169fea722a1500d10cbe37d701bcdbfe07b9fd127be6fbdfa	1	LocalAnchorStore	mvp	\N	2026-12-19 22:16:04.396044+00	2026-12-19 22:16:04.396044+00	2026-12-19 22:16:04.940163+00	2026-12-19 22:16:04.950716+00	anchor:cc33bab8623d9d08
\.


--
-- Data for Name: recovery_code; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.recovery_code (id, user_id, code_hash, used_at) FROM stdin;
\.


--
-- Data for Name: redaction_manifest; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.redaction_manifest (id, derivative_version_id, parent_version_id, case_id, salt, manifest_hash, created_by, created_at) FROM stdin;
a871e5f7-3e63-4fd0-8fdb-f3f35d2761c5	a9c993f6-f885-475a-9234-565cc455bda3	ff45ab4f-e632-47d1-b7d7-81e52e521503	bebb4efc-7445-464b-91bc-b693886e2b10	8ec803a6e0355ba312d1fffbee4e6f18	cc59d49cb77f9ff0060d9fc7cf97a542ece0d30e4a41838deddd7cbd58b5f9b7	10905888-2fe3-41e3-95ba-b5ff047105a9	2026-12-14 05:13:23.201301+00
\.


--
-- Data for Name: redaction_region; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.redaction_region (id, manifest_id, page_no, x0, y0, x1, y1, rule_id, removed_hash) FROM stdin;
1	a871e5f7-3e63-4fd0-8fdb-f3f35d2761c5	0	370.8	288.72	441	295.56	pattern.mobile_in:phone	8c7026364b0fa300109048b2f9dd72c9693b0e47453deb5707cca529b4f2506d
2	a871e5f7-3e63-4fd0-8fdb-f3f35d2761c5	0	330.48	313.56	394.56	320.4	pattern.vehicle_in:vehicle	5340bf90f8edc7afe58735f23c018a63f058a1026d3e9ab66cb957934675ca5c
3	a871e5f7-3e63-4fd0-8fdb-f3f35d2761c5	0	449.64	477.72	520.2	484.56	pattern.mobile_in:phone	acc3644991c828185fc7044039c227f728aa80027054a78720440ca689ce953e
4	a871e5f7-3e63-4fd0-8fdb-f3f35d2761c5	0	272.52	607.68	342.72	614.52	pattern.mobile_in:phone	7606eaf02a136f193b92097a67db0236095d8a8ea0834bbb459b3a7b2f27ea5b
\.


--
-- Data for Name: system_heartbeat; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.system_heartbeat (component, beat_at) FROM stdin;
\.


--
-- Data for Name: upload_chunk; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.upload_chunk (session_id, idx, sha256, received_at) FROM stdin;
\.


--
-- Data for Name: upload_session; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.upload_session (id, case_id, user_id, filename, size, chunk_size, doc_class, level, status, created_at, expires_at, content_sha256, finished_at, refusal, version_id, duplicate) FROM stdin;
\.


--
-- Data for Name: version_progress; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.version_progress (version_id, stage, pages_done, pages_total, starts, started_at, stage_started_at, updated_at) FROM stdin;
2c228ed0-a6b6-4316-a417-b48052ebc136	anchor	3	3	0	2026-12-19 10:39:45.834891+00	2026-12-19 10:39:54.256599+00	2026-12-19 10:39:54.29801+00
892a22f5-d3a2-44f9-bc4a-116192a82040	anchor	1	1	0	2026-12-19 22:15:02.869316+00	2026-12-19 22:15:03.987817+00	2026-12-19 22:15:04.000534+00
b00752b8-b2bc-407d-84a1-2752de7c3487	anchor	1	1	0	2026-12-19 22:15:40.489546+00	2026-12-19 22:15:41.152136+00	2026-12-19 22:15:41.160364+00
f21c1fca-97e7-4481-8117-b3e9b4911467	anchor	1	1	0	2026-12-19 22:15:04.034288+00	2026-12-19 22:15:04.90562+00	2026-12-19 22:15:04.919079+00
cff3109f-15c4-465f-a098-bc1b2c6838cf	anchor	1	1	0	2026-12-19 22:15:41.18567+00	2026-12-19 22:15:41.770285+00	2026-12-19 22:15:41.782201+00
f73433d7-f339-468a-a239-eca7a4da2c67	anchor	1	1	0	2026-12-19 22:15:04.944131+00	2026-12-19 22:15:05.808224+00	2026-12-19 22:15:05.815598+00
f60148b6-7257-4386-903a-eff07af5ea0c	anchor	1	1	0	2026-12-19 22:15:41.806571+00	2026-12-19 22:15:42.410774+00	2026-12-19 22:15:42.419971+00
07683782-d97d-4c8f-930e-390d169ec3d5	anchor	1	1	0	2026-12-19 22:15:05.833241+00	2026-12-19 22:15:06.461667+00	2026-12-19 22:15:06.470424+00
c907702b-a877-454c-aeaa-35b42f8607cc	anchor	1	1	0	2026-12-19 22:15:16.547854+00	2026-12-19 22:15:17.682561+00	2026-12-19 22:15:17.692067+00
8f8c39a4-0bf4-4a59-88be-17434203e303	anchor	1	1	0	2026-12-19 22:15:42.441345+00	2026-12-19 22:15:43.049913+00	2026-12-19 22:15:43.058422+00
3f4aa017-f14d-4eef-819e-19745760b3f2	anchor	1	1	0	2026-12-19 22:15:17.717179+00	2026-12-19 22:15:18.348968+00	2026-12-19 22:15:18.357975+00
0c762b2e-0e16-4b20-b373-0056ada4d4c6	anchor	1	1	0	2026-12-19 22:15:53.123259+00	2026-12-19 22:15:53.714401+00	2026-12-19 22:15:53.722828+00
97477ae5-15b2-4281-8d9d-07c0052537d1	anchor	1	1	0	2026-12-19 22:15:28.419363+00	2026-12-19 22:15:29.026356+00	2026-12-19 22:15:29.035891+00
005897f9-cbb7-4fce-af15-d00824587e37	anchor	1	1	0	2026-12-19 22:15:53.749057+00	2026-12-19 22:15:54.32293+00	2026-12-19 22:15:54.332204+00
18d2b8e7-94cf-40e1-95b5-377b1092f3f0	anchor	1	1	0	2026-12-19 22:15:29.062238+00	2026-12-19 22:15:29.761573+00	2026-12-19 22:15:29.77049+00
75c44d4d-6c56-455a-81a2-15089c17f214	anchor	1	1	0	2026-12-19 22:15:29.789588+00	2026-12-19 22:15:30.403214+00	2026-12-19 22:15:30.411891+00
a90b75d7-46a2-4770-81da-aca9d369d5df	anchor	1	1	0	2026-12-19 22:16:04.40136+00	2026-12-19 22:16:04.941887+00	2026-12-19 22:16:04.9524+00
\.


--
-- Data for Name: version_signature; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.version_signature (id, version_id, value, algorithm, provider, maturity, case_id, document_id, content_sha256, actor_id, signed_at, content_sha3_512, key_id) FROM stdin;
0ee36bb5-5670-4c63-9d05-260e5b597830	ff45ab4f-e632-47d1-b7d7-81e52e521503	b73ed857fa68f6872aecaa6ba5c665b327f3c2a6c1c43cfa6443530835e0528a31b79e7ea737069e02144a64a2d01d406ec53ef84adb45795ea5560d3bbbc001	Ed25519	LocalEd25519Signer	mvp	bebb4efc-7445-464b-91bc-b693886e2b10	26081550-b247-43d3-92f3-d497eae44df3	3a91f1be685926eb3679d061887c64625f377f8befdd351ec65be53ceb979b02	00000000-0000-4000-8000-00000000d1ce	2026-12-14T05:08:59.784812+00:00	f08655fa71747715d02036447f0903f59f68dbb203a295cbea4c32c150d1cd7eb1574f087b27f0c52430d68e13caeb26fbeab29717eaf104a198c77cc6856bd1	6d32ea3f878c4920
638a0c89-0fb1-4a82-a421-b783bd8d3c1d	2c228ed0-a6b6-4316-a417-b48052ebc136	4c9e53cbd18b75c4ad7d07f81b29fb62ee77ef9a0eb7d5778c8fda18c2eae07ef37579218a23f5fd9e7ff3bca0d755253f21fb1b096a2a0e385d52d3a820f90f	Ed25519	LocalEd25519Signer	mvp	bebb4efc-7445-464b-91bc-b693886e2b10	746c1732-1778-443c-8b11-b15d61565b02	39cad662ae26ca339aebdce12d5e6302e31de5d9c0ae54dc8795435b60ea331f	00000000-0000-4000-8000-00000000d1ce	2026-12-19T10:39:45.555997+00:00	433ad8de7ff17c0c872f33a07ced3a5a51f2c10edde19ef11cfebec8c2efa8be097d10c3b7ffe9a36a71390551a7ce7f2933bf703c3eed3bd30b20c922e68c3a	6d32ea3f878c4920
5e5ed094-e769-493f-a93b-85fef47a0608	892a22f5-d3a2-44f9-bc4a-116192a82040	88b8a40d3ee04534cde0ef3384a320a03ecaf88dd64a5d641f88e752dfd7c694768e29d2d3a91fa5d106ca192ff88240a6220f560bd71d39e8bde53043c6ea0a	Ed25519	LocalEd25519Signer	mvp	6113afa2-2e96-41a5-b843-4c50f0285815	1643d567-68f2-42e9-8176-0e13b5922dc1	b6d9b896d81a724496b2f2480d469ea54ec0099872f832c54ed119e28370ec3f	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:02.834309+00:00	0102c6cd7d7bbc56482d8d98682b590e792308507b0c348a55b28820041b4e21fde112e1935f273ff2d51dafa70e56ca4067c510ec4afe2b0acb3c9fd3261aa3	6d32ea3f878c4920
6f29b66b-4a53-41a6-b2e8-7887cb5e5aa4	f21c1fca-97e7-4481-8117-b3e9b4911467	f2c6e434cd64e788387b1717f539f8f8a3700f1563287fd585a60ff6c9213943c96717a9b000bb8c4edec98406af1590bae4846f3f667490dfca95af96ab5406	Ed25519	LocalEd25519Signer	mvp	6113afa2-2e96-41a5-b843-4c50f0285815	4c82a8a0-196b-4788-9822-e47556dec918	3fd856ac99a95111ad63f52a79907ba103c760d61f22d84d59975117759592d0	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:04.032398+00:00	8f3e255b1adff7f34eff4322b88eabb64bc794d7f714b937144aadc5286e7cd66fdb615219cb2f9e9033e20a8eff29ed1fe0ee487a677e02d4cae5b9a69fff77	6d32ea3f878c4920
101db5de-c687-4a67-bccf-40356b4ba084	f73433d7-f339-468a-a239-eca7a4da2c67	d6f80c8c57c06cb20eec4eda4980f84cb341b616cea1030b11febc3ef9b6b165b759d1834d34c97d0b93a4911e9a9805a42a1e4592e34abb7364e7c97cf4070c	Ed25519	LocalEd25519Signer	mvp	6113afa2-2e96-41a5-b843-4c50f0285815	59f7aeaf-f2b9-4749-9870-f2ee983596cd	d5e256799fc519fb344d3a9f01239fd6858ebf99283c089789e6510edd78bfd0	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:04.942285+00:00	6d3b797e059186377758b49ff98f27eb5f5127b8f2fa0eb074441aac66a458b4b2214d16c266eef66ca461cc4c9460349321bcedd138088035d2eaf975411388	6d32ea3f878c4920
59567ea6-df70-487b-93a7-1d325eeb0700	07683782-d97d-4c8f-930e-390d169ec3d5	0c5b07dd93227b130b5823fd5def432e6c8e21cba4c7ab9abd0e234b582c0b6e7664c583be734e901af796344032c778b6f2e7f1b1dc04068ba81cd8ce8f150e	Ed25519	LocalEd25519Signer	mvp	6113afa2-2e96-41a5-b843-4c50f0285815	99e739ed-a669-41ed-9ad5-6e43538693da	d603a61e1a6ecabc95a8e277d8e8f5e671189925d98f9f8e311495246f0d6456	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:05.831823+00:00	e6808184dfba2d0f2b62a58620bb6428b9022956b0661d4c875d7de6032987e535a11f3ed1c1881fd7a41d55b5898032ed9678ad976704fe735e535866d8bd6f	6d32ea3f878c4920
5fe7538c-245c-498a-a3f9-0bf6f010354a	c907702b-a877-454c-aeaa-35b42f8607cc	6cb2110ed20979c375dfdc75f54de1fe084756f620cd33f9e8d6425fd1cbc5d5c05baf23f212da25595fa032da4a29a90a92c430da3039bf6297fd7658832703	Ed25519	LocalEd25519Signer	mvp	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	a84ea914-2015-4532-b22b-2d2cd4ce029f	2b8d6ee2624c4a158bc8732cb2476bdf9743c8cff99fdb390615ec3b8d4db6f3	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:16.543680+00:00	c124a91757ab3d3092fcadbfba1211df2e053c1a0c475a3d8f7f651bd197eb42750544592a3d74f1624bd43b018de4e0d7f129acaa2b3230fd3e340d70f8a6eb	6d32ea3f878c4920
595ba36d-c6ba-450a-b292-eeecf32bacc5	3f4aa017-f14d-4eef-819e-19745760b3f2	8ffe2486d9f1cd3d39acf0715c2f55c85fc3459d829006c27d8865ceb76c2cca060073824acae9aa77c60fff6dc8a6950acbf451e9049362506b9b6079766e0d	Ed25519	LocalEd25519Signer	mvp	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	1e81b8d7-fcbc-4283-8c26-b44be65f29e3	d52c9f9832d88f0823ff422dcea0bf707670cebb90a7a0d673f435ee08db762b	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:17.715491+00:00	69ed29d3ffe90bcbd719289befa8083fe7ba212c5fe06778a620547d55d3ffdba1c7578a5a8621047c7d84d14b027c8aabcad6d3030705201e351dd58fe6e839	6d32ea3f878c4920
e1b07991-d5f0-42bc-83fc-77967f52a7ef	97477ae5-15b2-4281-8d9d-07c0052537d1	fc466bbc5957d61f062d136d940bbde54a5c18fd9b1610077d0ab4bb8b7fb62288f7099beb2840081f10cd8f392907030b54cde38613dff80dc7cbd3469bf00d	Ed25519	LocalEd25519Signer	mvp	b9cfa6dd-a34d-4080-82ed-ca79d259e63d	89499d59-b3b4-4ed0-9796-22b0243321f8	874669063f361db28ef501fd77c573f032c1fd7e45676eb41bc6e3ce3364ba5d	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:28.416102+00:00	8a4035fecd3949b1501dc8d2d68cb79a0e3d01ed42dafa2ef58ece121a28a621e07f139054ac296127a78395e7766ffba26a020792811733eef06758adeab777	6d32ea3f878c4920
212a6699-bb55-4a40-b8c4-f053222fcf8e	18d2b8e7-94cf-40e1-95b5-377b1092f3f0	5ed202520a7eae0b2053e7ac7bdde369fe220bcf8e433de98eed970f2293742a0c4f9072e8dbbf0898ca9bdf415cd2ad8e1b7630d5cf34412aa65b0071ed4102	Ed25519	LocalEd25519Signer	mvp	589797f6-d2e6-4093-bdfd-edbfcb46480a	5ffa2da8-b236-4cee-89d2-811463387e16	fe3c59111bf2d878ebb581a19f9e5bbdea9863eb3c6086acabbcf1cf76992e9c	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:29.060578+00:00	8377fab2ef94cb541d4af794ac978499872a4cfd834ee703b67eedc5fd98d016661c7346f32e2a825506f3b5c22357cd2d7483e0aaa29fd95cfb5f733dbd3c94	6d32ea3f878c4920
bf368747-9cd9-4a11-b3a6-dc4854132585	75c44d4d-6c56-455a-81a2-15089c17f214	5e84c65c928563297ffc065df708c90a97e9c933429aa70dd9f06bef24780477dd8012864f207086f05e2f9fa229a31b23c2b29b739d851cdb898cc774e20407	Ed25519	LocalEd25519Signer	mvp	589797f6-d2e6-4093-bdfd-edbfcb46480a	51da56fb-62a3-45fd-bfe2-e75b457861a5	1c3bbb9e10a13ab5d856728e6889d6b7f0a310fb2f7be3b45496f04f2ed40975	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:29.788224+00:00	8a495b4353a44f2446ccd3b6aab3957c96419bcc59c289b17f128dc754713eb171dbd8b974157298924c9af5ed176ff5eb122cf2309877167968ea6b27f400e1	6d32ea3f878c4920
301d3aac-2368-406d-931d-f1bbd2826938	b00752b8-b2bc-407d-84a1-2752de7c3487	a1618c2c9a383732dd26d5e9174f6b25ee99fd77fb26e407d180a438ea2019bbd06fffa5cc8fab87c65c0a485dd90dcd7327d3635f17ae7ae310cb1805a6f102	Ed25519	LocalEd25519Signer	mvp	42a14bbb-2edb-44ce-8aa3-67e938c9a303	e9f9bee0-b0ac-42f2-b224-c720d44585bc	c13eb84ce3a94c8d5a6887b851e6027c2de105345f1f58062a70a9c3d013ffad	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:40.484779+00:00	8a5b16ed722703aae9be3566bb7fb516597038f8ec7fbca233233403d092d13f5d42f6cc752ce4d5f2d48b72882c6c44eb4c53d17a22dd3029cb6369ac2ddd73	6d32ea3f878c4920
fa4462b0-edad-42a0-aebd-845b1a71ef44	cff3109f-15c4-465f-a098-bc1b2c6838cf	e8ecfafce1c333b96d176246fafbda546ba904ac02def103cd542e436e45375e50d53c347cb4fe9f3c2117ab11600167ed6b958cfe6bdc1f84d648a7d7592006	Ed25519	LocalEd25519Signer	mvp	42a14bbb-2edb-44ce-8aa3-67e938c9a303	fdc0441d-7bd2-4864-bec2-a040a76f126f	c0fb2f3a98ef0cace251bbc3e81441e1de3bed5ef80d35b56f1a9e5e45f0ab48	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:41.183829+00:00	04261f28d114a0688520e3f77f77ebcf0916fe459a00d2d877d417e82ac1df650dea685f7438cb0706dd1cd22f54b41c55f5e16956ae254e61039468e4b5755a	6d32ea3f878c4920
3756ee6a-c3eb-4ab7-9b57-997a450f08f1	f60148b6-7257-4386-903a-eff07af5ea0c	842b5386af275e06f120e995b4c547156a6f025e8feb58a723f09aa10aae1e2e6de1a07b700d34a5a63041edb86e8086923c78ec65c10576fecf555d37e9ba01	Ed25519	LocalEd25519Signer	mvp	42a14bbb-2edb-44ce-8aa3-67e938c9a303	9c83189e-ffaa-4b7f-befb-b2ea928b265d	23333cb591b577a0ec661274c2ade59f62fb186a3f98958acf6ed89dd8582945	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:41.804878+00:00	b39b41e606ed9034521b21eca64c943f878ead98112f1a7760dd620401839ecfbcfd7ed9d12450edabb44849dab8c8f19046a4d1db4f10319b74629575a8897e	6d32ea3f878c4920
3331e0d9-76c1-4a77-9146-d9349c394a4c	8f8c39a4-0bf4-4a59-88be-17434203e303	5017f9ab23a55e4e30129bd4ac20d26f1fcbb594386067788135415024f2ec16112690bc26ca5e69e4bf0d0b03c303a5b61d0231e4caea66cbfaca0071c11a04	Ed25519	LocalEd25519Signer	mvp	42a14bbb-2edb-44ce-8aa3-67e938c9a303	ba7a062d-4ec8-4761-b437-0c8fe23d5b04	94dfea88c63a4faf0f28c5943acca626bfbbbda74ea03887fc30590bec636106	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:42.439765+00:00	a9e7f19bd8d782ffe07103cb35ab0e08b9f9faaaf141d2c69c3e4863c83e5558c758decf9352853216f118658f5dceb96114dcff4a19b272178e2c58cd19d7a8	6d32ea3f878c4920
69fed57b-d26f-463c-80bc-17baf7b15b91	0c762b2e-0e16-4b20-b373-0056ada4d4c6	b7443a4ea19942f4afd46ce6dc2a8356f5ec6de1975158af601f92e2b382c2020afb19a600e9ce18c5fce613cad500e1f2f9eddd7eb5b586976940a33d1ed605	Ed25519	LocalEd25519Signer	mvp	20bf9c81-b3f8-4e4b-83f1-ded4b92f5989	0e727c23-59d9-4b86-ad29-d9cd9fd51a58	dd73ddd8673a8cec4f895d4697b599fed64067fc1e3c245417fe44ed71959f0d	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:53.119544+00:00	ce6d01f344849e41f931b13c93cb0c4dca1c56a83ba18c89f836f723259f3e336836a7d5d3854de2fcd7bf7dabbaa5e745bcb8f4845169b35168b06c26c8b92e	6d32ea3f878c4920
2263c2e6-af74-41ad-96c9-b15f914abcab	005897f9-cbb7-4fce-af15-d00824587e37	aab147d4144eedd52b5e33a71623ed8d580bc8f69718491378385ad913c001ebb4727fd0c10295c6f0c491909a90a4240c36db597d722b407ff39a9cdfc01408	Ed25519	LocalEd25519Signer	mvp	65be8a71-0002-4e35-9e40-cb6b7888169d	da241094-dbfb-4cb4-8db2-ffee1cf184d7	9e0cda429ea261fc04deb26e2751526ba0bb63a6d6c0f6eb8c13bb44ab627071	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:15:53.747488+00:00	9050e0a0284e6cbd9d2804614b9289f0a63159c1b9563e5e4bd2b080177725470479f52168e084f7a7575d1a4eaf0ca303648864c1a95b207fc2bda4220b7b57	6d32ea3f878c4920
e685f932-cc1d-4051-a469-816e0f311efc	a90b75d7-46a2-4770-81da-aca9d369d5df	bc5bc4a35d89e1b8022842fb40a7cd27eae2fa5e3224d1cdc298d8bbde1304c8ec6a2f52a0055cd33e0a8fa6062a0c1611c04bb3d5010184ed31c994f6773702	Ed25519	LocalEd25519Signer	mvp	42a70726-fcc7-429f-8bab-cde0d2f41183	8802f4f6-ccbf-4e06-bf8c-2f4086a45320	1a72a986e8d57d7e29442287865f975cf7f0c31b56805905896907da7efe1fd3	00000000-0000-4000-8000-00000000d1ce	2026-12-19T22:16:04.398108+00:00	03f750d1d6dceec6cba7890f1e7515ed4fcb9a983f81ecc13f09dc9f4f2425081480494ebe4aaedd112cbd522d2fd6c1d052085247107f7bdd0df644b97da74f	6d32ea3f878c4920
\.


--
-- Name: anchor_record_seq_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.anchor_record_seq_seq', 36, true);


--
-- Name: audit_checkpoint_seq_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.audit_checkpoint_seq_seq', 1, false);


--
-- Name: audit_event_seq_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.audit_event_seq_seq', 219, true);


--
-- Name: ocr_word_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.ocr_word_id_seq', 2278, true);


--
-- Name: policy_decision_seq_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.policy_decision_seq_seq', 1480, true);


--
-- Name: redaction_region_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.redaction_region_id_seq', 4, true);


--
-- Name: access_grant access_grant_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_grant
    ADD CONSTRAINT access_grant_pkey PRIMARY KEY (id);


--
-- Name: administrative_order administrative_order_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_order
    ADD CONSTRAINT administrative_order_pkey PRIMARY KEY (id);


--
-- Name: administrative_proposal administrative_proposal_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_proposal
    ADD CONSTRAINT administrative_proposal_pkey PRIMARY KEY (id);


--
-- Name: alembic_version alembic_version_pkc; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.alembic_version
    ADD CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num);


--
-- Name: anchor_record anchor_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anchor_record
    ADD CONSTRAINT anchor_record_pkey PRIMARY KEY (seq);


--
-- Name: app_user app_user_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_pkey PRIMARY KEY (id);


--
-- Name: audit_checkpoint audit_checkpoint_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_checkpoint
    ADD CONSTRAINT audit_checkpoint_pkey PRIMARY KEY (seq);


--
-- Name: audit_event audit_event_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_event
    ADD CONSTRAINT audit_event_pkey PRIMARY KEY (seq);


--
-- Name: auth_challenge auth_challenge_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_challenge
    ADD CONSTRAINT auth_challenge_pkey PRIMARY KEY (id);


--
-- Name: break_glass_access break_glass_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.break_glass_access
    ADD CONSTRAINT break_glass_access_pkey PRIMARY KEY (id);


--
-- Name: case_assignment case_assignment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_assignment
    ADD CONSTRAINT case_assignment_pkey PRIMARY KEY (id);


--
-- Name: case_record case_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_record
    ADD CONSTRAINT case_record_pkey PRIMARY KEY (id);


--
-- Name: case_record case_record_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_record
    ADD CONSTRAINT case_record_reference_key UNIQUE (reference);


--
-- Name: case_transfer case_transfer_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_transfer
    ADD CONSTRAINT case_transfer_pkey PRIMARY KEY (id);


--
-- Name: court_bundle court_bundle_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.court_bundle
    ADD CONSTRAINT court_bundle_pkey PRIMARY KEY (id);


--
-- Name: court_bundle_version court_bundle_version_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.court_bundle_version
    ADD CONSTRAINT court_bundle_version_pkey PRIMARY KEY (bundle_id, version_id);


--
-- Name: custody_item custody_item_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_item
    ADD CONSTRAINT custody_item_pkey PRIMARY KEY (id);


--
-- Name: custody_movement custody_movement_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_movement
    ADD CONSTRAINT custody_movement_pkey PRIMARY KEY (id);


--
-- Name: diary_entry diary_entry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry
    ADD CONSTRAINT diary_entry_pkey PRIMARY KEY (id);


--
-- Name: diary_version diary_version_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_version
    ADD CONSTRAINT diary_version_pkey PRIMARY KEY (id);


--
-- Name: disposition disposition_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.disposition
    ADD CONSTRAINT disposition_pkey PRIMARY KEY (id);


--
-- Name: disposition disposition_version_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.disposition
    ADD CONSTRAINT disposition_version_id_key UNIQUE (version_id);


--
-- Name: document_level_change document_level_change_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_level_change
    ADD CONSTRAINT document_level_change_pkey PRIMARY KEY (id);


--
-- Name: document document_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document
    ADD CONSTRAINT document_pkey PRIMARY KEY (id);


--
-- Name: document_review document_review_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_review
    ADD CONSTRAINT document_review_pkey PRIMARY KEY (id);


--
-- Name: document_version document_version_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_version
    ADD CONSTRAINT document_version_pkey PRIMARY KEY (id);


--
-- Name: export_record export_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.export_record
    ADD CONSTRAINT export_record_pkey PRIMARY KEY (id);


--
-- Name: extracted_field extracted_field_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extracted_field
    ADD CONSTRAINT extracted_field_pkey PRIMARY KEY (id);


--
-- Name: identity_unmask identity_unmask_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_unmask
    ADD CONSTRAINT identity_unmask_pkey PRIMARY KEY (id);


--
-- Name: jurisdiction jurisdiction_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jurisdiction
    ADD CONSTRAINT jurisdiction_code_key UNIQUE (code);


--
-- Name: jurisdiction jurisdiction_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jurisdiction
    ADD CONSTRAINT jurisdiction_pkey PRIMARY KEY (id);


--
-- Name: notice notice_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notice
    ADD CONSTRAINT notice_pkey PRIMARY KEY (id);


--
-- Name: ocr_text ocr_text_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_text
    ADD CONSTRAINT ocr_text_pkey PRIMARY KEY (id);


--
-- Name: ocr_text ocr_text_version_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_text
    ADD CONSTRAINT ocr_text_version_id_key UNIQUE (version_id);


--
-- Name: ocr_training_build ocr_training_build_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_training_build
    ADD CONSTRAINT ocr_training_build_pkey PRIMARY KEY (id);


--
-- Name: ocr_training_sample ocr_training_sample_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_training_sample
    ADD CONSTRAINT ocr_training_sample_pkey PRIMARY KEY (id);


--
-- Name: ocr_word ocr_word_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_word
    ADD CONSTRAINT ocr_word_pkey PRIMARY KEY (id);


--
-- Name: organization organization_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organization
    ADD CONSTRAINT organization_name_key UNIQUE (name);


--
-- Name: organization organization_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organization
    ADD CONSTRAINT organization_pkey PRIMARY KEY (id);


--
-- Name: party party_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party
    ADD CONSTRAINT party_pkey PRIMARY KEY (id);


--
-- Name: passkey_credential passkey_credential_credential_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.passkey_credential
    ADD CONSTRAINT passkey_credential_credential_id_key UNIQUE (credential_id);


--
-- Name: passkey_credential passkey_credential_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.passkey_credential
    ADD CONSTRAINT passkey_credential_pkey PRIMARY KEY (id);


--
-- Name: password_reset password_reset_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset
    ADD CONSTRAINT password_reset_pkey PRIMARY KEY (token_hash);


--
-- Name: policy_decision policy_decision_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.policy_decision
    ADD CONSTRAINT policy_decision_pkey PRIMARY KEY (seq);


--
-- Name: post post_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post
    ADD CONSTRAINT post_pkey PRIMARY KEY (id);


--
-- Name: processing_job processing_job_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.processing_job
    ADD CONSTRAINT processing_job_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: processing_job processing_job_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.processing_job
    ADD CONSTRAINT processing_job_pkey PRIMARY KEY (id);


--
-- Name: recovery_code recovery_code_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_code
    ADD CONSTRAINT recovery_code_pkey PRIMARY KEY (id);


--
-- Name: redaction_manifest redaction_manifest_derivative_version_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.redaction_manifest
    ADD CONSTRAINT redaction_manifest_derivative_version_id_key UNIQUE (derivative_version_id);


--
-- Name: redaction_manifest redaction_manifest_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.redaction_manifest
    ADD CONSTRAINT redaction_manifest_pkey PRIMARY KEY (id);


--
-- Name: redaction_region redaction_region_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.redaction_region
    ADD CONSTRAINT redaction_region_pkey PRIMARY KEY (id);


--
-- Name: system_heartbeat system_heartbeat_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_heartbeat
    ADD CONSTRAINT system_heartbeat_pkey PRIMARY KEY (component);


--
-- Name: upload_chunk upload_chunk_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upload_chunk
    ADD CONSTRAINT upload_chunk_pkey PRIMARY KEY (session_id, idx);


--
-- Name: upload_session upload_session_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upload_session
    ADD CONSTRAINT upload_session_pkey PRIMARY KEY (id);


--
-- Name: anchor_record uq_anchor_version_action; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anchor_record
    ADD CONSTRAINT uq_anchor_version_action UNIQUE (version_id, action);


--
-- Name: custody_item uq_custody_register_no; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_item
    ADD CONSTRAINT uq_custody_register_no UNIQUE (jurisdiction_id, register_no);


--
-- Name: custody_movement uq_custody_seq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_movement
    ADD CONSTRAINT uq_custody_seq UNIQUE (item_id, seq);


--
-- Name: diary_entry uq_diary_entry_no; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry
    ADD CONSTRAINT uq_diary_entry_no UNIQUE (case_id, entry_no);


--
-- Name: diary_version uq_diary_version_no; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_version
    ADD CONSTRAINT uq_diary_version_no UNIQUE (entry_id, version_no);


--
-- Name: document_version uq_document_version_no; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_version
    ADD CONSTRAINT uq_document_version_no UNIQUE (document_id, version_no);


--
-- Name: extracted_field uq_field_per_source; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extracted_field
    ADD CONSTRAINT uq_field_per_source UNIQUE (version_id, field_key, source);


--
-- Name: version_progress version_progress_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.version_progress
    ADD CONSTRAINT version_progress_pkey PRIMARY KEY (version_id);


--
-- Name: version_signature version_signature_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.version_signature
    ADD CONSTRAINT version_signature_pkey PRIMARY KEY (id);


--
-- Name: version_signature version_signature_version_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.version_signature
    ADD CONSTRAINT version_signature_version_id_key UNIQUE (version_id);


--
-- Name: ix_access_grant_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_access_grant_lookup ON public.access_grant USING btree (grantee_id, case_id);


--
-- Name: ix_administrative_order_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_administrative_order_at ON public.administrative_order USING btree (at);


--
-- Name: ix_administrative_order_object; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_administrative_order_object ON public.administrative_order USING btree (object_id, at);


--
-- Name: ix_administrative_proposal_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_administrative_proposal_status ON public.administrative_proposal USING btree (status, proposed_at);


--
-- Name: ix_anchor_record_case; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_anchor_record_case ON public.anchor_record USING btree (case_id);


--
-- Name: ix_app_user_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_app_user_email ON public.app_user USING btree (lower(email));


--
-- Name: ix_audit_event_case; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_event_case ON public.audit_event USING btree (case_id, seq);


--
-- Name: ix_break_glass_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_break_glass_lookup ON public.break_glass_access USING btree (case_id, actor_id, expires_at);


--
-- Name: ix_case_assignment_case_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_case_assignment_case_user ON public.case_assignment USING btree (case_id, user_id);


--
-- Name: ix_case_record_reference_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_case_record_reference_trgm ON public.case_record USING gin (reference public.gin_trgm_ops);


--
-- Name: ix_court_bundle_post; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_court_bundle_post ON public.court_bundle USING btree (court_post_id);


--
-- Name: ix_custody_movement_to_post; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_custody_movement_to_post ON public.custody_movement USING btree (to_post_id);


--
-- Name: ix_document_case_class; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_document_case_class ON public.document USING btree (case_id, doc_class);


--
-- Name: ix_document_review_case; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_document_review_case ON public.document_review USING btree (case_id);


--
-- Name: ix_document_review_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_document_review_version ON public.document_review USING btree (version_id, reviewed_at);


--
-- Name: ix_document_version_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_document_version_source ON public.document_version USING btree (document_id, source_sha256);


--
-- Name: ix_document_version_vault; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_document_version_vault ON public.document_version USING btree (vault_sha256);


--
-- Name: ix_export_actor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_export_actor ON public.export_record USING btree (actor_id, exported_at);


--
-- Name: ix_export_case; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_export_case ON public.export_record USING btree (case_id, exported_at);


--
-- Name: ix_extracted_field_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_extracted_field_version ON public.extracted_field USING btree (version_id);


--
-- Name: ix_identity_unmask_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_identity_unmask_lookup ON public.identity_unmask USING btree (actor_id, document_id, case_id, expires_at);


--
-- Name: ix_notice_recipient; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_notice_recipient ON public.notice USING btree (recipient_post_id, seen_at);


--
-- Name: ix_notice_unmailed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_notice_unmailed ON public.notice USING btree (created_at) WHERE (emailed_at IS NULL);


--
-- Name: ix_ocr_text_fts; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ocr_text_fts ON public.ocr_text USING gin (to_tsvector('simple'::regconfig, text));


--
-- Name: ix_ocr_training_build_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ocr_training_build_pending ON public.ocr_training_build USING btree (status, requested_at);


--
-- Name: ix_ocr_word_span; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ocr_word_span ON public.ocr_word USING btree (version_id, char_start, char_end);


--
-- Name: ix_party_case; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_party_case ON public.party USING btree (case_id);


--
-- Name: ix_passkey_credential_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_passkey_credential_user ON public.passkey_credential USING btree (user_id);


--
-- Name: ix_policy_decision_resource; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_policy_decision_resource ON public.policy_decision USING btree (resource_type, resource_id);


--
-- Name: ix_policy_decision_subject; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_policy_decision_subject ON public.policy_decision USING btree (subject_user_id, decided_at);


--
-- Name: ix_processing_job_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_processing_job_claim ON public.processing_job USING btree (status, created_at);


--
-- Name: ix_recovery_code_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_recovery_code_user ON public.recovery_code USING btree (user_id);


--
-- Name: ix_redaction_region_manifest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_redaction_region_manifest ON public.redaction_region USING btree (manifest_id);


--
-- Name: ix_upload_session_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_upload_session_open ON public.upload_session USING btree (user_id, expires_at) WHERE (status = 'open'::text);


--
-- Name: ix_version_signature_case; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_version_signature_case ON public.version_signature USING btree (case_id);


--
-- Name: uq_diary_one_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_diary_one_open ON public.diary_version USING btree (entry_id) WHERE (state <> 'locked'::text);


--
-- Name: uq_ocr_training_sample_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_ocr_training_sample_once ON public.ocr_training_sample USING btree (field_id, verified_at) WHERE (purged_at IS NULL);


--
-- Name: uq_transfer_one_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_transfer_one_pending ON public.case_transfer USING btree (case_id) WHERE (state = 'pending'::text);


--
-- Name: access_grant access_grant_record_post; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER access_grant_record_post BEFORE INSERT ON public.access_grant FOR EACH ROW EXECUTE FUNCTION public.access_grant_record_post();


--
-- Name: app_user app_user_demo_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER app_user_demo_guard BEFORE INSERT OR UPDATE ON public.app_user FOR EACH ROW EXECUTE FUNCTION public.app_user_demo_guard();


--
-- Name: app_user app_user_explore_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER app_user_explore_guard BEFORE INSERT OR UPDATE ON public.app_user FOR EACH ROW EXECUTE FUNCTION public.app_user_explore_guard();


--
-- Name: case_assignment case_assignment_record_post; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER case_assignment_record_post BEFORE INSERT ON public.case_assignment FOR EACH ROW EXECUTE FUNCTION public.case_assignment_record_post();


--
-- Name: court_bundle court_bundle_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER court_bundle_guard BEFORE UPDATE ON public.court_bundle FOR EACH ROW EXECUTE FUNCTION public.court_bundle_guard();


--
-- Name: custody_item custody_item_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER custody_item_guard BEFORE UPDATE ON public.custody_item FOR EACH ROW EXECUTE FUNCTION public.custody_item_guard();


--
-- Name: diary_version diary_version_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER diary_version_guard BEFORE INSERT OR UPDATE ON public.diary_version FOR EACH ROW EXECUTE FUNCTION public.diary_version_guard();


--
-- Name: party party_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER party_guard BEFORE UPDATE ON public.party FOR EACH ROW EXECUTE FUNCTION public.party_guard();


--
-- Name: access_grant access_grant_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_grant
    ADD CONSTRAINT access_grant_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: access_grant access_grant_granted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_grant
    ADD CONSTRAINT access_grant_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.app_user(id);


--
-- Name: access_grant access_grant_grantee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_grant
    ADD CONSTRAINT access_grant_grantee_id_fkey FOREIGN KEY (grantee_id) REFERENCES public.app_user(id);


--
-- Name: access_grant access_grant_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_grant
    ADD CONSTRAINT access_grant_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.post(id);


--
-- Name: administrative_order administrative_order_issued_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_order
    ADD CONSTRAINT administrative_order_issued_by_fkey FOREIGN KEY (issued_by) REFERENCES public.app_user(id);


--
-- Name: administrative_proposal administrative_proposal_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_proposal
    ADD CONSTRAINT administrative_proposal_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.app_user(id);


--
-- Name: administrative_proposal administrative_proposal_proposed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.administrative_proposal
    ADD CONSTRAINT administrative_proposal_proposed_by_fkey FOREIGN KEY (proposed_by) REFERENCES public.app_user(id);


--
-- Name: app_user app_user_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.post(id);


--
-- Name: auth_challenge auth_challenge_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_challenge
    ADD CONSTRAINT auth_challenge_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: break_glass_access break_glass_access_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.break_glass_access
    ADD CONSTRAINT break_glass_access_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.app_user(id);


--
-- Name: break_glass_access break_glass_access_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.break_glass_access
    ADD CONSTRAINT break_glass_access_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: case_assignment case_assignment_assigned_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_assignment
    ADD CONSTRAINT case_assignment_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES public.app_user(id);


--
-- Name: case_assignment case_assignment_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_assignment
    ADD CONSTRAINT case_assignment_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: case_assignment case_assignment_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_assignment
    ADD CONSTRAINT case_assignment_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.post(id);


--
-- Name: case_assignment case_assignment_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_assignment
    ADD CONSTRAINT case_assignment_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: case_record case_record_jurisdiction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_record
    ADD CONSTRAINT case_record_jurisdiction_id_fkey FOREIGN KEY (jurisdiction_id) REFERENCES public.jurisdiction(id);


--
-- Name: case_record case_record_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_record
    ADD CONSTRAINT case_record_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization(id);


--
-- Name: case_transfer case_transfer_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_transfer
    ADD CONSTRAINT case_transfer_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: case_transfer case_transfer_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_transfer
    ADD CONSTRAINT case_transfer_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.app_user(id);


--
-- Name: case_transfer case_transfer_from_jurisdiction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_transfer
    ADD CONSTRAINT case_transfer_from_jurisdiction_id_fkey FOREIGN KEY (from_jurisdiction_id) REFERENCES public.jurisdiction(id);


--
-- Name: case_transfer case_transfer_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_transfer
    ADD CONSTRAINT case_transfer_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.app_user(id);


--
-- Name: case_transfer case_transfer_to_jurisdiction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_transfer
    ADD CONSTRAINT case_transfer_to_jurisdiction_id_fkey FOREIGN KEY (to_jurisdiction_id) REFERENCES public.jurisdiction(id);


--
-- Name: court_bundle court_bundle_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.court_bundle
    ADD CONSTRAINT court_bundle_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: court_bundle court_bundle_court_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.court_bundle
    ADD CONSTRAINT court_bundle_court_post_id_fkey FOREIGN KEY (court_post_id) REFERENCES public.post(id);


--
-- Name: court_bundle court_bundle_revoked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.court_bundle
    ADD CONSTRAINT court_bundle_revoked_by_fkey FOREIGN KEY (revoked_by) REFERENCES public.app_user(id);


--
-- Name: court_bundle court_bundle_sent_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.court_bundle
    ADD CONSTRAINT court_bundle_sent_by_fkey FOREIGN KEY (sent_by) REFERENCES public.app_user(id);


--
-- Name: court_bundle_version court_bundle_version_bundle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.court_bundle_version
    ADD CONSTRAINT court_bundle_version_bundle_id_fkey FOREIGN KEY (bundle_id) REFERENCES public.court_bundle(id);


--
-- Name: court_bundle_version court_bundle_version_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.court_bundle_version
    ADD CONSTRAINT court_bundle_version_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: custody_item custody_item_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_item
    ADD CONSTRAINT custody_item_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: custody_item custody_item_jurisdiction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_item
    ADD CONSTRAINT custody_item_jurisdiction_id_fkey FOREIGN KEY (jurisdiction_id) REFERENCES public.jurisdiction(id);


--
-- Name: custody_item custody_item_recorded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_item
    ADD CONSTRAINT custody_item_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES public.app_user(id);


--
-- Name: custody_movement custody_movement_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_movement
    ADD CONSTRAINT custody_movement_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.app_user(id);


--
-- Name: custody_movement custody_movement_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_movement
    ADD CONSTRAINT custody_movement_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.custody_item(id);


--
-- Name: custody_movement custody_movement_to_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_movement
    ADD CONSTRAINT custody_movement_to_post_id_fkey FOREIGN KEY (to_post_id) REFERENCES public.post(id);


--
-- Name: diary_entry diary_entry_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_entry
    ADD CONSTRAINT diary_entry_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: diary_version diary_version_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_version
    ADD CONSTRAINT diary_version_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.app_user(id);


--
-- Name: diary_version diary_version_document_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_version
    ADD CONSTRAINT diary_version_document_version_id_fkey FOREIGN KEY (document_version_id) REFERENCES public.document_version(id);


--
-- Name: diary_version diary_version_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_version
    ADD CONSTRAINT diary_version_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.diary_entry(id);


--
-- Name: diary_version diary_version_locked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_version
    ADD CONSTRAINT diary_version_locked_by_fkey FOREIGN KEY (locked_by) REFERENCES public.app_user(id);


--
-- Name: diary_version diary_version_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diary_version
    ADD CONSTRAINT diary_version_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.post(id);


--
-- Name: disposition disposition_disposed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.disposition
    ADD CONSTRAINT disposition_disposed_by_fkey FOREIGN KEY (disposed_by) REFERENCES public.app_user(id);


--
-- Name: disposition disposition_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.disposition
    ADD CONSTRAINT disposition_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: document document_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document
    ADD CONSTRAINT document_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: document_level_change document_level_change_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_level_change
    ADD CONSTRAINT document_level_change_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.app_user(id);


--
-- Name: document_level_change document_level_change_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_level_change
    ADD CONSTRAINT document_level_change_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.document(id);


--
-- Name: document_review document_review_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_review
    ADD CONSTRAINT document_review_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: document_review document_review_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_review
    ADD CONSTRAINT document_review_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.app_user(id);


--
-- Name: document_review document_review_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_review
    ADD CONSTRAINT document_review_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: document_version document_version_derived_from_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_version
    ADD CONSTRAINT document_version_derived_from_version_id_fkey FOREIGN KEY (derived_from_version_id) REFERENCES public.document_version(id);


--
-- Name: document_version document_version_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_version
    ADD CONSTRAINT document_version_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.document(id);


--
-- Name: export_record export_record_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.export_record
    ADD CONSTRAINT export_record_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.app_user(id);


--
-- Name: export_record export_record_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.export_record
    ADD CONSTRAINT export_record_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: extracted_field extracted_field_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extracted_field
    ADD CONSTRAINT extracted_field_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: extracted_field extracted_field_entered_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extracted_field
    ADD CONSTRAINT extracted_field_entered_by_fkey FOREIGN KEY (entered_by) REFERENCES public.app_user(id);


--
-- Name: extracted_field extracted_field_verified_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extracted_field
    ADD CONSTRAINT extracted_field_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES public.app_user(id);


--
-- Name: extracted_field extracted_field_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extracted_field
    ADD CONSTRAINT extracted_field_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: identity_unmask identity_unmask_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_unmask
    ADD CONSTRAINT identity_unmask_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.app_user(id);


--
-- Name: identity_unmask identity_unmask_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_unmask
    ADD CONSTRAINT identity_unmask_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: identity_unmask identity_unmask_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_unmask
    ADD CONSTRAINT identity_unmask_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.document(id);


--
-- Name: identity_unmask identity_unmask_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.identity_unmask
    ADD CONSTRAINT identity_unmask_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.post(id);


--
-- Name: jurisdiction jurisdiction_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jurisdiction
    ADD CONSTRAINT jurisdiction_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.jurisdiction(id);


--
-- Name: notice notice_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notice
    ADD CONSTRAINT notice_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.app_user(id);


--
-- Name: notice notice_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notice
    ADD CONSTRAINT notice_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: notice notice_recipient_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notice
    ADD CONSTRAINT notice_recipient_post_id_fkey FOREIGN KEY (recipient_post_id) REFERENCES public.post(id);


--
-- Name: notice notice_recipient_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notice
    ADD CONSTRAINT notice_recipient_user_id_fkey FOREIGN KEY (recipient_user_id) REFERENCES public.app_user(id);


--
-- Name: notice notice_seen_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notice
    ADD CONSTRAINT notice_seen_by_fkey FOREIGN KEY (seen_by) REFERENCES public.app_user(id);


--
-- Name: ocr_text ocr_text_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_text
    ADD CONSTRAINT ocr_text_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: ocr_training_build ocr_training_build_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_training_build
    ADD CONSTRAINT ocr_training_build_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.app_user(id);


--
-- Name: ocr_training_sample ocr_training_sample_build_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_training_sample
    ADD CONSTRAINT ocr_training_sample_build_id_fkey FOREIGN KEY (build_id) REFERENCES public.ocr_training_build(id);


--
-- Name: ocr_training_sample ocr_training_sample_field_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_training_sample
    ADD CONSTRAINT ocr_training_sample_field_id_fkey FOREIGN KEY (field_id) REFERENCES public.extracted_field(id);


--
-- Name: ocr_training_sample ocr_training_sample_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_training_sample
    ADD CONSTRAINT ocr_training_sample_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: ocr_word ocr_word_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ocr_word
    ADD CONSTRAINT ocr_word_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: party party_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party
    ADD CONSTRAINT party_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: party party_recorded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party
    ADD CONSTRAINT party_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES public.app_user(id);


--
-- Name: party party_withdrawn_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.party
    ADD CONSTRAINT party_withdrawn_by_fkey FOREIGN KEY (withdrawn_by) REFERENCES public.app_user(id);


--
-- Name: passkey_credential passkey_credential_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.passkey_credential
    ADD CONSTRAINT passkey_credential_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: password_reset password_reset_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset
    ADD CONSTRAINT password_reset_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: post post_jurisdiction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post
    ADD CONSTRAINT post_jurisdiction_id_fkey FOREIGN KEY (jurisdiction_id) REFERENCES public.jurisdiction(id);


--
-- Name: post post_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post
    ADD CONSTRAINT post_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organization(id);


--
-- Name: processing_job processing_job_document_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.processing_job
    ADD CONSTRAINT processing_job_document_version_id_fkey FOREIGN KEY (document_version_id) REFERENCES public.document_version(id);


--
-- Name: recovery_code recovery_code_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_code
    ADD CONSTRAINT recovery_code_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: redaction_manifest redaction_manifest_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.redaction_manifest
    ADD CONSTRAINT redaction_manifest_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: redaction_manifest redaction_manifest_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.redaction_manifest
    ADD CONSTRAINT redaction_manifest_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.app_user(id);


--
-- Name: redaction_manifest redaction_manifest_derivative_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.redaction_manifest
    ADD CONSTRAINT redaction_manifest_derivative_version_id_fkey FOREIGN KEY (derivative_version_id) REFERENCES public.document_version(id);


--
-- Name: redaction_manifest redaction_manifest_parent_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.redaction_manifest
    ADD CONSTRAINT redaction_manifest_parent_version_id_fkey FOREIGN KEY (parent_version_id) REFERENCES public.document_version(id);


--
-- Name: redaction_region redaction_region_manifest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.redaction_region
    ADD CONSTRAINT redaction_region_manifest_id_fkey FOREIGN KEY (manifest_id) REFERENCES public.redaction_manifest(id);


--
-- Name: upload_chunk upload_chunk_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upload_chunk
    ADD CONSTRAINT upload_chunk_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.upload_session(id);


--
-- Name: upload_session upload_session_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upload_session
    ADD CONSTRAINT upload_session_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.case_record(id);


--
-- Name: upload_session upload_session_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upload_session
    ADD CONSTRAINT upload_session_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: upload_session upload_session_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upload_session
    ADD CONSTRAINT upload_session_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: version_progress version_progress_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.version_progress
    ADD CONSTRAINT version_progress_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: version_signature version_signature_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.version_signature
    ADD CONSTRAINT version_signature_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.document_version(id);


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO ordin_app;


--
-- Name: TABLE access_grant; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.access_grant TO ordin_app;


--
-- Name: TABLE administrative_order; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.administrative_order TO ordin_app;


--
-- Name: TABLE administrative_proposal; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.administrative_proposal TO ordin_app;


--
-- Name: COLUMN administrative_proposal.status; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(status) ON TABLE public.administrative_proposal TO ordin_app;


--
-- Name: COLUMN administrative_proposal.decided_by; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(decided_by) ON TABLE public.administrative_proposal TO ordin_app;


--
-- Name: COLUMN administrative_proposal.decided_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(decided_at) ON TABLE public.administrative_proposal TO ordin_app;


--
-- Name: TABLE alembic_version; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.alembic_version TO ordin_app;


--
-- Name: TABLE anchor_record; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.anchor_record TO ordin_app;


--
-- Name: SEQUENCE anchor_record_seq_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.anchor_record_seq_seq TO ordin_app;


--
-- Name: TABLE app_user; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.app_user TO ordin_app;


--
-- Name: TABLE audit_checkpoint; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.audit_checkpoint TO ordin_app;


--
-- Name: SEQUENCE audit_checkpoint_seq_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.audit_checkpoint_seq_seq TO ordin_app;


--
-- Name: TABLE audit_event; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.audit_event TO ordin_app;


--
-- Name: SEQUENCE audit_event_seq_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.audit_event_seq_seq TO ordin_app;


--
-- Name: TABLE auth_challenge; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.auth_challenge TO ordin_app;


--
-- Name: TABLE break_glass_access; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.break_glass_access TO ordin_app;


--
-- Name: TABLE case_assignment; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.case_assignment TO ordin_app;


--
-- Name: TABLE case_record; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.case_record TO ordin_app;


--
-- Name: TABLE case_transfer; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.case_transfer TO ordin_app;


--
-- Name: COLUMN case_transfer.state; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(state) ON TABLE public.case_transfer TO ordin_app;


--
-- Name: COLUMN case_transfer.decided_by; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(decided_by) ON TABLE public.case_transfer TO ordin_app;


--
-- Name: COLUMN case_transfer.decided_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(decided_at) ON TABLE public.case_transfer TO ordin_app;


--
-- Name: COLUMN case_transfer.remark; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(remark) ON TABLE public.case_transfer TO ordin_app;


--
-- Name: TABLE court_bundle; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.court_bundle TO ordin_app;


--
-- Name: COLUMN court_bundle.revoked_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(revoked_at) ON TABLE public.court_bundle TO ordin_app;


--
-- Name: COLUMN court_bundle.revoked_by; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(revoked_by) ON TABLE public.court_bundle TO ordin_app;


--
-- Name: TABLE court_bundle_version; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.court_bundle_version TO ordin_app;


--
-- Name: TABLE custody_item; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.custody_item TO ordin_app;


--
-- Name: COLUMN custody_item.register_no; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(register_no) ON TABLE public.custody_item TO ordin_app;


--
-- Name: TABLE custody_movement; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.custody_movement TO ordin_app;


--
-- Name: TABLE diary_entry; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.diary_entry TO ordin_app;


--
-- Name: TABLE diary_version; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.diary_version TO ordin_app;


--
-- Name: TABLE disposition; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.disposition TO ordin_app;


--
-- Name: TABLE document; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.document TO ordin_app;


--
-- Name: TABLE document_level_change; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.document_level_change TO ordin_app;


--
-- Name: TABLE document_review; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.document_review TO ordin_app;


--
-- Name: TABLE document_version; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.document_version TO ordin_app;


--
-- Name: TABLE export_record; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.export_record TO ordin_app;


--
-- Name: TABLE extracted_field; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.extracted_field TO ordin_app;


--
-- Name: TABLE identity_unmask; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_unmask TO ordin_app;


--
-- Name: TABLE jurisdiction; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.jurisdiction TO ordin_app;


--
-- Name: TABLE notice; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.notice TO ordin_app;


--
-- Name: COLUMN notice.seen_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(seen_at) ON TABLE public.notice TO ordin_app;


--
-- Name: COLUMN notice.seen_by; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(seen_by) ON TABLE public.notice TO ordin_app;


--
-- Name: COLUMN notice.emailed_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(emailed_at) ON TABLE public.notice TO ordin_app;


--
-- Name: TABLE ocr_text; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ocr_text TO ordin_app;


--
-- Name: TABLE ocr_training_build; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ocr_training_build TO ordin_app;


--
-- Name: COLUMN ocr_training_build.status; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(status) ON TABLE public.ocr_training_build TO ordin_app;


--
-- Name: COLUMN ocr_training_build.finished_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(finished_at) ON TABLE public.ocr_training_build TO ordin_app;


--
-- Name: COLUMN ocr_training_build.samples_added; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(samples_added) ON TABLE public.ocr_training_build TO ordin_app;


--
-- Name: COLUMN ocr_training_build.skipped; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(skipped) ON TABLE public.ocr_training_build TO ordin_app;


--
-- Name: COLUMN ocr_training_build.error_type; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(error_type) ON TABLE public.ocr_training_build TO ordin_app;


--
-- Name: TABLE ocr_training_sample; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ocr_training_sample TO ordin_app;


--
-- Name: COLUMN ocr_training_sample.purged_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(purged_at) ON TABLE public.ocr_training_sample TO ordin_app;


--
-- Name: TABLE ocr_word; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ocr_word TO ordin_app;


--
-- Name: SEQUENCE ocr_word_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.ocr_word_id_seq TO ordin_app;


--
-- Name: TABLE organization; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.organization TO ordin_app;


--
-- Name: TABLE party; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.party TO ordin_app;


--
-- Name: COLUMN party.withdrawn_by; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(withdrawn_by) ON TABLE public.party TO ordin_app;


--
-- Name: COLUMN party.withdrawn_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(withdrawn_at) ON TABLE public.party TO ordin_app;


--
-- Name: TABLE passkey_credential; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.passkey_credential TO ordin_app;


--
-- Name: TABLE password_reset; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.password_reset TO ordin_app;


--
-- Name: TABLE policy_decision; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.policy_decision TO ordin_app;


--
-- Name: SEQUENCE policy_decision_seq_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.policy_decision_seq_seq TO ordin_app;


--
-- Name: TABLE post; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.post TO ordin_app;


--
-- Name: TABLE processing_job; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.processing_job TO ordin_app;


--
-- Name: TABLE recovery_code; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.recovery_code TO ordin_app;


--
-- Name: TABLE redaction_manifest; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.redaction_manifest TO ordin_app;


--
-- Name: TABLE redaction_region; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.redaction_region TO ordin_app;


--
-- Name: SEQUENCE redaction_region_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.redaction_region_id_seq TO ordin_app;


--
-- Name: TABLE system_heartbeat; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.system_heartbeat TO ordin_app;


--
-- Name: TABLE upload_chunk; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.upload_chunk TO ordin_app;


--
-- Name: TABLE upload_session; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.upload_session TO ordin_app;


--
-- Name: COLUMN upload_session.filename; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(filename) ON TABLE public.upload_session TO ordin_app;


--
-- Name: COLUMN upload_session.status; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(status) ON TABLE public.upload_session TO ordin_app;


--
-- Name: COLUMN upload_session.content_sha256; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(content_sha256) ON TABLE public.upload_session TO ordin_app;


--
-- Name: COLUMN upload_session.finished_at; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(finished_at) ON TABLE public.upload_session TO ordin_app;


--
-- Name: COLUMN upload_session.refusal; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(refusal) ON TABLE public.upload_session TO ordin_app;


--
-- Name: COLUMN upload_session.version_id; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(version_id) ON TABLE public.upload_session TO ordin_app;


--
-- Name: COLUMN upload_session.duplicate; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(duplicate) ON TABLE public.upload_session TO ordin_app;


--
-- Name: TABLE version_progress; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.version_progress TO ordin_app;


--
-- Name: TABLE version_signature; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.version_signature TO ordin_app;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE ordin_owner IN SCHEMA public GRANT SELECT,USAGE ON SEQUENCES TO ordin_app;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE ordin_owner IN SCHEMA public GRANT SELECT,INSERT,DELETE,UPDATE ON TABLES TO ordin_app;


--
-- PostgreSQL database dump complete
--

\unrestrict 9Bp4Lr600G9YvW0gtdom1KZinXC301hFKSKBAfb9wTHTbuG9kg0MejCPVuaWed8

