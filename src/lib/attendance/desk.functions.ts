import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Context } from "./desk.server";

const booking = z.object({ business: z.enum(["hair", "legal"]), id: z.guid() });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const slot = z.object({ date: day, time: z.string().regex(/^\d{2}:\d{2}$/) });
/** Every endpoint starts here: no ticked page, no data. */
async function enter(context: unknown) {
  const c = context as Context;
  const { attendanceActor } = await import("./desk.server");
  return { c, actor: await attendanceActor(c) };
}
// Each one is written out in full: the build only moves a literal createServerFn call to the server.

export const getDesk = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { actor } = await enter(context);
  return (await import("./desk.server")).loadDesk(actor);
});
export const getResults = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/) })).handler(async ({ data, context }) => {
  await enter(context);
  return (await import("./desk.server")).loadResults(data.month);
});
export const getClient = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(booking).handler(async ({ data, context }) => {
  await enter(context);
  return (await import("./actions.server")).loadClient(data.business, data.id);
});
export const setPhoneConfidence = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(booking.extend({ date: day, time: z.string().min(1).max(20), green: z.boolean() }))
  .handler(async ({ data, context }) => {
    const { actor } = await enter(context);
    await (await import("./actions.server")).reviewPhone(actor, data);
    return { ok: true };
  });
export const beginCall = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(booking).handler(async ({ data, context }) => {
  const { actor } = await enter(context);
  return (await import("./actions.server")).startCall(actor, data.business, data.id);
});
export const saveCallResult = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(booking.extend({ result: z.enum(["confirmed", "no_answer", "voicemail", "callback", "wrong_number", "declined"]), byText: z.boolean().optional(), phoneGreen: z.object({ date: day, time: z.string().min(1).max(20) }).optional(), callbackAt: z.string().max(40).nullish(), note: z.string().max(1000).optional() }))
  .handler(async ({ data, context }) => {
    const { actor } = await enter(context);
    await (await import("./actions.server")).saveResult(actor, data);
    return { ok: true };
  });
export const textBooking = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(booking.extend({ body: z.string().trim().min(1).max(800) })).handler(async ({ data, context }) => {
  const { actor, c } = await enter(context);
  return (await import("./actions.server")).textClient(c, actor, data.business, data.id, data.body);
});
export const finishMove = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(booking).handler(async ({ data, context }) => {
  const { actor } = await enter(context);
  await (await import("./actions.server")).afterMove(actor, data.business, data.id);
  return { ok: true };
});
export const getLegalDays = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ id: z.guid(), from: day })).handler(async ({ data, context }) => {
  await enter(context);
  return (await import("./actions.server")).legalDays(data.id, data.from);
});
export const saveLegalTime = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(slot.extend({ id: z.guid(), rebook: z.boolean(), previousDate: day, previousTime: z.string().min(1).max(20) })).handler(async ({ data, context }) => {
  const { actor } = await enter(context);
  const a = await import("./actions.server");
  return data.rebook ? a.rebookLegal(actor, data.id, data.date, data.time) : a.moveLegal(actor, data.id, data.date, data.time, data.previousDate, data.previousTime);
});
export const saveHairRebook = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(slot.extend({ id: z.guid(), requestId: z.guid(), version: z.string().min(1).max(100), clinicEmail: z.string().max(320) })).handler(async ({ data, context }) => {
  const { actor, c } = await enter(context);
  return (await import("./actions.server")).rebookHair(c, actor, data);
});
export const getCancelPreview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(booking).handler(async ({ data, context }) => {
  await enter(context);
  return (await import("./actions.server")).previewCancel(data.business, data.id);
});
export const confirmCancel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(booking.extend({ date: day, time: z.string().min(1).max(20), reason: z.string().trim().max(500) })).handler(async ({ data, context }) => {
  const { actor, c } = await enter(context);
  return (await import("./actions.server")).cancelVisit(c, actor, data);
});
export const getRecording = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(booking.extend({ source: z.enum(["hair", "legal"]), callId: z.guid() })).handler(async ({ data, context }) => {
  await enter(context);
  return (await import("./actions.server")).loadRecording(data.business, data.id, data.source, data.callId);
});

export const readAttendanceReplies = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ ids: z.array(z.guid()).min(1).max(150) }))
  .handler(async ({ context, data }) => {
    const { actor } = await enter(context);
    const { db } = await import("./desk.server");
    const { error } = await db().from("attendance_reply_alerts")
      .update({ read_at: new Date().toISOString() }).eq("user_id", actor.userId)
      .in("id", data.ids).is("read_at", null);
    if (error) throw new Error("Could not mark the reply as read.");
    return true;
  });
