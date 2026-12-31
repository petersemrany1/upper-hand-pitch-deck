import { z } from "zod";
import type { Review } from "./delivery.server";
export const passRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("review"), leadId: z.string().uuid() }).strict(),
  z
    .object({
      action: z.literal("send"),
      leadId: z.string().uuid(),
      proof: z.string().regex(/^\d{13}\.[a-f0-9]{64}$/),
    })
    .strict(),
]);
export type PassAction = z.infer<typeof passRequest>;
export type PassResponse =
  | { state: "review"; draft: Review }
  | { state: "error"; error: string }
  | { state: "sent"; warning?: string };
