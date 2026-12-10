// BeHappy Pro para clientes (5,99 €/mes, 20 escaneos). Las pantallas ya estan hechas, pero se ocultan
// hasta que el cobro con Stripe este listo: EXPO_PUBLIC_PRO_PLAN=1 las enseña.
import type { User } from "@/src/auth";

export const PRO_PLAN_ENABLED = process.env.EXPO_PUBLIC_PRO_PLAN === "1";
export const isProClient = (u: User | null | undefined) => u?.plan === "pro";
