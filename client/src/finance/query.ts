import { useQuery } from "@tanstack/react-query";

export function useFinanceQuery<T>({ queryKey, enabled, isCurrent, read }: {
  queryKey: readonly unknown[]; enabled: boolean; isCurrent(): boolean; read(signal: AbortSignal): Promise<T>;
}) {
  return useQuery({
    queryKey, enabled,
    queryFn: async ({ signal }) => {
      if (!isCurrent() || signal.aborted) throw new Error("财务读取主体或年度已变化");
      const result = await read(signal);
      if (!isCurrent() || signal.aborted) throw new Error("财务读取主体或年度已变化");
      return result;
    },
    retry: false, gcTime: 0, staleTime: 0, placeholderData: undefined, refetchOnWindowFocus: false,
  });
}
