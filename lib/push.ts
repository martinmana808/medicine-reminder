import webpush from "web-push";
import { query } from "./db";
import { subscriptionsFor } from "./repo";

let configured = false;

function configure() {
  if (configured) return;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT ?? "mailto:admin@example.com";
  if (!publicKey || !privateKey) {
    throw new Error("VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are not set");
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  /** Present on dose reminders: lets the notification buttons act without a session. */
  token?: string;
  doseId?: number;
  /** Same tag replaces the earlier notification (follow-ups don't pile up). */
  tag?: string;
  takenLabel?: string;
  snoozeLabel?: string;
}

/** Send to every device of one user, pruning subscriptions that are gone. */
export async function sendToUser(
  userId: string,
  payload: PushPayload,
): Promise<{ sent: number; removed: number }> {
  configure();
  const subs = await subscriptionsFor(userId);
  let sent = 0;
  let removed = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 60 * 4, urgency: "high" },
        );
        sent++;
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await query("delete from push_subscriptions where endpoint = $1", [s.endpoint]);
          removed++;
        } else {
          console.error("push send failed", statusCode, err);
        }
      }
    }),
  );
  return { sent, removed };
}
