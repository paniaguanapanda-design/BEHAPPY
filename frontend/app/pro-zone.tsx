import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Modal, PanResponder, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { useToast } from "@/src/toast";
import { queryClient } from "@/src/query-client";
import { makeStyles, useTheme, fonts } from "@/src/theme";
import { Button, Loading } from "@/src/ui";
import { DAY_LETTERS } from "@/src/proUi";
import { markSeen } from "@/src/seen";
import { useMyPosition } from "@/src/position";

const HAS_MAPS_KEY = Boolean(Constants.expoConfig?.extra?.hasMapsKey);
const Maps: typeof import("react-native-maps") | null =
  // The native map is not evaluated in web builds.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Platform.OS === "web" || !HAS_MAPS_KEY ? null : require("react-native-maps");
const MIN_KM = 1;
const MAX_KM = 30;
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

type ZoneEdits = {
  center: { lat: number; lng: number };
  radius: number;
  days: number[];
  from: string;
  to: string;
  urgent: boolean;
};

// Where the specialist works and when. The map point sets their province (only clients of that province see them);
// the radius is for nearby-diagnosis alerts, always inside the province.
export default function ProZone() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t, lang } = useI18n();
  const toast = useToast();
  const me = useMyPosition();
  const q = useQuery({ queryKey: ["pro-settings", lang], queryFn: () => api<any>(`/specialists/me/settings?lang=${lang}`) });
  const [edits, setEdits] = useState<Partial<ZoneEdits>>({});
  const storedCenter = q.data && q.data.zone.lat != null && q.data.zone.lng != null ? { lat: q.data.zone.lat, lng: q.data.zone.lng } : null;
  const center = edits.center ?? (q.data?.zone.set ? storedCenter : me.pos ?? storedCenter);
  const radius = edits.radius ?? Math.round(q.data?.zone.radius_km ?? 8);
  const days: number[] = edits.days ?? q.data?.schedule.days ?? [1, 2, 3, 4, 5, 6];
  const from = edits.from ?? q.data?.schedule.from ?? "08:00";
  const to = edits.to ?? q.data?.schedule.to ?? "19:00";
  const urgent = edits.urgent ?? q.data?.urgent ?? false;
  const [picker, setPicker] = useState<null | "from" | "to">(null);
  const [busy, setBusy] = useState(false);
  const [cityQ, setCityQ] = useState("");
  const [cityBusy, setCityBusy] = useState(false);
  const [cityLabel, setCityLabel] = useState<string | null>(null);
  // Any country: type a city to put the centre of the work area there (on the web there is no map to drag).
  const findCity = async () => {
    if (cityQ.trim().length < 2) return;
    setCityBusy(true);
    try {
      const res = await api<{ name: string; lat: number; lng: number; province?: { name?: string } }[]>(
        `/places/search?q=${encodeURIComponent(cityQ.trim())}`,
      );
      if (!res.length) return toast(t("prov_no_results"), "error");
      setEdits((e) => ({ ...e, center: { lat: res[0].lat, lng: res[0].lng } }));
      setCityLabel([res[0].name, res[0].province?.name].filter(Boolean).join(" · "));
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    } finally {
      setCityBusy(false);
    }
  };

  useEffect(() => {
    markSeen("pro_zone");
  }, []);

  const save = async () => {
    if (!center) return;
    if (!days.length) return toast(t("zone_pick_day"), "error");
    if (from >= to) return toast(t("zone_bad_hours"), "error");
    setBusy(true);
    try {
      await api("/specialists/me/zone", {
        method: "PUT",
        body: { lat: center.lat, lng: center.lng, radius_km: radius, days, from, to, urgent },
      });
      queryClient.invalidateQueries({ queryKey: ["pro-settings"] });
      queryClient.invalidateQueries({ queryKey: ["specialist-me"] });
      toast(t("saved"));
      router.back();
    } catch (e: any) {
      toast(e.message || t("error_generic"), "error");
    } finally {
      setBusy(false);
    }
  };

  if (q.isLoading || !center) return <Loading />;

  return (
    <View style={styles.root}>
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Pressable testID="zone-back" onPress={() => router.back()} style={styles.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>{t("zone_hours")}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.lbl}>{t("zone_where")}</Text>
        <View style={styles.map}>
          {Maps ? (
            <Maps.default
              style={StyleSheetAbs}
              initialRegion={{ latitude: center.lat, longitude: center.lng, latitudeDelta: 0.25, longitudeDelta: 0.25 }}
              onRegionChangeComplete={(r) => setEdits((prev) => ({ ...prev, center: { lat: r.latitude, lng: r.longitude } }))}
              toolbarEnabled={false}
            >
              <Maps.Circle
                center={{ latitude: center.lat, longitude: center.lng }}
                radius={radius * 1000}
                strokeColor={colors.brandPrimary}
                strokeWidth={2}
                fillColor="rgba(255,210,63,0.22)"
              />
            </Maps.default>
          ) : (
            <View style={[StyleSheetAbs, styles.mapFallback]}>
              <View style={[styles.circle, { width: 60 + radius * 4, height: 60 + radius * 4, borderRadius: 30 + radius * 2 }]} />
            </View>
          )}
          <View pointerEvents="none" style={styles.pinWrap}>
            <View style={styles.pin} />
          </View>
        </View>
        {Maps ? <Text style={styles.hint}>{t("zone_move_map")}</Text> : null}
        <View style={styles.citySearch}>
          <TextInput
            testID="zone-city-input"
            style={styles.cityInput}
            placeholder={t("prov_city_ph")}
            placeholderTextColor={colors.muted}
            value={cityQ}
            onChangeText={setCityQ}
            onSubmitEditing={findCity}
            returnKeyType="search"
          />
          <Pressable testID="zone-city-search" accessibilityLabel={t("prov_search")} onPress={findCity} style={styles.cityBtn} disabled={cityBusy}>
            {cityBusy ? <ActivityIndicator color={colors.onBrandPrimary} /> : <Ionicons name="search" size={20} color={colors.onBrandPrimary} />}
          </Pressable>
        </View>
        {cityLabel ? <Text style={styles.hint}>{t("prov_of").replace("{p}", cityLabel)}</Text> : null}

        <View style={styles.card} testID="zone-province">
          {q.data?.zone?.province ? (
            <>
              <Text style={styles.note}>{t("prov_work_in")}</Text>
              <Text style={styles.cardBold}>
                {q.data.zone.province.name} ({q.data.zone.province.code})
              </Text>
              <Text style={styles.note}>{t("prov_work_note")}</Text>
            </>
          ) : (
            <Text style={styles.note}>{t("prov_work_unset")}</Text>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.between}>
            <Text style={styles.cardText}>{t("zone_radius")}</Text>
            <Text style={styles.cardBold}>{radius} km</Text>
          </View>
          <Slider value={radius} onChange={(v) => setEdits((prev) => ({ ...prev, radius: v }))} />
          <Text style={styles.note}>{t("zone_radius_note")}</Text>
        </View>

        <Text style={styles.lbl}>{t("zone_days")}</Text>
        <View style={styles.days}>
          {(DAY_LETTERS[lang] || DAY_LETTERS.it).map((l, i) => {
            const d = i + 1;
            const on = days.includes(d);
            return (
              <Pressable
                key={d}
                testID={`zone-day-${d}`}
                onPress={() => setEdits((prev) => ({ ...prev, days: on ? days.filter((x) => x !== d) : [...days, d].sort() }))}
                style={[styles.day, on && styles.dayOn]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
              >
                <Text style={[styles.dayText, on && styles.dayTextOn]}>{l}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.lbl}>{t("zone_hours_label")}</Text>
        <View style={styles.hours}>
          <Pressable testID="zone-from" onPress={() => setPicker("from")} style={styles.hourBox}>
            <Text style={styles.hourSmall}>{t("from_time")}</Text>
            <Text style={styles.hourVal}>{from}</Text>
          </Pressable>
          <Pressable testID="zone-to" onPress={() => setPicker("to")} style={styles.hourBox}>
            <Text style={styles.hourSmall}>{t("to_time")}</Text>
            <Text style={styles.hourVal}>{to}</Text>
          </Pressable>
        </View>

        <View style={[styles.card, styles.urgentRow]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.urgentTitle}>{t("urgent_title")}</Text>
            <Text style={styles.note}>{t("urgent_sub")}</Text>
          </View>
          <Switch
            testID="zone-urgent"
            value={urgent}
            onValueChange={(v) => setEdits((prev) => ({ ...prev, urgent: v }))}
            trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }}
            thumbColor="#FFFFFF"
          />
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Button testID="zone-save" title={t("save")} onPress={save} loading={busy} />
      </View>

      <Modal visible={!!picker} transparent animationType="fade" onRequestClose={() => setPicker(null)}>
        <Pressable style={styles.backdrop} onPress={() => setPicker(null)}>
          <View style={styles.pickerCard}>
            <Text style={styles.pickerTitle}>{picker === "from" ? t("from_time") : t("to_time")}</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {(picker === "to" ? [...TIMES.slice(1), "24:00"] : TIMES).map((v) => {
                const on = (picker === "from" ? from : to) === v;
                return (
                  <Pressable
                    key={v}
                    onPress={() => {
                      setEdits((prev) => ({ ...prev, [picker === "from" ? "from" : "to"]: v }));
                      setPicker(null);
                    }}
                    style={[styles.timeRow, on && { backgroundColor: colors.brandSecondary }]}
                  >
                    <Text style={[styles.timeText, on && { color: colors.onBrandSecondary, fontWeight: "700" }]}>{v}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function Slider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const styles = useStyles();
  const [width, setWidth] = useState(1);
  const set = useCallback((x: number) => {
    const p = Math.min(1, Math.max(0, x / width));
    onChange(Math.round(MIN_KM + p * (MAX_KM - MIN_KM)));
  }, [onChange, width]);
  const pan = useMemo(
    () => PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => set(e.nativeEvent.locationX),
      onPanResponderMove: (e) => set(e.nativeEvent.locationX),
      onPanResponderTerminationRequest: () => false,
    }),
    [set],
  );
  const pct = ((value - MIN_KM) / (MAX_KM - MIN_KM)) * 100;
  return (
    <View
      {...pan.panHandlers}
      onLayout={(e) => {
        setWidth(e.nativeEvent.layout.width);
      }}
      style={styles.sliderHit}
      testID="zone-radius"
      accessibilityRole="adjustable"
      accessibilityValue={{ min: MIN_KM, max: MAX_KM, now: value, text: `${value} km` }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => onChange(Math.min(MAX_KM, Math.max(MIN_KM, value + (e.nativeEvent.actionName === "increment" ? 1 : -1))))}
    >
      <View pointerEvents="none" style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: `${pct}%` }]} />
    </View>
  );
}

const StyleSheetAbs = { position: "absolute" as const, top: 0, left: 0, right: 0, bottom: 0 };

const useStyles = makeStyles((c) => ({
  citySearch: { flexDirection: "row", gap: 8, marginTop: 10 },
  cityInput: { flex: 1, minHeight: 48, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary, paddingHorizontal: 14, fontSize: 15, color: c.onSurface },
  cityBtn: { width: 48, height: 48, borderRadius: 16, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  root: { flex: 1, backgroundColor: c.surface },
  top: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 4 },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 20, fontFamily: fonts.display, color: c.onSurface },
  body: { padding: 16, gap: 14, paddingBottom: 24 },
  lbl: { fontSize: 13, fontWeight: "700", color: c.onSurfaceTertiary, textTransform: "uppercase", letterSpacing: 0.4 },
  map: { height: 150, borderRadius: 16, overflow: "hidden", backgroundColor: c.surfaceTertiary },
  mapFallback: { backgroundColor: c.borderStrong, alignItems: "center", justifyContent: "center" },
  circle: { backgroundColor: "rgba(255,107,0,0.18)", borderWidth: 2, borderColor: c.brandPrimary },
  pinWrap: { ...StyleSheetAbs, alignItems: "center", justifyContent: "center" },
  pin: { width: 14, height: 14, borderRadius: 7, backgroundColor: c.brandPrimary, borderWidth: 3, borderColor: "#FFFFFF" },
  hint: { fontSize: 12, color: c.muted, marginTop: -8 },
  card: { backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, borderRadius: 18, padding: 14, gap: 12 },
  between: { flexDirection: "row", justifyContent: "space-between" },
  cardText: { fontSize: 15, color: c.onSurface },
  cardBold: { fontSize: 15, fontWeight: "700", color: c.onSurface },
  note: { fontSize: 13, color: c.muted, lineHeight: 18 },
  sliderHit: { height: 28, justifyContent: "center" },
  track: { height: 6, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" },
  fill: { height: 6, backgroundColor: c.brandPrimary },
  thumb: { position: "absolute", width: 22, height: 22, marginLeft: -11, borderRadius: 11, backgroundColor: "#FFFFFF", borderWidth: 2, borderColor: c.brandPrimary },
  days: { flexDirection: "row", gap: 6 },
  day: { flex: 1, height: 40, borderRadius: 10, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  dayOn: { backgroundColor: c.surfaceInverse, borderColor: c.surfaceInverse },
  dayText: { fontSize: 13, fontWeight: "700", color: c.onSurface },
  dayTextOn: { color: c.onSurfaceInverse },
  hours: { flexDirection: "row", gap: 10 },
  hourBox: { flex: 1, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  hourSmall: { fontSize: 12, color: c.muted },
  hourVal: { fontSize: 15, color: c.onSurface },
  urgentRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  urgentTitle: { fontSize: 15, fontWeight: "600", color: c.onSurface },
  footer: { paddingHorizontal: 16, paddingTop: 8 },
  backdrop: { flex: 1, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center", padding: 32 },
  pickerCard: { width: "100%", maxWidth: 320, backgroundColor: c.surfaceSecondary, borderRadius: 20, padding: 16, gap: 8 },
  pickerTitle: { fontSize: 18, fontFamily: fonts.display, color: c.onSurface },
  timeRow: { paddingVertical: 12, paddingHorizontal: 12, borderRadius: 10 },
  timeText: { fontSize: 16, color: c.onSurface },
}));
