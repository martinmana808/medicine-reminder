import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { listHistory } from "@/lib/repo";
import { dayKey, fmtDay, fmtTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { HistoryRow } from "@/components/HistoryRow";
import { HistoryHint } from "@/components/HistoryHint";
import type { DoseWithMedicine } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "History" };

export default async function HistoryPage() {
  const user = await requireUser();
  if (!user.onboarded) redirect("/welcome");
  const { language: lang, timezone: tz } = user;
  const now = new Date();
  const doses = (await listHistory(user.id, 300)).filter((d) => d.scheduledAt.getTime() <= now.getTime() || d.status === "taken");

  const days: { key: string; label: string; items: DoseWithMedicine[] }[] = [];
  for (const d of doses) {
    const key = dayKey(d.scheduledAt, tz);
    let day = days.find((x) => x.key === key);
    if (!day) {
      day = { key, label: fmtDay(d.scheduledAt, tz, now, lang), items: [] };
      days.push(day);
    }
    day.items.push(d);
  }

  return (
    <div className="space-y-10">
      <h1 className="text-5xl font-black tracking-tighter">{t(lang, "history.title")}</h1>
      {days.length === 0 ? (
        <p className="text-ink/60">{t(lang, "history.empty")}</p>
      ) : (
        <>
          <HistoryHint text={t(lang, "history.hint")} />
          {days.map((day) => (
            <section key={day.key} className="space-y-1">
              <p className="label">{day.label}</p>
              <ul className="border-t-2 border-ink">
                {day.items.map((d) => (
                  <HistoryRow
                    key={d.id}
                    doseId={d.id}
                    medicineName={d.medicineName}
                    status={d.status}
                    dueTime={fmtTime(d.scheduledAt, tz, lang)}
                    dueIso={d.scheduledAt.toISOString()}
                    takenTime={d.takenAt ? fmtTime(d.takenAt, tz, lang) : null}
                    timeEntered={d.timeEntered}
                    lang={lang}
                  />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
