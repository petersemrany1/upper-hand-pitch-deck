import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  manageCrmCallAlerts,
  manageReplyAlerts,
} from "@/lib/crm-push/alerts.functions";

function iosNeedsInstall() {
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return (
    ios &&
    !window.matchMedia("(display-mode: standalone)").matches &&
    !(navigator as Navigator & { standalone?: boolean }).standalone
  );
}

function deviceKeys(subscription: PushSubscription) {
  const keys = subscription.toJSON().keys;
  if (!keys?.p256dh || !keys.auth)
    throw new Error(
      "This browser did not provide a notification subscription.",
    );
  return {
    endpoint: subscription.endpoint,
    p256dh: keys.p256dh,
    auth_key: keys.auth,
  };
}

function decodePublicKey(value: string) {
  return Uint8Array.from(
    atob(value.replace(/-/g, "+").replace(/_/g, "/")),
    (c) => c.charCodeAt(0),
  );
}

export function CrmCallAlerts() {
  return <DeviceAlerts />;
}

export function DeviceAlerts({ attendance = false }: { attendance?: boolean }) {
  const manage = useServerFn(
    attendance ? manageReplyAlerts : manageCrmCallAlerts,
  );
  const app = attendance ? "Attendance Manager" : "CRM";
  const alerts = attendance ? "reply alerts" : "CRM alerts";
  const [settings, setSettings] = useState<{
    enabled: boolean;
    key: string;
  } | null>(null);
  const [registration, setRegistration] =
    useState<ServiceWorkerRegistration | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const install = typeof window !== "undefined" && iosNeedsInstall();
  const supported =
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;

  useEffect(() => {
    if (!supported || install) return;
    let active = true;
    (async () => {
      setMessage("");
      setBlocked(Notification.permission === "denied");
      const reg = await navigator.serviceWorker.register(
        attendance ? "/attendance-sw.js" : "/crm-call-sw.js",
        {
          scope: attendance ? "/attendance-manager" : "/crm",
        },
      );
      // Settings is outside the CRM worker's scope, so wait on its registration.
      const worker = reg.installing ?? reg.waiting;
      if (!reg.active && worker) {
        await new Promise<void>((resolve, reject) => {
          const check = () => {
            if (worker.state !== "activated" && worker.state !== "redundant")
              return;
            worker.removeEventListener("statechange", check);
            if (worker.state === "activated") resolve();
            else reject(new Error("Alerts could not start."));
          };
          worker.addEventListener("statechange", check);
          check();
        });
      }
      const sub = await reg.pushManager.getSubscription();
      const status = await manage({
        data: { action: "status", endpoint: sub?.endpoint },
      });
      if (active) {
        setRegistration(reg);
        setSettings(status);
      }
    })().catch(() => {
      if (active)
        setMessage(
          "Could not load alerts. Check your connection and try again.",
        );
    });
    return () => {
      active = false;
    };
  }, [manage, supported, install, attempt, attendance]);

  async function change(enabled: boolean) {
    if (!registration || !settings || busy) return;
    setBusy(true);
    setMessage("");
    try {
      // iOS requires the permission request to start directly from the tap.
      if (enabled && (await Notification.requestPermission()) !== "granted") {
        setBlocked(Notification.permission === "denied");
        setMessage("Notification permission was not granted.");
        return;
      }
      let sub = await registration.pushManager.getSubscription();
      if (enabled && sub) {
        const existing = sub.options.applicationServerKey;
        if (
          existing &&
          new Uint8Array(existing).join() !==
            decodePublicKey(settings.key).join()
        ) {
          await sub.unsubscribe();
          sub = null;
        }
      }
      if (enabled && !sub)
        sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodePublicKey(settings.key),
        });
      if (sub) {
        await manage({
          data: { action: "change", enabled, ...deviceKeys(sub) },
        });
        if (!enabled) await sub.unsubscribe();
      }
      setSettings({ ...settings, enabled });
    } catch {
      setMessage("Could not change alerts. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    if (!registration || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const sub = await registration.pushManager.getSubscription();
      if (!sub) {
        setSettings((s) => s && { ...s, enabled: false });
        throw new Error();
      }
      await manage({ data: { action: "test", endpoint: sub.endpoint } });
      setMessage("Test accepted. Check this device for the notification.");
    } catch {
      setMessage(
        "Could not deliver the test. Turn alerts off and on, then try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label={attendance ? "Appointment reply alerts" : "CRM alerts"}
      className={
        attendance
          ? "at-device"
          : "mx-4 my-2 rounded-lg border bg-white p-3 text-sm md:mx-6"
      }
    >
      <h2 className="font-semibold">
        {attendance
          ? "Reply alerts on this device"
          : "CRM alerts on this device"}
      </h2>
      {install ? (
        <p>
          In Safari, tap Share, then Add to Home Screen. Open {app} from that
          icon and turn on {alerts}.
        </p>
      ) : !supported ? (
        <p>
          This browser does not support phone notifications. Open {app} in
          Safari on iPhone or Chrome on Android.
        </p>
      ) : (
        <>
          <p className="mt-1">
            {settings?.enabled
              ? attendance
                ? "On. Tap a reply alert to open the conversation."
                : "On. Tap a notification to open the CRM."
              : attendance
                ? "Get Hair and Legal replies even when the portal is closed. Names and messages stay private."
                : "Get alerts for incoming CRM calls and eligible clinic or firm replies."}
          </p>
          {blocked && (
            <p>
              Allow notifications for {app} in your device settings, then reopen
              it.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {settings && (
              <button
                type="button"
                className="min-h-11 rounded-md border px-3"
                disabled={busy || (!settings.enabled && blocked)}
                onClick={() => void change(!settings.enabled)}
              >
                {settings.enabled ? "Turn off " : "Turn on "}
                {alerts}
              </button>
            )}
            {settings?.enabled && (
              <button
                type="button"
                className="min-h-11 rounded-md border px-3"
                disabled={busy}
                onClick={() => void test()}
              >
                Send test alert
              </button>
            )}
            {!settings && message && (
              <button
                type="button"
                className="min-h-11 rounded-md border px-3"
                onClick={() => setAttempt((n) => n + 1)}
              >
                Try again
              </button>
            )}
          </div>
        </>
      )}
      <p role="status" className="mt-1 text-xs">
        {message || (supported && !install && !settings ? "Loading…" : "")}
      </p>
    </section>
  );
}
