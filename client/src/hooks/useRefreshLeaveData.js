import { useQueryClient } from "@tanstack/react-query";

// Leave and attendance feed into pay, so after any change everything that shows them is refetched.
const KEYS = ["leave-types", "leave-requests", "leave-balances", "leave-summary", "attendance", "payroll", "payroll-summary", "payroll-overview"];

export function useRefreshLeaveData() {
  const queryClient = useQueryClient();
  return () => KEYS.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
}
