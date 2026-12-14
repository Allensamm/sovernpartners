"use client";
import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("sp-preference", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("sp-preference", notify);
  };
}
function preference() {
  try {
    return localStorage.getItem("sp_measurement") || "";
  } catch {
    return "";
  }
}
export default function VisitorActivity() {
  const path = usePathname();
  const visitor = useSyncExternalStore(subscribe, preference, () => "");
  useEffect(() => {
    if (!visitor || path.startsWith("/admin")) return;
    const role = new URLSearchParams(location.search).get("role");
    const detail =
      path === "/jobs" && role && /^\d+$/.test(role) ? "Role " + role : "";
    function record(kind: string, target = detail) {
      void fetch("/api/recruitment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "activity",
          visitor,
          kind,
          path,
          target,
        }),
        keepalive: true,
      }).catch(() => {});
    }
    function click(event: MouseEvent) {
      const el =
        event.target instanceof Element
          ? event.target.closest("a,button")
          : null;
      if (!el || el.hasAttribute("data-measurement")) return;
      if (el instanceof HTMLAnchorElement) {
        const job = new URL(el.href).searchParams.get("role");
        record(
          "click",
          el.origin === location.origin
            ? el.pathname + (job && /^\d+$/.test(job) ? " role " + job : "")
            : "External link",
        );
      } else
        record(
          "click",
          (el.getAttribute("aria-label") || el.textContent || "Button")
            .trim()
            .slice(0, 100) + (detail ? " · " + detail : ""),
        );
    }
    let left = false;
    const leave = () => {
      if (!left) {
        left = true;
        record("leave");
      }
    };
    const resume = (e: PageTransitionEvent) => {
      if (e.persisted) {
        left = false;
        record("view");
      }
    };
    record("view");
    document.addEventListener("click", click);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", resume);
    return () => {
      leave();
      document.removeEventListener("click", click);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", resume);
    };
  }, [visitor, path]);
  return (
    <button
      data-measurement=""
      aria-pressed={!!visitor}
      onClick={() => {
        try {
          const next = visitor ? "" : crypto.randomUUID();
          if (next) localStorage.setItem("sp_measurement", next);
          else localStorage.removeItem("sp_measurement");
          window.dispatchEvent(new Event("sp-preference"));
        } catch {}
      }}
    >
      Activity measurement: {visitor ? "on" : "off"}
    </button>
  );
}
