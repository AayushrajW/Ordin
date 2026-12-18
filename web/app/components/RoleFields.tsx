"use client";

/**
 * Choosing a role for an account: the role, then only the places it can be held.
 *
 * The roles, what each may do and where each sits come from the API, which reads them
 * from the policy file that decides access - so this cannot describe a role the system
 * does not enforce.
 */
import { useState } from "react";

import type { AdminRole } from "../lib/api";

const caption = "mb-1.5 block font-mono text-[0.68rem] font-medium uppercase tracking-[0.12em] text-ink-500";

export default function RoleFields({ roles, clearance = 1, keepRank = false }: { roles: AdminRole[]; clearance?: number; keepRank?: boolean }) {
  const [kind, setKind] = useState("");
  const role = roles.find((r) => r.kind === kind);
  // Before a role is chosen - or with scripting off, where this is all there will be -
  // every place is offered, and the API refuses one the role does not sit at.
  const places = role?.places ?? [...new Map(roles.flatMap((r) => r.places).map((p) => [p.jurisdiction_id, p])).values()];
  const usable = !role || (role.places.length > 0 && role.organizations.length > 0);

  return (
    <>
      <label className="block">
        <span className={caption}>Role</span>
        <select name="kind" required value={kind} onChange={(e) => setKind(e.target.value)} className="field min-w-[14rem]">
          <option value="" disabled>Choose a role</option>
          {roles.map((r) => <option key={r.kind} value={r.kind}>{r.title}</option>)}
        </select>
      </label>
      <label className="block">
        <span className={caption}>Where</span>
        {/* Keyed by role, so a place left over from another role is never submitted. */}
        <select key={kind} name="jurisdiction_id" required disabled={!usable} className="field min-w-[12rem]">
          {places.map((p) => <option key={p.jurisdiction_id} value={p.jurisdiction_id}>{p.name}{p.parent ? ` - ${p.parent}` : ""} ({p.level})</option>)}
        </select>
      </label>
      {role && role.organizations.length > 1 && (
        <label className="block">
          <span className={caption}>Organization</span>
          <select name="organization_id" required className="field">
            {role.organizations.map((o) => <option key={o.organization_id} value={o.organization_id}>{o.name}</option>)}
          </select>
        </label>
      )}
      {role?.ranked && (
        <label className="block">
          <span className={caption}>Rank</span>
          {/* The ranks this post may carry (policies/capabilities), its default chosen. */}
          <select key={kind} name="rank" defaultValue={keepRank ? "" : role.default_rank ?? ""} className="field">
            {/* Changing someone's role or clearance keeps their rank unless one is chosen. */}
            {keepRank && <option value="">Keep current rank</option>}
            {(role.ranks ?? []).map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
          </select>
        </label>
      )}
      <label className="block">
        <span className={caption}>Clearance</span>
        <select name="clearance_level" defaultValue={String(clearance)} className="field">
          <option value="1">1 - ordinary</option>
          <option value="2">2 - elevated</option>
          <option value="3">3 - sealed records</option>
        </select>
      </label>
      {role && (
        <p className="w-full basis-full rounded-xl border border-ink-100 bg-ink-100/40 px-3.5 py-2.5 text-[0.8125rem] leading-relaxed text-ink-700" aria-live="polite">
          {role.about} {role.can_upload ? "Uploads documents." : "Does not upload."}
          {!usable && (
            <strong className="block text-danger-700">
              This role cannot be given yet: config/structure.yaml names no {role.organizations.length === 0 ? "organization" : "place"} for it.
            </strong>
          )}
          {role.administers && (
            <label className="mt-2 flex items-start gap-2 rounded-lg bg-caution-50 px-2.5 py-2 text-caution-800 ring-1 ring-inset ring-caution-200">
              <input type="checkbox" required className="mt-0.5" />
              This person will be able to place accounts and register cases within the area of this post. A
              second administrator must approve the placement before it takes effect.
            </label>
          )}
        </p>
      )}
    </>
  );
}
