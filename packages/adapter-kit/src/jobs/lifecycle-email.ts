import { LifecycleEmailKind } from "@rakazo/contracts";
import { z } from "zod";

export const lifecycleEmailPayload = z.object({
  kind: LifecycleEmailKind,
  organizationId: z.string().min(1),
  userId: z.string().min(1),
  message: z.object({
    subject: z.string().min(1),
    text: z.string().min(1),
    html: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
  }),
});
