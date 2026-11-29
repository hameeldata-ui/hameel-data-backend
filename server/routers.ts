import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { adminRouter } from "./featureRouters/admin";
import { customerRouter } from "./featureRouters/customer";
import { paymentsRouter } from "./featureRouters/payments";
import { withdrawalsRouter } from "./featureRouters/withdrawals";
import { tiktokRouter } from "./featureRouters/tiktok";
import { eq } from "drizzle-orm";
import { parse as parseCookieHeader } from "cookie";
import { users } from "../drizzle/schema";
import { getDb } from "./db";
import { sdk } from "./_core/sdk";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      const db = await getDb();
      if (db) {
        let userId = ctx.user?.id;

        // Context authentication intentionally rejects a session whose
        // activeSessionId no longer matches. The signed, httpOnly cookie can
        // still safely identify the account for logout cleanup. Never accept
        // an account id supplied by the client for this operation.
        if (!userId) {
          const cookieHeader = typeof ctx.req.headers.cookie === "string" ? ctx.req.headers.cookie : "";
          const token = parseCookieHeader(cookieHeader)[COOKIE_NAME];
          const session = await sdk.verifySession(token);
          if (session?.openId && session.sessionId) {
            const [staleUser] = await db
              .select({ id: users.id })
              .from(users)
              .where(eq(users.openId, session.openId))
              .limit(1);
            userId = staleUser?.id;
          }
        }

        if (userId) {
          await db.update(users).set({ activeSessionId: null }).where(eq(users.id, userId));
        }
      }
      return { success: true } as const;
    }),
  }),
  customer: customerRouter,
  payments: paymentsRouter,
  withdrawals: withdrawalsRouter,
  admin: adminRouter,
  tiktok: tiktokRouter,
});

export type AppRouter = typeof appRouter;
