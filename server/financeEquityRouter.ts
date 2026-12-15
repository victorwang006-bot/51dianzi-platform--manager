import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { router as coreRouter, protectedProcedure } from "./_core/trpc";
import {
  financeEquityQuerySchema,
  financeEquityMutationSchema,
  financeEquityGrantSchema,
  financePayrollSourcesInputSchema,
} from "../shared/financeEquity";
import {
  createFinanceEquityService,
  type FinanceActorSession,
  type FinanceDatabaseProvider,
} from "./financeEquityService";

export interface FinanceEquityRouterDependencies {
  router: typeof coreRouter;
  procedure: typeof protectedProcedure;
  database: FinanceDatabaseProvider;
}
/** Authentication identity comes exclusively from verified ctx.adminAccount; never user/BFF/browser actor. */
function proof(ctx: {
  user?: { role: string } | null;
  adminAccount?: { id: number; sessionVersion: number } | null;
}): FinanceActorSession {
  const account = ctx.adminAccount;
  if (
    ctx.user?.role !== "admin" ||
    !account ||
    !Number.isSafeInteger(account.id) ||
    account.id <= 0 ||
    !Number.isSafeInteger(account.sessionVersion) ||
    account.sessionVersion < 0
  ) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "财务权益仅允许真实后台员工会话访问",
    });
  }
  return { adminUserId: account.id, sessionVersion: account.sessionVersion };
}
export function createFinanceEquityRouter({
  router,
  procedure,
  database,
}: FinanceEquityRouterDependencies) {
  const service = createFinanceEquityService(database);
  return router({
    meta: procedure
      .input(z.undefined())
      .query(({ ctx }) => service.meta(proof(ctx))),
    workspace: procedure
      .input(financeEquityQuerySchema)
      .query(({ ctx, input }) => service.workspace(proof(ctx), input.year)),
    payrollSources: procedure
      .input(financePayrollSourcesInputSchema)
      .query(({ ctx, input }) => service.payrollSources(proof(ctx), input)),
    mine: procedure
      .input(financeEquityQuerySchema)
      .query(({ ctx, input }) => service.mine(proof(ctx), input.year)),
    myPayroll: procedure
      .input(financeEquityQuerySchema)
      .query(({ ctx, input }) => service.myPayroll(proof(ctx), input.year)),
    mutate: procedure
      .input(financeEquityMutationSchema)
      .mutation(({ ctx, input }) => service.mutate(proof(ctx), input)),
    grant: procedure
      .input(financeEquityGrantSchema)
      .mutation(({ ctx, input }) => service.grant(proof(ctx), input)),
  });
}
export type FinanceEquityRouter = ReturnType<typeof createFinanceEquityRouter>;
