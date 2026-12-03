import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";

export type Plan = "monthly" | "yearly";
export type Membership = { active: boolean; plan: Plan | null; source: string | null; expires_at: string | null;
  /** Gratis hasta el primer trabajo confirmado o 3 clientes en el chat (expires_at es solo el tope). */
  waiting_first_client?: boolean; plans: Record<Plan, number> };

export const useMembership = (enabled = true) =>
  useQuery({ queryKey: ["membership"], queryFn: () => api<Membership>("/membership/me"), enabled });
