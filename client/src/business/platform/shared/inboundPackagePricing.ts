/** Read-only pool recovery contract returned inside profitBreakdown.packageRecovery. */
export type PackagePoolRecoveryDetail = {
  poolId: number;
  poolCode: string;
  packageTotalCost: string;
  orderLineSalesAmount: string;
  cumulativeCollectedBefore: string;
  orderCollectedForPool: string;
  cumulativeCollectedAfter: string;
  costAbsorbedByOrder: string;
  remainingToBreakEven: string;
  brokenEven: boolean;
  orderPackageMargin: string;
};
export type SalesOrderPackageRecoverySummary = {
  mode: "pure_package" | "mixed";
  regularSalesAmount: string;
  regularCostAmount: string | null;
  regularMarginAmount: string | null;
  packageSalesAmount: string;
  packageCollectedAmount: string;
  packageMarginAmount: string;
  pools: PackagePoolRecoveryDetail[];
};
