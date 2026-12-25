import { PrismaClient } from "@prisma/client";

declare global {
  var __prisma: Db | undefined;
}

/**
 * Job descriptions run to thousands of characters and only the detail view
 * shows them, so no query returns one unless it opts in with
 * `omit: { jobDescription: false }` or an explicit `select`.
 */
function createClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    omit: {
      application: { jobDescription: true },
      queuedJob: { jobDescription: true },
    },
  });
}

export type Db = ReturnType<typeof createClient>;

export const prisma = global.__prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  global.__prisma = prisma;
}
