"use client";

import React, { useEffect, useState } from "react";
import { subscribeToRealtimeActivities, pushRealtimeActivity } from "../lib/firebase";
import { IconCheck, IconEye, IconLock, IconPen, IconPulse, IconRedact, IconUpload } from "./icons";
import { relative } from "./ui";

export interface ActivityItem {
  id?: string;
  seq?: number;
  action: string;
  object_type?: string;
  at?: string;
  timestamp?: number;
  actor: string | null;
  post?: string | null;
}

const ACTION_ICONS: Record<string, React.ReactNode> = {
  document_uploaded: <IconUpload className="h-3.5 w-3.5 text-signal-600" />,
  version_created: <IconRedact className="h-3.5 w-3.5 text-brass-600" />,
  document_viewed: <IconEye className="h-3.5 w-3.5 text-ink-500" />,
  field_verified: <IconCheck className="h-3.5 w-3.5 text-verified-600" />,
  field_entered: <IconPen className="h-3.5 w-3.5 text-brass-600" />,
  case_created: <IconCheck className="h-3.5 w-3.5 text-verified-600" />,
  disposal_recorded: <IconLock className="h-3.5 w-3.5 text-danger-600" />,
};

export default function RealtimeActivityFeed({
  caseId,
  initialActivities = [],
  title = "Real-time Chain of Custody",
  subtitle = "Cryptographically hash-chained event ledger",
}: {
  caseId: string;
  initialActivities?: ActivityItem[];
  title?: string;
  subtitle?: string;
}) {
  const [activities, setActivities] = useState<ActivityItem[]>(initialActivities);
  const [liveConnected, setLiveConnected] = useState(true);

  useEffect(() => {
    // Subscribe to Firebase Realtime Database
    const unsubscribe = subscribeToRealtimeActivities(caseId, (newEvents) => {
      if (newEvents && newEvents.length > 0) {
        setActivities((prev) => {
          const merged = [...newEvents, ...prev];
          // deduplicate
          const seen = new Set();
          return merged.filter((item) => {
            const key = `${item.action}_${item.actor}_${item.at || item.timestamp}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
        });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [caseId]);

  return (
    <div className="surface overflow-hidden">
      <div className="flex items-center justify-between border-b border-paper-200 bg-paper-50/70 px-4 py-3">
        <div>
          <h3 className="font-semibold text-ink-900 text-xs uppercase tracking-wider">{title}</h3>
          <p className="text-[0.6875rem] text-ink-500">{subtitle}</p>
        </div>
        <div className="flex items-center gap-1.5 text-[0.6875rem] text-verified-700 font-medium bg-verified-50 px-2 py-0.5 rounded-full border border-verified-200">
          <span className="h-2 w-2 rounded-full bg-verified-500 animate-pulse" />
          <span>Live sync</span>
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto divide-y divide-paper-200">
        {activities.length === 0 ? (
          <p className="p-4 text-xs text-ink-500">No chain of custody records yet.</p>
        ) : (
          activities.slice(0, 20).map((act, i) => {
            const actionText = act.action.replace(/_/g, " ");
            const timeDisplay = act.at ? relative(act.at) : act.timestamp ? relative(new Date(act.timestamp).toISOString()) : "just now";
            return (
              <div key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-paper-50 transition">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="grid h-6 w-6 place-items-center rounded bg-paper-100 ring-1 ring-paper-200 shrink-0">
                    {ACTION_ICONS[act.action] ?? <IconPulse className="h-3.5 w-3.5 text-ink-400" />}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-ink-900 capitalize text-[0.78rem]">
                      {actionText}
                    </p>
                    <p className="text-[0.6875rem] text-ink-500 truncate">
                      {act.actor || "System Authority"} {act.post ? `· ${act.post}` : ""}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[0.6875rem] text-ink-400">{timeDisplay}</span>
                  <span className="block text-[0.6rem] text-verified-600 font-mono">BSA § 63</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
