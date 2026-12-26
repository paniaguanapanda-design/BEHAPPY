// Arriba de «Mis casos»: los mensajes con expertos y los diagnosticos guardados.
import React from "react";
import { View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { RowLink } from "@/src/answerUi";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { isProClient, PRO_PLAN_ENABLED } from "@/src/proPlan";

type Conversation = { unread?: Record<string, number> };

/** Mensajes sin leer de los chats con expertos (los usa tambien la barra de abajo). */
export function useUnreadMessages(enabled = true): { chats: number; unread: number } {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["conversations"], queryFn: () => api<Conversation[]>("/conversations"), enabled: enabled && !!user, refetchInterval: 30000 });
  const list = q.data || [];
  return { chats: list.length, unread: list.reduce((n, c) => n + (c.unread?.[user?.user_id ?? ""] ?? 0), 0) };
}

export function CasesTop() {
  const router = useRouter();
  const { user } = useAuth();
  const { t } = useI18n();
  const { chats, unread } = useUnreadMessages();
  const free = PRO_PLAN_ENABLED && !isProClient(user);
  return (
    <View style={{ marginTop: 8 }}>
      {chats ? (
        <RowLink testID="cases-messages" icon="chatbubbles-outline" title={t("messages_title")} right={unread ? t("cs_new").replace("{n}", String(unread)) : undefined} onPress={() => router.push("/messages")} />
      ) : null}
      <RowLink testID="cases-history" icon={free ? "lock-closed-outline" : "time-outline"} title={t("pf_my_diag")} sub={t(free ? "cs_saved_free" : "cs_saved_pro")} onPress={() => router.push("/diagnoses" as Href)} />
    </View>
  );
}
