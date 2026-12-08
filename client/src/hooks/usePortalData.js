import { useQuery } from "@tanstack/react-query";
import api from "../services/api";
import { downloadRunPayslips } from "../lib/payslip";
import { runForPdf } from "../lib/portal";

// Data hooks for the employee portal. Every call goes to /api/me/*, which the server scopes to the signed-in employee.

export const usePayslips = () =>
  useQuery({ queryKey: ["me-payslips"], queryFn: async () => (await api.get("/me/payslips")).data.payslips });

export const useMyProfile = () => useQuery({ queryKey: ["me-profile"], queryFn: async () => (await api.get("/me")).data });

export const useMyBalances = (year = new Date().getUTCFullYear()) =>
  useQuery({ queryKey: ["me-leave-balances", year], queryFn: async () => (await api.get("/me/leave/balances", { params: { year } })).data });

export const useMyRequests = () =>
  useQuery({ queryKey: ["me-leave-requests"], queryFn: async () => (await api.get("/me/leave/requests")).data.requests });

// Downloads one payslip PDF from the server's stored snapshot of that (locked) month.
export const downloadMyPayslip = async (period) => {
  const { data } = await api.get(`/me/payslips/${period}`);
  await downloadRunPayslips({ run: runForPdf(data), lines: [data.line] });
};
