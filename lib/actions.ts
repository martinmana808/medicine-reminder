import { z } from "zod";
import {
  checkMoment,
  claimAction,
  deleteDose,
  getSettings,
  markDoseTaken,
  releaseAction,
  snoozeDose,
  takeDoseFromReminder,
  takeMedicine,
  takeSlot,
  uncheckMoment,
  undoLastTake,
  unmarkDose,
} from "./repo";
import { readActionToken } from "./tokens";
import { fmtTime } from "./format";
import { t } from "./i18n";

/**
 * Every change to the dose log goes through one endpoint as an "action" with a
 * client-generated id. The phone saves actions locally first (offline queue)
 * and sends them when it can; replays are ignored.
 */
const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "invalid date");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const actionSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.string().min(8).max(64), kind: z.literal("take"), medicineId: z.number().int(), at: iso, timeEntered: z.boolean() }),
  z.object({ id: z.string().min(8).max(64), kind: z.literal("markDose"), doseId: z.number().int(), at: iso.nullable() }),
  z.object({ id: z.string().min(8).max(64), kind: z.literal("unmarkDose"), doseId: z.number().int() }),
  z.object({ id: z.string().min(8).max(64), kind: z.literal("deleteDose"), doseId: z.number().int() }),
  z.object({ id: z.string().min(8).max(64), kind: z.literal("undoLast"), medicineId: z.number().int() }),
  z.object({ id: z.string().min(8).max(64), kind: z.literal("snooze"), doseId: z.number().int() }),
  // Today's checklist: a specific timed dose, or a tick for a label moment on a day.
  z.object({ id: z.string().min(8).max(64), kind: z.literal("takeSlot"), medicineId: z.number().int(), slot: iso, at: iso }),
  z.object({ id: z.string().min(8).max(64), kind: z.literal("check"), medicineId: z.number().int(), momentId: z.number().int(), day, at: iso }),
  z.object({ id: z.string().min(8).max(64), kind: z.literal("uncheck"), medicineId: z.number().int(), momentId: z.number().int(), day }),
  // From a notification button: authorised by the signed token, not the session.
  z.object({ id: z.string().min(8).max(64), kind: z.literal("notifTake"), token: z.string(), at: iso }),
  z.object({ id: z.string().min(8).max(64), kind: z.literal("notifSnooze"), token: z.string() }),
]);
export type Action = z.infer<typeof actionSchema>;

export type ActionResult = {
  status: number;
  body: { ok: boolean; message?: string; replay?: boolean };
  /** Whose medicines these are, and what was newly taken (caregivers are told). */
  userId?: string;
  taken?: { medicineId: number; at: Date }[];
};

export async function applyAction(action: Action, sessionUserId: string | null): Promise<ActionResult> {
  let userId = sessionUserId;
  let claims: ReturnType<typeof readActionToken> = null;
  if (action.kind === "notifTake" || action.kind === "notifSnooze") {
    claims = readActionToken(action.token);
    if (!claims) return { status: 401, body: { ok: false } };
    userId = claims.u;
  }
  if (!userId) return { status: 401, body: { ok: false } };

  if (!(await claimAction(action.id, userId))) {
    return { status: 200, body: { ok: true, replay: true } };
  }
  try {
    const { language, timezone } = await getSettings(userId);
    let ok = true;
    let message: string | undefined;
    const taken: { medicineId: number; at: Date }[] = [];
    switch (action.kind) {
      case "notifTake": {
        const ids = claims!.ds ?? [claims!.d];
        let any = false;
        for (const doseId of ids) {
          const r = await takeDoseFromReminder(userId, doseId, new Date(action.at));
          if (r) any = true;
          if (r?.kind === "taken") taken.push({ medicineId: r.medicineId, at: new Date(action.at) });
        }
        ok = any;
        break;
      }
      case "takeSlot": {
        const r = await takeSlot(userId, action.medicineId, new Date(action.slot), new Date(action.at));
        if (r.kind === "taken") taken.push({ medicineId: action.medicineId, at: new Date(action.at) });
        if (r.kind === "not_found") ok = false;
        else if (r.kind === "already")
          message = t(language, "result.already", {
            time: fmtTime(r.takenAt ?? r.scheduledAt, timezone, language),
          });
        break;
      }
      case "check": {
        const r = await checkMoment(userId, action.medicineId, action.momentId, action.day, new Date(action.at));
        if (r === "taken") taken.push({ medicineId: action.medicineId, at: new Date(action.at) });
        ok = r !== "not_found";
        break;
      }
      case "uncheck":
        ok = await uncheckMoment(userId, action.medicineId, action.momentId, action.day);
        break;
      case "take": {
        const r = await takeMedicine(userId, action.medicineId, new Date(action.at), action.timeEntered);
        if (r.kind === "taken") taken.push({ medicineId: action.medicineId, at: r.takenAt });
        if (r.kind === "not_found") ok = false;
        else if (r.kind === "already")
          message = t(language, "result.already", {
            time: fmtTime(r.takenAt ?? r.scheduledAt, timezone, language),
          });
        else
          message = t(language, "result.taken", {
            time: fmtTime(r.scheduledAt, timezone, language),
          });
        break;
      }
      case "markDose":
        ok = await markDoseTaken(userId, action.doseId, action.at ? new Date(action.at) : null);
        break;
      case "unmarkDose":
        ok = await unmarkDose(userId, action.doseId);
        break;
      case "deleteDose":
        ok = await deleteDose(userId, action.doseId);
        break;
      case "undoLast":
        ok = await undoLastTake(userId, action.medicineId);
        message = t(language, ok ? "edit.undone" : "edit.nothing");
        ok = true;
        break;
      case "snooze":
        ok = await snoozeDose(userId, action.doseId, 10);
        break;
      case "notifSnooze": {
        let any = false;
        for (const doseId of claims!.ds ?? [claims!.d]) any = (await snoozeDose(userId, doseId, 10)) || any;
        ok = any;
        break;
      }
    }
    // A not-found target is final (e.g. the medicine was deleted): don't retry it.
    return { status: ok ? 200 : 404, body: { ok, message }, userId, taken };
  } catch (err) {
    await releaseAction(action.id);
    throw err;
  }
}
