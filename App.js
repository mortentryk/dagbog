import React, { useMemo, useRef, useState, useEffect } from "react";
import { SafeAreaView, View, Text, TextInput, TouchableOpacity, FlatList, ScrollView, StyleSheet } from "react-native";
import { Feather } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY_ENTRIES = "diary.entries.v1";
const STORAGE_KEY_RANGE = "diary.range.v1";
const STORAGE_KEY_CHAT_KEY = "chat.openai.key";
const STORAGE_KEY_CHAT_MODEL = "chat.openai.model";

// ----------------- Utils -----------------
const DAY_MS = 24 * 60 * 60 * 1000;
const toISODate = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${da}`;
};
const fromISODate = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
const addDays = (iso, n) => toISODate(new Date(fromISODate(iso).getTime() + n * DAY_MS));
const rangeDays = (startISO, endISO) => {
  const out = [];
  let cur = fromISODate(startISO);
  const end = fromISODate(endISO);
  while (cur <= end) { out.push(toISODate(cur)); cur = new Date(cur.getTime() + DAY_MS); }
  return out;
};

// ----------------- Context Builder (local) -----------------
function buildContextFromEntries(entriesObj, scopeDays = 30) {
  const now = Date.now();
  const since = new Date(now - scopeDays * DAY_MS);
  const entries = Object.values(entriesObj || {})
    .filter((e) => e && e.date && new Date(e.date) >= since)
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const nums = (arr, key) => arr.map((x) => Number(x?.[key])).filter((n) => Number.isFinite(n));
  const avg = (a) => (a.length ? +(a.reduce((s, v) => s + v, 0) / a.length).toFixed(2) : null);
  const moodAvg = avg(nums(entries, "mood"));
  const sleepAvg = avg(nums(entries, "sleep"));
  const last7 = entries.slice(-7), prev7 = entries.slice(-14, -7);
  const moodLast7 = avg(nums(last7, "mood"));
  const moodPrev7 = avg(nums(prev7, "mood"));
  const moodTrend = moodLast7 != null && moodPrev7 != null ? +(moodLast7 - moodPrev7).toFixed(2) : null;
  const tagCount = {};
  for (const e of entries) for (const t of e.tags || []) tagCount[t] = (tagCount[t] || 0) + 1;
  const topTags = Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => t);
  const highlights = entries.filter((e) => e.note?.trim()).slice(-8).map((e) => ({
    date: e.date,
    note: e.note.length > 180 ? e.note.slice(0, 177) + "…" : e.note,
  }));
  return { scope_days: scopeDays, stats: { mood_avg: moodAvg, sleep_avg_h: sleepAvg, mood_trend: moodTrend, top_tags: topTags }, highlights };
}

function chatAssistant(ctx, userText) {
  let intro = "Tak for at dele. ";
  if (ctx?.stats?.mood_avg != null) intro += `Dit gennemsnitlige humør er ${ctx.stats.mood_avg}. `;
  if (ctx?.stats?.mood_trend != null) intro += `Trend (7d vs 7d): ${ctx.stats.mood_trend >= 0 ? "+" : ""}${ctx.stats.mood_trend}. `;
  if (ctx?.stats?.sleep_avg_h != null) intro += `Søvn snit: ${ctx.stats.sleep_avg_h} t. `;
  intro += "Vil du fokusere på (A) en kort øvelse, (B) søvn i aften, eller (C) bekymringer omkring arbejde/familie?";
  return intro;
}

// ----------------- UI atoms -----------------
const Btn = ({ title, onPress, variant = "light", style }) => (
  <TouchableOpacity onPress={onPress} style={[styles.btn, variant === "dark" ? styles.btnDark : styles.btnLight, style]}>
    <Text style={[styles.btnText, variant === "dark" ? styles.btnTextDark : styles.btnTextLight]}>{title}</Text>
  </TouchableOpacity>
);

const Chip = ({ label, active, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
    <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
  </TouchableOpacity>
);

const RowInput = ({ value, onChangeText, placeholder, keyboardType = "default" }) => (
  <TextInput
    value={value ?? ""}
    onChangeText={onChangeText}
    placeholder={placeholder}
    keyboardType={keyboardType}
    style={styles.input}
    placeholderTextColor="#9aa"
  />
);

// ----------------- Screens -----------------
function JournalScreen({ entries, setEntries, startISO, endISO, setStartISO, setEndISO }) {
  const days = useMemo(() => rangeDays(startISO, endISO), [startISO, endISO]);

  const renderItem = ({ item: d, index }) => {
    const e = entries[d] || { date: d };
    return (
      <View style={[styles.row, index % 2 ? styles.rowAlt : null]}>
        <View style={styles.dateCell}>
          <View style={styles.pill}><Text style={styles.pillText}>{new Date(d).toLocaleDateString()}</Text></View>
          {entries[d] ? (
            <TouchableOpacity onPress={() => { const next = { ...entries }; delete next[d]; setEntries(next); }}>
              <Feather name="trash-2" size={16} color="#777" />
            </TouchableOpacity>
          ) : (
            <Text style={{ color: "#cbd5e1", fontSize: 12 }}>tom</Text>
          )}
        </View>
        <RowInput value={e.mood?.toString()} onChangeText={(t) => setEntries((prev) => ({ ...prev, [d]: { ...e, mood: toNum(t) } }))} placeholder="0–10" keyboardType="numeric" />
        <RowInput value={e.sleep?.toString()} onChangeText={(t) => setEntries((prev) => ({ ...prev, [d]: { ...e, sleep: toNum(t) } }))} placeholder="timer" keyboardType="numeric" />
        <RowInput value={e.energy?.toString()} onChangeText={(t) => setEntries((prev) => ({ ...prev, [d]: { ...e, energy: toNum(t) } }))} placeholder="0–10" keyboardType="numeric" />
        <RowInput value={e.focus?.toString()} onChangeText={(t) => setEntries((prev) => ({ ...prev, [d]: { ...e, focus: toNum(t) } }))} placeholder="0–10" keyboardType="numeric" />
        <RowInput value={(e.tags || []).join(", ")} onChangeText={(t) => setEntries((prev) => ({ ...prev, [d]: { ...e, tags: t.split(",").map((s) => s.trim()).filter(Boolean) } }))} placeholder="fx: arbejde, træning" />
        <TextInput value={e.note || ""} onChangeText={(t) => setEntries((prev) => ({ ...prev, [d]: { ...e, note: t } }))} placeholder="Skriv din note her…" multiline style={[styles.input, styles.note]} placeholderTextColor="#9aa" />
      </View>
    );
  };

  return (
    <View>
      {/* Toolbar */}
      <View style={styles.toolbarRow}>
        <Btn title="Sidste 180 dage" onPress={() => { setStartISO(toISODate(new Date(Date.now() - 180 * DAY_MS))); setEndISO(toISODate(new Date())); }} />
        <Btn title="Fra 2018 → i dag" onPress={() => { setStartISO("2018-01-01"); setEndISO(toISODate(new Date())); }} />
        <Btn title="Indlæs ældre (−180d)" onPress={() => { setStartISO(addDays(startISO, -180)); }} />
      </View>
      <View style={styles.toolbarRowRight}>
        <Btn title="← 7" onPress={() => { setStartISO(addDays(startISO, -7)); setEndISO(addDays(endISO, -7)); }} />
        <Btn title="7 →" onPress={() => { setStartISO(addDays(startISO, 7)); setEndISO(addDays(endISO, 7)); }} />
      </View>

      {/* Header */}
      <View style={styles.headerRow}>
        <Text style={[styles.hCell, { flex: 2 }]}>Dato</Text>
        <Text style={styles.hCell}>Humør</Text>
        <Text style={styles.hCell}>Søvn (t)</Text>
        <Text style={styles.hCell}>Energi</Text>
        <Text style={styles.hCell}>Fokus</Text>
        <Text style={[styles.hCell, { flex: 2 }]}>Tags</Text>
        <Text style={[styles.hCell, { flex: 4 }]}>Note</Text>
      </View>

      {/* List */}
      <FlatList
        data={days}
        renderItem={renderItem}
        keyExtractor={(d) => d}
        style={styles.list}
        contentContainerStyle={{ paddingBottom: 48 }}
        initialNumToRender={20}
        windowSize={10}
      />
    </View>
  );
}

function StatsScreen({ entries }) {
  const ctx = useMemo(() => buildContextFromEntries(entries, 30), [entries]);
  return (
    <View style={{ gap: 12 }}>
      <StatCard label="Humør snit (30d)" value={ctx.stats.mood_avg ?? "-"} />
      <StatCard label="Trend (7d-7d)" value={ctx.stats.mood_trend ?? "-"} />
      <StatCard label="Søvn snit (t)" value={ctx.stats.sleep_avg_h ?? "-"} />
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Top-tags</Text>
        <Text style={styles.cardValue}>{(ctx.stats.top_tags || []).join(", ") || "-"}</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Highlights</Text>
        {ctx.highlights.length ? (
          <View style={{ marginTop: 6 }}>
            {ctx.highlights.map((h, i) => (
              <View key={i} style={styles.highlight}>
                <Text style={styles.highlightDate}>{new Date(h.date).toLocaleDateString()}</Text>
                <Text style={styles.highlightText}>{h.note}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.muted}>Ingen noter i perioden.</Text>
        )}
      </View>
    </View>
  );
}

const StatCard = ({ label, value }) => (
  <View style={styles.card}>
    <Text style={styles.cardLabel}>{label}</Text>
    <Text style={styles.cardValue}>{String(value)}</Text>
  </View>
);

function ChatScreen({ entries }) {
  const [history, setHistory] = useState([
    { role: "assistant", content: "Hej! Hvad vil du gerne tale om i dag?" },
  ]);
  const [text, setText] = useState("");
  const [share, setShare] = useState(true);
  const [scope, setScope] = useState(30);

  // AI settings
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("gpt-4o-mini");
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [k, m] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY_CHAT_KEY),
          AsyncStorage.getItem(STORAGE_KEY_CHAT_MODEL),
        ]);
        if (k) setApiKey(k);
        if (m) setModel(m);
        if (!k) setShowSettings(true);
      } catch (e) {
        console.warn("Load chat settings failed", e);
      }
    })();
  }, []);

  const saveSettings = async () => {
    try {
      await Promise.all([
        AsyncStorage.setItem(STORAGE_KEY_CHAT_KEY, apiKey || ""),
        AsyncStorage.setItem(STORAGE_KEY_CHAT_MODEL, model || ""),
      ]);
      setShowSettings(false);
    } catch (e) {
      console.warn("Save chat settings failed", e);
    }
  };

  const ctx = useMemo(() => (share ? buildContextFromEntries(entries, scope) : null), [entries, share, scope]);
  const scrollRef = useRef(null);

const buildSystemPrompt = (ctx) => {
  const lines = [
    "Du er en støttende, evidensbaseret AI (MCT/CBT-stil).",
    "Brug konteksten hvis den findes. Stil ét spørgsmål ad gangen.",
    "Giv korte, praktiske øvelser. Normalisér. Ingen diagnoser/akutinstrukser."
  ];

  if (ctx) {
    const hl =
      (ctx.highlights || [])
        .map(h => `  • ${h.date}: ${h.note}`)
        .join("\n") || "  • (ingen)";

    lines.push(
      "",
      `KONTEXT (sidste ${ctx.scope_days} dage):`,
      `- Humør snit: ${ctx.stats.mood_avg ?? "-"}, trend: ${ctx.stats.mood_trend ?? "-"}`,
      `- Søvn snit: ${ctx.stats.sleep_avg_h ?? "-"} t`,
      `- Top-tags: ${(ctx.stats.top_tags || []).join(", ") || "-"}`,
      `- Highlights:\n${hl}`
    );
  }

  return lines.join("\n");
};
  const onSend = () => {
    const trimmed = (text || "").trim();
    if (!trimmed) return;
    const nextHistory = [...history, { role: "user", content: trimmed }];
    setHistory(nextHistory);
    setText("");
    const reply = chatAssistant(ctx, trimmed);
    setHistory([...nextHistory, { role: "assistant", content: reply }]);
    setTimeout(() => {
      if (scrollRef.current && scrollRef.current.scrollToEnd) {
        scrollRef.current.scrollToEnd({ animated: true });
      }
    }, 10);
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Chip label={share ? "Deler kontekst: til" : "Deler kontekst: fra"} active={share} onPress={() => setShare(!share)} />
        {[7, 30, 90].map((n) => (
          <Chip key={n} label={`${n}d`} active={scope === n} onPress={() => setScope(n)} />
        ))}
        <Chip label="Indstillinger" active={showSettings} onPress={() => setShowSettings(!showSettings)} />
      </View>

      {showSettings && (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Model</Text>
          <RowInput value={model} onChangeText={setModel} placeholder="gpt-4o-mini" />
          <Text style={[styles.cardLabel, { marginTop: 8 }]}>API nøgle (valgfri)</Text>
          <TextInput
            value={apiKey}
            onChangeText={setApiKey}
            placeholder="sk-..."
            style={styles.input}
            placeholderTextColor="#9aa"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            textContentType="none"
            autoComplete="off"
          />
          <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
            <Btn title="Gem" variant="dark" onPress={saveSettings} />
            <Btn title="Luk" onPress={() => setShowSettings(false)} />
          </View>
        </View>
      )}

      <View style={styles.chatBox}>
        <ScrollView ref={scrollRef} contentContainerStyle={{ padding: 12 }}>
          {history.map((m, i) => (
            <View key={i} style={[styles.bubbleWrap, m.role === "assistant" ? styles.left : styles.right]}>
              <View style={[styles.bubble, m.role === "assistant" ? styles.bA : styles.bU]}>
                <Text style={styles.bubbleMeta}>{m.role === "assistant" ? "AI" : "Dig"}</Text>
                <Text style={[styles.bubbleText, m.role === "assistant" ? { color: "#111" } : { color: "#fff" }]}>{m.content}</Text>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>

      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Skriv en besked…"
          style={[styles.input, { flex: 1 }]}
          placeholderTextColor="#9aa"
        />
        <Btn title="Send" variant="dark" onPress={onSend} />
      </View>

      <Text style={styles.miniRow}>Model: {model}{apiKey ? " • nøgle gemt" : ""}</Text>
    </View>
  );
}
// ----------------- Helpers -----------------
const toNum = (t) => {
  const n = Number(String(t).replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
};

// ----------------- Styles -----------------
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#f8fafc" },
  container: { flex: 1 },

  header: { flexDirection: "row", alignItems: "center", padding: 12, gap: 12 },
  logo: {
    width: 36, height: 36, borderRadius: 12,
    backgroundColor: "#fff", borderColor: "#e5e7eb", borderWidth: 1,
    alignItems: "center", justifyContent: "center"
  },
  h1: { fontSize: 20, fontWeight: "600", color: "#111827" },
  sub: { fontSize: 12, color: "#6b7280" },

  toolbarRow: { flexDirection: "row", gap: 8, marginBottom: 8, flexWrap: "wrap" },
  toolbarRowRight: { flexDirection: "row", gap: 8, marginBottom: 8 },

  btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1 },
  btnLight: { backgroundColor: "#fff", borderColor: "#e5e7eb" },
  btnDark: { backgroundColor: "#111827", borderColor: "#111827" },
  btnText: { fontSize: 13 },
  btnTextLight: { color: "#111827" },
  btnTextDark: { color: "#fff" },

  headerRow: {
    flexDirection: "row", backgroundColor: "#fff",
    borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 8, marginBottom: 6
  },
  hCell: { flex: 1, fontSize: 11, fontWeight: "600", color: "#6b7280" },

  list: { backgroundColor: "#fff", borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb" },

  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8 },
  rowAlt: { backgroundColor: "#f9fafb" },
  dateCell: { flex: 2, flexDirection: "row", alignItems: "center", gap: 8 },

  pill: {
    paddingHorizontal: 8, paddingVertical: 4,
    borderRadius: 999, backgroundColor: "#f1f5f9",
    borderWidth: 1, borderColor: "#e5e7eb"
  },
  pillText: { fontSize: 12, color: "#334155" },

  input: {
    flex: 1, borderWidth: 1, borderColor: "#e5e7eb",
    borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8,
    fontSize: 13, color: "#111827", backgroundColor: "#fff"
  },
  note: { flex: 4, minHeight: 38 },

  card: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 12, padding: 12 },
  cardLabel: { fontSize: 12, color: "#6b7280" },
  cardValue: { fontSize: 18, fontWeight: "600", color: "#111827", marginTop: 2 },
  muted: { color: "#6b7280", marginTop: 6 },

  highlight: { borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 10, padding: 8, marginBottom: 6, backgroundColor: "#f8fafc" },
  highlightDate: { fontSize: 11, color: "#6b7280" },
  highlightText: { fontSize: 13, color: "#111827" },

  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: "#e5e7eb", backgroundColor: "#fff" },
  chipActive: { backgroundColor: "#111827", borderColor: "#111827" },
  chipText: { fontSize: 12, color: "#111827" },
  chipTextActive: { color: "#fff" },

  chatBox: { backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 12, maxHeight: 380 },
  bubbleWrap: { marginVertical: 4, flexDirection: "row" },
  left: { justifyContent: "flex-start" },
  right: { justifyContent: "flex-end" },
  bubble: {
    maxWidth: "85%", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 1
  },
  bA: { backgroundColor: "#fff" },
  bU: { backgroundColor: "#111827" },
  bubbleMeta: { fontSize: 10, opacity: 0.6, color: "#111" },
  bubbleText: { marginTop: 2, fontSize: 14, color: "#111" },
  miniRow: { marginTop: 4, color: "#111827" }
});

export default function App() {
  const todayISO = toISODate(new Date());
  const [entries, setEntries] = useState({});
  const [startISO, setStartISO] = useState(toISODate(new Date(Date.now() - 30 * DAY_MS)));
  const [endISO, setEndISO] = useState(todayISO);
  const [tab, setTab] = useState("journal"); // 'journal' | 'stats' | 'chat'

  useEffect(() => {
    (async () => {
      try {
        const [rawEntries, rawRange] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY_ENTRIES),
          AsyncStorage.getItem(STORAGE_KEY_RANGE),
        ]);
        if (rawEntries) {
          try { setEntries(JSON.parse(rawEntries) || {}); } catch {}
        }
        if (rawRange) {
          try {
            const r = JSON.parse(rawRange);
            if (r?.startISO) setStartISO(r.startISO);
            if (r?.endISO) setEndISO(r.endISO);
          } catch {}
        }
      } catch (e) {
        console.warn("Load storage failed", e);
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await Promise.all([
          AsyncStorage.setItem(STORAGE_KEY_ENTRIES, JSON.stringify(entries || {})),
          AsyncStorage.setItem(STORAGE_KEY_RANGE, JSON.stringify({ startISO, endISO })),
        ]);
      } catch (e) {
        console.warn("Save storage failed", e);
      }
    })();
  }, [entries, startISO, endISO]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={{ padding: 12 }}>
        <View style={styles.header}>
          <View style={styles.logo}>
            <Feather name="book" size={16} color="#111827" />
          </View>
          <View>
            <Text style={styles.h1}>Dagbog</Text>
            <Text style={styles.sub}>{new Date(startISO).toLocaleDateString()} – {new Date(endISO).toLocaleDateString()}</Text>
          </View>
        </View>

        <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
          <Chip label="Journal" active={tab === "journal"} onPress={() => setTab("journal")} />
          <Chip label="Statistik" active={tab === "stats"} onPress={() => setTab("stats")} />
          <Chip label="Samtale" active={tab === "chat"} onPress={() => setTab("chat")} />
        </View>

        {tab === "journal" && (
          <JournalScreen
            entries={entries}
            setEntries={setEntries}
            startISO={startISO}
            endISO={endISO}
            setStartISO={setStartISO}
            setEndISO={setEndISO}
          />
        )}

        {tab === "stats" && (
          <StatsScreen entries={entries} />
        )}

        {tab === "chat" && (
          <View style={{ gap: 12 }}>
            <ChatScreen entries={entries} />
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}
