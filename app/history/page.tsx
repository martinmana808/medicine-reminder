import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { requireUser } from "@/lib/session";
import { listChecks, listHistory, listMedicines, listMoments } from "@/lib/repo";
import { dayKey, fmtDay, fmtTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { momentName } from "@/lib/moments-shared";
import { runsOnDay } from "@/lib/today";
import { HistoryRow } from "@/components/HistoryRow";
import { HistoryCheckRow } from "@/components/HistoryCheckRow";
import { HistoryHint } from "@/components/HistoryHint";
import type { DoseWithMedicine } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "History" };

/** How far back label moments ("With lunch") are listed, ticked or not. */
const LABEL_DAYS = 14;

type LabelItem = {
  medicineId: number;
  medicineName: string;
  momentId: number;
  momentName: string;
  taken: boolean;
  takenTime: string | null;
};

export default async function HistoryPage() {
  const user = await requireUser();
  if (!user.onboarded) redirect("/welcome");
  const { language: lang, timezone: tz } = user;
  const now = new Date();
  const today = DateTime.fromJSDate(now).setZone(tz).startOf("day");
  const fromDay = today.minus({ days: LABEL_DAYS - 1 }).toFormat("yyyy-MM-dd");
  const todayKey = today.toFormat("yyyy-MM-dd");

  const [all, meds, moments, checks] = await Promise.all([
    listHistory(user.id, 300),
    listMedicines(user.id),
    listMoments(user.id),
    listChecks(user.id, fromDay, todayKey),
  ]);
  const doses = all.filter((d) => d.scheduledAt.getTime() <= now.getTime() || d.status === "taken");

  type Day = { key: string; label: string; items: DoseWithMedicine[]; labels: LabelItem[] };
  const days = new Map<string, Day>();
  const dayOf = (key: string, at: Date): Day => {
    let d = days.get(key);
    if (!d) {
      d = { key, label: fmtDay(at, tz, now, lang), items: [], labels: [] };
      days.set(key, d);
    }
    return d;
  };
  for (const d of doses) dayOf(dayKey(d.scheduledAt, tz), d.scheduledAt).items.push(d);

  // Label moments: a line per medicine and day, ticked or "not marked".
  const labelMoments = moments.filter((m) => m.label);
  for (let i = 0; i < LABEL_DAYS; i++) {
    const dt = today.minus({ days: i });
    const key = dt.toFormat("yyyy-MM-dd");
    for (const mo of labelMoments) {
      for (const med of meds) {
        if (med.type !== "daily" || !med.momentIds?.includes(mo.id)) continue;
        const check = checks.find((c) => c.medicineId === med.id && c.momentId === mo.id && c.day === key);
        if (!check && (key === todayKey || !runsOnDay(med, key, tz))) continue;
        const sameDay = check && dayKey(check.takenAt, tz) === key;
        dayOf(key, dt.toJSDate()).labels.push({
          medicineId: med.id,
          medicineName: med.name,
          momentId: mo.id,
          momentName: momentName(mo),
          taken: !!check,
          takenTime: check && sameDay ? fmtTime(check.takenAt, tz, lang) : null,
        });
      }
    }
  }
  const list = [...days.values()].sort((a, b) => (a.key < b.key ? 1 : -1));

  return (
    <div className="space-y-10">
      <h1 className="text-5xl font-black tracking-tighter">{t(lang, "history.title")}</h1>
      {list.length === 0 ? (
        <p className="text-lg text-ink/60">{t(lang, "history.empty")}</p>
      ) : (
        <>
          <HistoryHint text={t(lang, "history.hint")} />
          {list.map((day) => (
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
                {day.labels.map((l) => (
                  <HistoryCheckRow key={`${l.medicineId}-${l.momentId}`} {...l} day={day.key} lang={lang} />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
