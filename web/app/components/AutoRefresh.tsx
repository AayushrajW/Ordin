"use client";

/**
 * Reloads the page's data every few seconds while something is still being worked on -
 * a document the worker has not finished reading - and stops on its own after a while
 * so a page left open does not poll for ever.
 */
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function AutoRefresh({ every = 4000, times = 30 }: { every?: number; times?: number }) {
  const router = useRouter();
  useEffect(() => {
    let left = times;
    const timer = window.setInterval(() => {
      left -= 1;
      if (left <= 0 || document.hidden) {
        if (left <= 0) window.clearInterval(timer);
        return;
      }
      router.refresh();
    }, every);
    return () => window.clearInterval(timer);
  }, [router, every, times]);
  return null;
}
