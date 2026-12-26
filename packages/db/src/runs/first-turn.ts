import type { Prisma } from "../database/client.js";

/**
 * Records a new bot's opening turn: the hidden prompt of a `created` run. A bot gets one, so
 * nothing is recorded once it has any run. It locks the thread row, which snapshot reads may
 * hold, so a transaction on an existing thread needs `THREAD_LOCK_TRANSACTION_OPTIONS`; one that
 * created the thread itself waits on no one. Wake the returned run after commit.
 */
export async function recordFirstTurn(
  tx: Prisma.TransactionClient,
  target: { spaceId: string; botId: string; threadId: string; userId: string; prompt: string },
): Promise<string | null> {
  const { prompt, ...owner } = target;
  await tx.$queryRaw`SELECT id FROM threads WHERE id = ${owner.threadId} FOR UPDATE`;
  if (await tx.run.findFirst({ where: { botId: owner.botId }, select: { id: true } })) return null;
  const task = await tx.task.create({ data: { ...owner, prompt, status: "queued" } });
  const run = await tx.run.create({
    data: { ...owner, taskId: task.id, status: "queued", trigger: "created" },
    select: { id: true },
  });
  return run.id;
}
