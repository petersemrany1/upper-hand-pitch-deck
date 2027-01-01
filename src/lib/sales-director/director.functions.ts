import { createServerFn, createMiddleware } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { topics } from "./evidence";

const privateOnly = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ next, context }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { authorize } = await import("./review.server");
    await authorize(
      context.userId,
      getRequest().headers.get("authorization")?.slice(7) ?? "",
    );
    return next();
  });
const base = z.object({
  biz: z.enum(["hair", "legal"]),
  rep: z.enum(["Bec", "Nina", "Peter"]),
});
const one = base.extend({ callId: z.guid() });
const filter = base.extend({
  days: z.number().int().min(1).max(366),
  through: z.iso.date().optional(),
  yesterday: z.boolean().optional(),
  day: z.string().length(10).optional(),
  target: z.enum(["paid", "booked", "attended"]),
});
const note = one.extend({
  skill: z.enum(topics),
  action: z.enum([
    "approve",
    "reject",
    "correct",
    "coached",
    "applied",
    "missed",
    "no_opportunity",
    "unclear",
    "qualify",
    "exclude",
    "reset",
  ]),
  note: z.string().trim().max(1600),
});
const question = one.extend({
  topic: z.enum(topics).optional(),
  previousReplies: z.array(z.string().max(3500)).max(4).optional(),
  questions: z.array(z.string().trim().min(1).max(550)).min(1).max(5),
});

export const directorReport = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((v: unknown) => filter.omit({ rep: true }).parse(v))
  .handler(async ({ data }) =>
    (await import("./review.server")).teamReport(data),
  );
export const directorCall = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((v: unknown) => one.parse(v))
  .handler(async ({ data }) => (await import("./review.server")).detail(data));
export const directorAudio = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((v: unknown) => one.parse(v))
  .handler(async ({ data }) => (await import("./review.server")).audio(data));
export const directorNote = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((v: unknown) => note.parse(v))
  .handler(async ({ data }) =>
    (await import("./review.server")).remember(
      data,
      data.action,
      data.skill,
      data.note,
    ),
  );
export const directorCoach = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((v: unknown) => question.parse(v))
  .handler(async ({ data }) =>
    (await import("./coach.server")).coach(
      data,
      data.questions,
      data.topic,
      data.previousReplies,
    ),
  );

export const directorCompare = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((v: unknown) => filter.parse(v))
  .handler(async ({ data }) => (await import("./review.server")).compare(data));

export const directorExample = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((input: unknown) =>
    one.extend({ topic: z.enum(topics).optional() }).parse(input),
  )
  .handler(async ({ data }) =>
    (await import("./review.server")).paired(data, data.topic),
  );
export const directorLocate = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((input: unknown) => one.parse(input))
  .handler(async ({ data }) => (await import("./review.server")).locate(data));

export const directorDiagnose = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((input: unknown) =>
    one.extend({ biz: z.literal("hair") }).parse(input),
  )
  .handler(async ({ data }) =>
    (await import("./diagnosis.server")).diagnose(data.rep, data.callId),
  );

export const managerBoard = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .handler(async () =>
    (await import("../sales-manager/manager.server")).managerBoard(),
  );

export const refreshManagerBoard = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .handler(async () =>
    (await import("../sales-manager/manager.server")).refreshManagerBoard(),
  );

const managerSpan = z
  .object({ from: z.iso.date(), through: z.iso.date() })
  .strict();
export const dashboardCallRates = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((v: unknown) => managerSpan.parse(v))
  .handler(async ({ data }) =>
    (await import("../sales-manager/manager.server")).ownerCallRates(data),
  );

export const managerDates = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((v: unknown) => managerSpan.parse(v))
  .handler(async ({ data }) =>
    (await import("../sales-manager/manager.server")).managerDates(data),
  );
export const managerAttention = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .handler(async () =>
    (await import("../sales-manager/manager.server")).managerAttention(),
  );
export const managerAsk = createServerFn({ method: "POST" })
  .middleware([privateOnly])
  .validator((input: unknown) =>
    z
      .object({
        biz: z.enum(["hair", "legal"]),
        days: z.number().int().min(1).max(366),
        span: managerSpan.optional(),
        rep: z.string().trim().min(1).max(120).optional(),
        question: z.string().trim().min(1).max(1800),
        thread: z
          .array(
            z
              .object({
                text: z.string().max(1800),
                answer: z.string().max(3600),
                refs: z.array(z.guid()).max(6),
              })
              .strict(),
          )
          .max(6)
          .optional(),
        asOf: z.number().int().positive(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) =>
    (await import("../sales-manager/manager.server")).askManager(
      data.biz,
      data.days,
      data.question,
      data.asOf,
      data.span,
      data.rep,
      data.thread,
    ),
  );
