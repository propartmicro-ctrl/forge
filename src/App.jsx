import { useState, useEffect, useRef } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { createClient } from "@supabase/supabase-js";

// ─── SUPABASE CLIENT ─────────────────────────────────────────────────────────
const SUPABASE_URL = "https://kjlelqhbnyvlerlaxfko.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtqbGVscWhibnl2bGVybGF4ZmtvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE3NzM2MjMsImV4cCI6MjA5NzM0OTYyM30.wDDm8xmj9Mk-4M7xL7ps-7R_xrD-oSYCqk-vdJukgmc";
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ─── FONCTIONS D'ACCÈS AUX DONNÉES (Supabase) ───────────────────────────────
async function dbSignUp(email, password) { return supabase.auth.signUp({ email, password }); }
async function dbSignIn(email, password) { return supabase.auth.signInWithPassword({ email, password }); }
async function dbSignInWithGoogle() { return supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } }); }
async function dbSignOut() { return supabase.auth.signOut(); }

async function dbFetchProfile(userId) {
  const { data, error } = await supabase.from("profiles").select("*, one_rms(exercise_id, weight)").eq("id", userId).single();
  return { data, error };
}
async function dbUpdateProfile(userId, patch) { return supabase.from("profiles").update(patch).eq("id", userId); }
async function dbSetOneRM(userId, exerciseId, weight) {
  return supabase.from("one_rms").upsert({ user_id: userId, exercise_id: exerciseId, weight, updated_at: new Date().toISOString() }, { onConflict: "user_id,exercise_id" });
}

async function dbSaveSession(userId, session) {
  const [day, month, year] = session.date.split("/");
  const isoDate = `${year}-${month}-${day}`;
  const { data: sessionRow, error: sessionError } = await supabase.from("sessions").insert({ user_id: userId, name: session.name, session_date: isoDate }).select().single();
  if (sessionError) return { error: sessionError };

  for (let i = 0; i < session.exercises.length; i++) {
    const ex = session.exercises[i];
    const { data: exRow, error: exError } = await supabase.from("session_exercises").insert({ session_id: sessionRow.id, exercise_name: ex.name, position: i }).select().single();
    if (exError) return { error: exError };
    const setsPayload = ex.sets.map((s, k) => ({ session_exercise_id: exRow.id, set_order: k, weight: parseFloat(s.weight) || 0, reps: parseInt(s.reps) || 0, note: s.note || null }));
    const { error: setsError } = await supabase.from("session_sets").insert(setsPayload);
    if (setsError) return { error: setsError };
  }
  return { data: sessionRow, error: null };
}

async function dbFetchSessions(userId) {
  const { data, error } = await supabase
    .from("sessions")
    .select(`id, name, session_date, session_exercises ( id, exercise_name, position, session_sets ( weight, reps, note, set_order ) )`)
    .eq("user_id", userId)
    .order("session_date", { ascending: false });
  if (error) return { data: null, error };

  const formatted = data.map(s => {
    const [year, month, day] = s.session_date.split("-");
    return {
      name: s.name,
      date: `${day}/${month}/${year}`,
      exercises: [...s.session_exercises].sort((a, b) => a.position - b.position).map(ex => ({
        name: ex.exercise_name,
        sets: [...ex.session_sets].sort((a, b) => a.set_order - b.set_order).map(set => ({ weight: String(set.weight), reps: String(set.reps), note: set.note || "" })),
      })),
    };
  });
  return { data: formatted, error: null };
}

async function dbFetchUsage(userId) {
  const { data, error } = await supabase.from("usage_counters").select("*").eq("user_id", userId).single();
  return { data, error };
}
async function dbIncrementUsage(userId, field) {
  return supabase.rpc("increment_usage_counter", { p_user_id: userId, p_field: field });
}

// Migre les données localStorage existantes (mode invité) vers Supabase à la première connexion.
async function dbMigrateLocalData(userId) {
  try {
    const localSessions = JSON.parse(localStorage.getItem("forge_sessions") || "[]");
    const localProfile = JSON.parse(localStorage.getItem("forge_profile") || "null");
    if (localProfile) {
      await dbUpdateProfile(userId, { body_weight: localProfile.bodyWeight || null, level: localProfile.level || "débutant" });
      for (const [exId, weight] of Object.entries(localProfile.oneRMs || {})) {
        if (weight) await dbSetOneRM(userId, Number(exId), parseFloat(weight));
      }
    }
    for (const session of localSessions) await dbSaveSession(userId, session);
    localStorage.setItem("forge_migrated", "true");
    return { success: true, count: localSessions.length };
  } catch (error) {
    return { success: false, error };
  }
}

// ─── DESIGN TOKENS ───────────────────────────────────────────────────────────
const T = {
  bg: "#080810",
  surface: "#111118",
  surfaceUp: "#1A1A28",
  surfaceHigh: "#22223A",
  border: "#2A2A45",
  borderSoft: "#1E1E32",
  accent: "#E8FF47",
  accentGlow: "#E8FF4740",
  accentDim: "#A8B832",
  text: "#FFFFFF",
  textMuted: "#52526E",
  textSub: "#8888A8",
  red: "#FF4060",
  gold: "#FFD166",
  goldGlow: "#FFD16630",
};

// ─── FREEMIUM CONFIG ─────────────────────────────────────────────────────────
const FREE_LIMITS = { programs: 1, sessions: 3, chatMessages: 5 };
const PRO_PRICE = "9,99€/mois";

// ─── CSS ─────────────────────────────────────────────────────────────────────
const css = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;0,9..40,800;1,9..40,400&family=Inter:wght@300;400;500;600&family=JetBrains+Mono:wght@400;600&display=swap');

  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  :root {
    --accent: ${T.accent};
    --accent-glow: ${T.accentGlow};
    --surface: ${T.surface};
    --border: ${T.border};
  }

  body {
    background: ${T.bg};
    color: ${T.text};
    font-family: 'Inter', sans-serif;
    min-height: 100vh;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }

  .app { display: flex; flex-direction: column; min-height: 100vh; }

  /* ── SCROLLBAR ───────────────────────────────────── */
  ::-webkit-scrollbar { width: 4px; }
  ::-webkit-scrollbar-track { background: ${T.bg}; }
  ::-webkit-scrollbar-thumb { background: ${T.border}; border-radius: 2px; }
  ::-webkit-scrollbar-thumb:hover { background: ${T.textMuted}; }

  /* ── NAV ─────────────────────────────────────────── */
  .nav {
    background: ${T.bg}ee;
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
    border-bottom: 1px solid ${T.borderSoft};
    padding: 0 24px;
    display: flex;
    align-items: center;
    position: sticky;
    top: 0;
    z-index: 100;
    height: 56px;
  }
  .nav-logo {
    font-family: 'DM Sans', sans-serif;
    font-weight: 800;
    font-size: 20px;
    letter-spacing: 4px;
    color: ${T.accent};
    padding-right: 24px;
    border-right: 1px solid ${T.borderSoft};
    margin-right: 8px;
    text-shadow: 0 0 20px ${T.accentGlow};
  }
  .nav-btn {
    background: none;
    border: none;
    color: ${T.textMuted};
    font-family: 'Inter', sans-serif;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    padding: 18px 14px;
    cursor: pointer;
    transition: color .2s;
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
    white-space: nowrap;
  }
  .nav-btn:hover { color: ${T.textSub}; }
  .nav-btn.active { color: ${T.accent}; border-bottom-color: ${T.accent}; }
  .nav-spacer { flex: 1; }
  .nav-plan { display: flex; align-items: center; gap: 8px; }

  /* ── MAIN ────────────────────────────────────────── */
  .main { flex: 1; padding: 32px 24px; max-width: 1140px; margin: 0 auto; width: 100%; }

  /* ── CARDS ───────────────────────────────────────── */
  .card {
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    border-radius: 16px;
    padding: 24px;
    transition: border-color .2s;
  }
  .card:hover { border-color: ${T.border}; }
  .card-sm {
    background: ${T.surfaceUp};
    border: 1px solid ${T.borderSoft};
    border-radius: 12px;
    padding: 16px;
  }

  /* ── EXERCISE CARDS ──────────────────────────────── */
  .ex-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }
  .ex-card {
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    border-radius: 14px;
    padding: 20px;
    cursor: pointer;
    transition: border-color .25s, transform .2s, box-shadow .25s;
    position: relative;
    overflow: hidden;
  }
  .ex-card::before {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(135deg, ${T.accentGlow} 0%, transparent 60%);
    opacity: 0;
    transition: opacity .25s;
  }
  .ex-card:hover { border-color: ${T.accent}60; transform: translateY(-3px); box-shadow: 0 8px 32px ${T.accentGlow}; }
  .ex-card:hover::before { opacity: 1; }
  .ex-card.selected { border-color: ${T.accent}; box-shadow: 0 0 0 1px ${T.accent}40, 0 8px 32px ${T.accentGlow}; }
  .ex-card.selected::before { opacity: 1; }

  .ex-tag {
    display: inline-flex;
    align-items: center;
    background: ${T.surfaceUp};
    color: ${T.textMuted};
    font-size: 10px;
    font-weight: 600;
    letter-spacing: .8px;
    text-transform: uppercase;
    padding: 3px 10px;
    border-radius: 20px;
    margin: 2px;
    border: 1px solid ${T.borderSoft};
  }
  .ex-tag.muscle { background: ${T.accentGlow}; color: ${T.accent}; border-color: ${T.accent}30; }

  /* ── FILTERS ─────────────────────────────────────── */
  .filters { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 20px; }
  .filter-btn {
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    color: ${T.textMuted};
    font-size: 11px;
    font-weight: 600;
    letter-spacing: .8px;
    text-transform: uppercase;
    padding: 7px 16px;
    border-radius: 24px;
    cursor: pointer;
    transition: all .2s;
  }
  .filter-btn:hover { border-color: ${T.border}; color: ${T.textSub}; }
  .filter-btn.active { background: ${T.accent}; border-color: ${T.accent}; color: #000; }

  /* ── INPUTS ──────────────────────────────────────── */
  .search-input {
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    color: ${T.text};
    font-size: 14px;
    font-family: 'Inter', sans-serif;
    padding: 12px 18px;
    border-radius: 12px;
    width: 100%;
    margin-bottom: 20px;
    outline: none;
    transition: border-color .2s, box-shadow .2s;
  }
  .search-input:focus { border-color: ${T.accent}60; box-shadow: 0 0 0 3px ${T.accentGlow}; }
  .search-input::placeholder { color: ${T.textMuted}; }

  .prog-label { font-size: 10px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: ${T.textMuted}; margin-bottom: 8px; display: block; }
  .prog-select, .prog-textarea {
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    color: ${T.text};
    font-size: 14px;
    font-family: 'Inter', sans-serif;
    padding: 12px 16px;
    border-radius: 12px;
    width: 100%;
    outline: none;
    transition: border-color .2s, box-shadow .2s;
    appearance: none;
  }
  .prog-select:focus, .prog-textarea:focus { border-color: ${T.accent}60; box-shadow: 0 0 0 3px ${T.accentGlow}; }
  .prog-textarea { resize: vertical; min-height: 80px; }
  .prog-row { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .prog-form { display: grid; gap: 20px; }

  .mini-input {
    background: ${T.bg};
    border: 1px solid ${T.borderSoft};
    color: ${T.text};
    font-size: 13px;
    font-family: 'JetBrains Mono', monospace;
    padding: 7px 8px;
    border-radius: 8px;
    width: 100%;
    text-align: center;
    outline: none;
    transition: border-color .2s;
  }
  .mini-input:focus { border-color: ${T.accent}60; }

  /* ── BUTTONS ─────────────────────────────────────── */
  .btn {
    border: none;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 700;
    font-family: 'Inter', sans-serif;
    letter-spacing: .5px;
    padding: 12px 24px;
    cursor: pointer;
    transition: all .15s;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }
  .btn:active { transform: scale(.97); }
  .btn-primary {
    background: ${T.accent};
    color: #000;
    box-shadow: 0 0 20px ${T.accentGlow};
  }
  .btn-primary:hover { background: #f0ff6a; box-shadow: 0 0 30px ${T.accent}60; }
  .btn-primary:disabled { opacity: .35; cursor: not-allowed; box-shadow: none; transform: none; }
  .btn-ghost {
    background: transparent;
    color: ${T.textMuted};
    border: 1px solid ${T.borderSoft};
  }
  .btn-ghost:hover { border-color: ${T.border}; color: ${T.text}; }
  .btn-pro {
    background: linear-gradient(135deg, #FFD166, #FF9A3C);
    color: #000;
    font-weight: 800;
    box-shadow: 0 4px 20px ${T.goldGlow};
  }
  .btn-pro:hover { filter: brightness(1.08); box-shadow: 0 4px 28px #FFD16650; }
  .btn-pro:disabled { opacity: .5; cursor: not-allowed; }

  /* ── AI OUTPUT ───────────────────────────────────── */
  .ai-output {
    background: #0A1A0A;
    border: 1px solid ${T.accent}30;
    border-radius: 14px;
    padding: 24px;
    margin-top: 20px;
    white-space: pre-wrap;
    font-size: 14px;
    line-height: 1.8;
    color: #C0E890;
    font-family: 'Inter', sans-serif;
    box-shadow: inset 0 0 40px ${T.accentGlow};
  }
  .dot-pulse { display: flex; gap: 5px; align-items: center; }
  .dot-pulse span {
    width: 6px; height: 6px;
    background: ${T.accent};
    border-radius: 50%;
    animation: pulse 1.4s ease-in-out infinite;
    box-shadow: 0 0 6px ${T.accent};
  }
  .dot-pulse span:nth-child(2) { animation-delay: .2s; }
  .dot-pulse span:nth-child(3) { animation-delay: .4s; }
  @keyframes pulse { 0%,80%,100%{opacity:.15;transform:scale(.8)} 40%{opacity:1;transform:scale(1)} }

  /* ── TRACKER ─────────────────────────────────────── */
  .session-list { display: flex; flex-direction: column; gap: 14px; }
  .session-card {
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    border-radius: 14px;
    padding: 20px;
    transition: border-color .2s;
  }
  .session-card:hover { border-color: ${T.border}; }
  .session-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
  .session-date { font-size: 11px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase; color: ${T.textMuted}; }
  .session-title { font-size: 18px; font-weight: 700; margin-top: 2px; }
  .stat-chip {
    background: ${T.surfaceUp};
    border: 1px solid ${T.borderSoft};
    border-radius: 8px;
    padding: 6px 14px;
    font-size: 12px;
    color: ${T.textMuted};
    font-weight: 500;
  }
  .stat-chip span { color: ${T.accent}; font-weight: 700; font-family: 'JetBrains Mono', monospace; }

  /* ── SECTION TITLES ──────────────────────────────── */
  .section-title {
    font-family: 'DM Sans', sans-serif;
    font-weight: 800;
    font-size: 32px;
    letter-spacing: -0.5px;
    margin-bottom: 6px;
    line-height: 1.1;
  }
  .section-sub { color: ${T.textMuted}; font-size: 14px; margin-bottom: 28px; line-height: 1.5; }

  /* ── MODALS ──────────────────────────────────────── */
  .modal-bg {
    position: fixed; inset: 0;
    background: #000000cc;
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    z-index: 200;
    display: flex; align-items: center; justify-content: center; padding: 20px;
    animation: fadeIn .2s ease-out;
  }
  @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
  .modal {
    background: ${T.surface};
    border: 1px solid ${T.border};
    border-radius: 20px;
    padding: 28px;
    max-width: 520px;
    width: 100%;
    max-height: 88vh;
    overflow-y: auto;
    animation: slideUp .25s ease-out;
  }
  @keyframes slideUp { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
  .modal-title {
    font-family: 'DM Sans', sans-serif;
    font-weight: 800;
    font-size: 22px;
    margin-bottom: 20px;
  }

  /* ── BADGES ──────────────────────────────────────── */
  .badge {
    display: inline-flex; align-items: center; gap: 4px;
    font-size: 10px; font-weight: 700; letter-spacing: .8px; text-transform: uppercase;
    padding: 4px 10px; border-radius: 20px;
  }
  .badge-green { background: #0A2010; color: #3DFF80; border: 1px solid #3DFF8030; }
  .badge-orange { background: #201508; color: #FF9A3C; border: 1px solid #FF9A3C30; }
  .badge-red { background: #200810; color: ${T.red}; border: 1px solid ${T.red}30; }
  .badge-pro { background: linear-gradient(135deg, #3d2a00, #2a1a00); color: ${T.gold}; border: 1px solid ${T.gold}40; }

  /* ── LIMIT BARS ──────────────────────────────────── */
  .limit-bar { background: ${T.surfaceHigh}; border-radius: 4px; height: 3px; width: 100%; margin-top: 8px; overflow: hidden; }
  .limit-fill { border-radius: 4px; height: 100%; transition: width .6s cubic-bezier(.4,0,.2,1); }
  .limit-fill.ok { background: ${T.accent}; box-shadow: 0 0 6px ${T.accentGlow}; }
  .limit-fill.warn { background: #FF9A3C; }
  .limit-fill.full { background: ${T.red}; }

  /* ── PAYWALL ─────────────────────────────────────── */
  .paywall {
    background: linear-gradient(135deg, ${T.surface}, #1A1500);
    border: 1px solid ${T.gold}30;
    border-radius: 20px;
    padding: 40px 28px;
    text-align: center;
    margin-top: 20px;
  }
  .paywall-icon { font-size: 40px; margin-bottom: 14px; }
  .paywall-title { font-family: 'DM Sans', sans-serif; font-weight: 800; font-size: 26px; color: ${T.gold}; margin-bottom: 8px; }
  .paywall-sub { color: ${T.textMuted}; font-size: 14px; margin-bottom: 28px; line-height: 1.6; }

  /* ── PRICING ─────────────────────────────────────── */
  .pricing-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 28px; }
  .pricing-card { border: 1px solid ${T.borderSoft}; border-radius: 16px; padding: 24px; position: relative; background: ${T.surface}; transition: border-color .2s; }
  .pricing-card:hover { border-color: ${T.border}; }
  .pricing-card.pro { border-color: ${T.gold}50; background: linear-gradient(135deg, #1A1500, ${T.surface}); }
  .pricing-popular {
    position: absolute; top: -12px; left: 50%; transform: translateX(-50%);
    background: linear-gradient(90deg, #FFD166, #FF9A3C);
    color: #000; font-size: 9px; font-weight: 800; letter-spacing: 1px;
    text-transform: uppercase; padding: 4px 14px; border-radius: 20px; white-space: nowrap;
  }
  .pricing-name { font-family: 'DM Sans', sans-serif; font-weight: 800; font-size: 20px; margin-bottom: 6px; }
  .pricing-price { font-size: 32px; font-weight: 800; color: ${T.accent}; font-family: 'DM Sans', sans-serif; margin-bottom: 2px; }
  .pricing-price.gold { color: ${T.gold}; }
  .pricing-period { font-size: 11px; color: ${T.textMuted}; margin-bottom: 20px; }
  .pricing-feature { font-size: 13px; color: ${T.textMuted}; padding: 5px 0; display: flex; gap: 8px; border-bottom: 1px solid ${T.borderSoft}; }
  .pricing-feature:last-child { border-bottom: none; }
  .pricing-feature.on { color: ${T.text}; }

  /* ── USAGE BANNER ────────────────────────────────── */
  .usage-banner {
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    border-radius: 14px;
    padding: 16px 20px;
    display: flex; align-items: center; gap: 20px;
    margin-bottom: 28px;
    flex-wrap: wrap;
  }
  .usage-item { display: flex; flex-direction: column; gap: 4px; min-width: 120px; }
  .usage-label { font-size: 10px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: ${T.textMuted}; }
  .usage-val { font-size: 14px; font-weight: 700; font-family: 'JetBrains Mono', monospace; }

  /* ── CHAT ────────────────────────────────────────── */
  .chat-box {
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    border-radius: 14px;
    height: 360px; overflow-y: auto;
    padding: 20px;
    display: flex; flex-direction: column; gap: 14px;
  }
  .msg {
    max-width: 78%;
    padding: 12px 16px;
    border-radius: 14px;
    font-size: 14px;
    line-height: 1.6;
    animation: msgIn .2s ease-out;
  }
  @keyframes msgIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
  .msg-user { background: ${T.accent}; color: #000; font-weight: 500; align-self: flex-end; border-bottom-right-radius: 4px; }
  .msg-ai { background: ${T.surfaceUp}; border: 1px solid ${T.borderSoft}; align-self: flex-start; border-bottom-left-radius: 4px; }
  .chat-input-row { display: flex; gap: 10px; margin-top: 14px; }
  .chat-input {
    flex: 1;
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    color: ${T.text};
    font-size: 14px;
    font-family: 'Inter', sans-serif;
    padding: 12px 18px;
    border-radius: 12px;
    outline: none;
    transition: border-color .2s, box-shadow .2s;
  }
  .chat-input:focus { border-color: ${T.accent}60; box-shadow: 0 0 0 3px ${T.accentGlow}; }

  /* ── STREAK & GAMIFICATION ───────────────────────── */
  .streak-hero {
    background: linear-gradient(135deg, #1A1200, ${T.surface});
    border: 1px solid ${T.gold}30;
    border-radius: 20px;
    padding: 28px;
    display: flex; align-items: center; gap: 28px;
    margin-bottom: 24px;
    flex-wrap: wrap;
    position: relative;
    overflow: hidden;
  }
  .streak-hero::before {
    content: '';
    position: absolute;
    top: -40px; right: -40px;
    width: 180px; height: 180px;
    background: radial-gradient(circle, ${T.goldGlow} 0%, transparent 70%);
    pointer-events: none;
  }
  .streak-flame { font-size: 52px; line-height: 1; animation: flicker 2s ease-in-out infinite; }
  @keyframes flicker { 0%,100%{transform:scale(1) rotate(-2deg)} 50%{transform:scale(1.05) rotate(2deg)} }
  .streak-num { font-family: 'DM Sans', sans-serif; font-weight: 800; font-size: 52px; color: ${T.gold}; line-height: 1; text-shadow: 0 0 30px ${T.goldGlow}; }
  .streak-label { font-size: 12px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase; color: ${T.textMuted}; margin-top: 4px; }
  .streak-best { font-size: 13px; color: ${T.textMuted}; }
  .streak-best span { color: ${T.text}; font-weight: 700; }

  .badge-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; }
  .badge-card {
    background: ${T.surfaceUp};
    border: 1px solid ${T.borderSoft};
    border-radius: 14px;
    padding: 20px 14px;
    text-align: center;
    transition: all .2s;
  }
  .badge-card.locked { opacity: .28; filter: grayscale(1); }
  .badge-card.unlocked { border-color: ${T.gold}40; background: linear-gradient(135deg, #1A1200, ${T.surfaceUp}); box-shadow: 0 4px 20px ${T.goldGlow}; }
  .badge-card-icon { font-size: 32px; margin-bottom: 10px; }
  .badge-card-label { font-size: 12px; font-weight: 700; margin-bottom: 4px; }
  .badge-card-desc { font-size: 10px; color: ${T.textMuted}; line-height: 1.4; }

  .pr-list { display: flex; flex-direction: column; gap: 8px; }
  .pr-row {
    display: flex; justify-content: space-between; align-items: center;
    background: ${T.surfaceUp};
    border: 1px solid ${T.borderSoft};
    border-radius: 10px;
    padding: 12px 18px;
    font-size: 13px;
    transition: border-color .2s;
  }
  .pr-row:hover { border-color: ${T.border}; }
  .pr-row .pr-weight { color: ${T.accent}; font-weight: 700; font-family: 'JetBrains Mono', monospace; }

  .chart-card { background: ${T.surface}; border: 1px solid ${T.borderSoft}; border-radius: 16px; padding: 24px; margin-bottom: 24px; }
  .chart-title { font-size: 13px; font-weight: 700; letter-spacing: .5px; margin-bottom: 20px; display: flex; align-items: center; gap: 8px; color: ${T.text}; }

  /* ── PR TOAST ────────────────────────────────────── */
  .pr-toast {
    position: fixed; top: 24px; right: 24px;
    background: linear-gradient(135deg, #1A1200, ${T.surface});
    border: 1px solid ${T.gold}60;
    border-radius: 16px;
    padding: 18px 22px;
    z-index: 300;
    display: flex; align-items: center; gap: 14px;
    box-shadow: 0 8px 40px #00000080, 0 0 0 1px ${T.gold}20;
    animation: toastIn .35s cubic-bezier(.4,0,.2,1);
    max-width: 320px;
  }
  @keyframes toastIn { from { transform: translateX(110%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
  .pr-toast-icon { font-size: 30px; }
  .pr-toast-title { font-weight: 800; color: ${T.gold}; font-size: 13px; font-family: 'DM Sans', sans-serif; }
  .pr-toast-sub { font-size: 12px; color: ${T.textMuted}; margin-top: 2px; font-family: 'JetBrains Mono', monospace; }

  /* ── PROGRESS BAR (generic) ──────────────────────── */
  .progress-bar { background: ${T.surfaceHigh}; border-radius: 4px; height: 4px; width: 100%; overflow: hidden; }
  .progress-fill { background: ${T.accent}; border-radius: 4px; height: 100%; transition: width .6s cubic-bezier(.4,0,.2,1); box-shadow: 0 0 8px ${T.accentGlow}; }

  /* ── EMPTY STATE ─────────────────────────────────── */
  .empty { text-align: center; padding: 64px 24px; color: ${T.textMuted}; }
  .empty-icon { font-size: 44px; margin-bottom: 14px; opacity: .5; }

  /* ── LANDING PAGE ────────────────────────────────── */
  .landing { min-height: 100vh; display: flex; flex-direction: column; }
  .landing-hero {
    flex: 1;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    text-align: center;
    padding: 80px 24px 60px;
    position: relative;
    overflow: hidden;
  }
  .landing-glow {
    position: absolute;
    top: 50%; left: 50%;
    transform: translate(-50%, -50%);
    width: 600px; height: 600px;
    background: radial-gradient(circle, ${T.accentGlow} 0%, transparent 70%);
    pointer-events: none;
  }
  .landing-logo {
    font-family: 'DM Sans', sans-serif;
    font-weight: 800;
    font-size: clamp(64px, 12vw, 120px);
    letter-spacing: 12px;
    color: ${T.accent};
    text-shadow: 0 0 60px ${T.accent}60;
    line-height: 1;
    margin-bottom: 24px;
    position: relative;
  }
  .landing-tagline {
    font-size: clamp(16px, 2.5vw, 22px);
    color: ${T.textSub};
    max-width: 520px;
    line-height: 1.6;
    margin-bottom: 48px;
    position: relative;
  }
  .landing-tagline strong { color: ${T.text}; }
  .landing-cta { display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; position: relative; }
  .landing-stats {
    display: flex; gap: 48px; justify-content: center;
    margin-top: 80px;
    padding-top: 40px;
    border-top: 1px solid ${T.borderSoft};
    flex-wrap: wrap;
  }
  .landing-stat-num { font-family: 'DM Sans', sans-serif; font-weight: 800; font-size: 36px; color: ${T.text}; }
  .landing-stat-label { font-size: 11px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase; color: ${T.textMuted}; margin-top: 4px; }

  .landing-features {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 16px;
    padding: 60px 24px;
    max-width: 1140px;
    margin: 0 auto;
    width: 100%;
  }
  .landing-feature {
    background: ${T.surface};
    border: 1px solid ${T.borderSoft};
    border-radius: 16px;
    padding: 28px;
    transition: border-color .25s, transform .2s;
  }
  .landing-feature:hover { border-color: ${T.accent}40; transform: translateY(-4px); }
  .landing-feature-icon { font-size: 32px; margin-bottom: 16px; }
  .landing-feature-title { font-family: 'DM Sans', sans-serif; font-weight: 700; font-size: 18px; margin-bottom: 8px; }
  .landing-feature-desc { font-size: 13px; color: ${T.textMuted}; line-height: 1.6; }

  .landing-footer {
    text-align: center;
    padding: 24px;
    font-size: 12px;
    color: ${T.textMuted};
    border-top: 1px solid ${T.borderSoft};
  }

  /* ── DIVIDER ─────────────────────────────────────── */
  .divider { border: none; border-top: 1px solid ${T.borderSoft}; margin: 20px 0; }

  /* ── RESPONSIVE ──────────────────────────────────── */
  @media (max-width: 640px) {
    .prog-row, .pricing-grid { grid-template-columns: 1fr; }
    .ex-grid { grid-template-columns: 1fr; }
    .nav-btn { padding: 18px 10px; font-size: 10px; letter-spacing: 1px; }
    .main { padding: 20px 16px; }
    .landing-stats { gap: 28px; }
    .badge-grid { grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); }
  }
`;


// ─── DATA ────────────────────────────────────────────────────────────────────
// Champs vidéo par exercice :
//   videoFile : URL d'un fichier hébergé (MP4/WebM, ex: ta vidéo générée par IA, sur S3/Cloudflare/Mux). Prioritaire si renseigné.
//   videoYoutube : URL de recherche/lecture YouTube utilisée en attendant ou en complément.
// Champ bwRatio : ratio charge/poids de corps pour un niveau INTERMÉDIAIRE, utilisé pour estimer une charge
// quand l'utilisateur n'a pas de 1RM renseigné. null = exercice au poids du corps (pas de charge externe pertinente).
const EXERCISES = [
  { id: 1, name: "Squat", muscle: "Quadriceps", equipment: "Barre", level: "débutant", desc: "Mouvement fondamental pour les jambes et fessiers.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=squat+technique+française", bwRatio: 1.0 },
  { id: 2, name: "Soulevé de terre", muscle: "Dos", equipment: "Barre", level: "intermédiaire", desc: "Exercice polyarticulaire majeur pour le dos et les jambes.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=soulevé+de+terre+technique", bwRatio: 1.25 },
  { id: 3, name: "Développé couché", muscle: "Pectoraux", equipment: "Barre", level: "débutant", desc: "Exercice principal pour le développement des pectoraux.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=développé+couché+technique", bwRatio: 0.75 },
  { id: 4, name: "Tractions", muscle: "Dos", equipment: "Barre fixe", level: "intermédiaire", desc: "Exercice au poids du corps pour le dos et biceps.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=tractions+technique", bwRatio: null },
  { id: 5, name: "Développé militaire", muscle: "Épaules", equipment: "Barre", level: "intermédiaire", desc: "Exercice principal pour les épaules.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=développé+militaire+technique", bwRatio: 0.5 },
  { id: 6, name: "Curl biceps", muscle: "Biceps", equipment: "Haltères", level: "débutant", desc: "Isolation des biceps en flexion.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=curl+biceps+technique", bwRatio: 0.2 },
  { id: 7, name: "Triceps poulie", muscle: "Triceps", equipment: "Poulie", level: "débutant", desc: "Extension des triceps à la poulie haute.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=extension+triceps+poulie+technique", bwRatio: 0.25 },
  { id: 8, name: "Fentes", muscle: "Quadriceps", equipment: "Poids du corps", level: "débutant", desc: "Exercice unilatéral pour les jambes.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=fentes+technique", bwRatio: 0.3 },
  { id: 9, name: "Rowing haltère", muscle: "Dos", equipment: "Haltères", level: "débutant", desc: "Tirage horizontal pour le dos.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=rowing+haltère+technique", bwRatio: 0.4 },
  { id: 10, name: "Hip thrust", muscle: "Fessiers", equipment: "Barre", level: "intermédiaire", desc: "Activation maximale des fessiers.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=hip+thrust+technique", bwRatio: 1.1 },
  { id: 11, name: "Leg press", muscle: "Quadriceps", equipment: "Machine", level: "débutant", desc: "Presse à cuisses guidée.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=leg+press+technique", bwRatio: 1.5 },
  { id: 12, name: "Burpees", muscle: "Full body", equipment: "Poids du corps", level: "avancé", desc: "Exercice cardio complet.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=burpees+technique", bwRatio: null },
  { id: 13, name: "Pompes", muscle: "Pectoraux", equipment: "Poids du corps", level: "débutant", desc: "Exercice au poids du corps pour les pectoraux.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=pompes+technique", bwRatio: null },
  { id: 14, name: "Gainage", muscle: "Abdominaux", equipment: "Poids du corps", level: "débutant", desc: "Renforcement du core.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=gainage+planche+technique", bwRatio: null },
  { id: 15, name: "Romanian Deadlift", muscle: "Ischio-jambiers", equipment: "Barre", level: "intermédiaire", desc: "Soulevé de terre roumain pour les ischios.", videoFile: "", videoYoutube: "https://www.youtube.com/results?search_query=romanian+deadlift+technique", bwRatio: 1.0 },
];
const MUSCLES = ["Tous", "Quadriceps", "Dos", "Pectoraux", "Épaules", "Biceps", "Triceps", "Fessiers", "Abdominaux", "Ischio-jambiers", "Full body"];
const LEVELS = ["Tous", "débutant", "intermédiaire", "avancé"];
const levelBadge = (l) => l === "débutant" ? "badge-green" : l === "intermédiaire" ? "badge-orange" : "badge-red";

// ─── MOTEUR DE CHARGES SUGGÉRÉES ─────────────────────────────────────────────
// Multiplicateurs de niveau appliqués au bwRatio "intermédiaire" de référence.
const LEVEL_MULTIPLIER = { "débutant": 0.6, "intermédiaire": 1.0, "avancé": 1.4 };

// % du 1RM à utiliser selon l'objectif (fourchette reps associée, à titre indicatif)
const GOAL_PCT_1RM = {
  "Force": { pct: 0.85, reps: "3-5" },
  "Prise de masse": { pct: 0.72, reps: "8-12" },
  "Tonification": { pct: 0.65, reps: "12-15" },
  "Perte de poids": { pct: 0.60, reps: "12-15" },
  "Endurance": { pct: 0.50, reps: "15-20" },
  "Remise en forme": { pct: 0.55, reps: "12-15" },
};

const round2_5 = (n) => Math.round(n / 2.5) * 2.5; // arrondi à la charge disque la plus proche

/**
 * Calcule une charge suggérée pour un exercice donné un profil utilisateur.
 * Priorité : 1RM renseigné > estimation par poids de corps + niveau.
 * Retourne null si l'exercice n'a pas de charge externe pertinente (poids du corps).
 */
function estimateLoad(exercise, profile, goal = "Tonification") {
  if (exercise.bwRatio === null) return null; // exercice au poids du corps
  const oneRM = profile?.oneRMs?.[exercise.id];
  const goalInfo = GOAL_PCT_1RM[goal] || GOAL_PCT_1RM["Tonification"];

  if (oneRM && oneRM > 0) {
    return { weight: round2_5(oneRM * goalInfo.pct), reps: goalInfo.reps, source: "1RM" };
  }

  if (profile?.bodyWeight && profile.bodyWeight > 0) {
    const level = profile.level || "débutant";
    const base = profile.bodyWeight * exercise.bwRatio * LEVEL_MULTIPLIER[level];
    // on applique aussi le % d'objectif pour rester cohérent avec la logique 1RM
    const adjusted = base * (goalInfo.pct / GOAL_PCT_1RM["Prise de masse"].pct);
    return { weight: round2_5(Math.max(adjusted, 0)), reps: goalInfo.reps, source: "estimation" };
  }

  return null; // pas assez d'infos
}

// ─── PROFIL UTILISATEUR (Supabase si connecté, sinon localStorage en mode invité) ──
function useProfile(user) {
  const [profile, setProfile] = useState({ bodyWeight: "", level: "débutant", oneRMs: {} });
  const [loadingProfile, setLoadingProfile] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingProfile(true);
      if (user) {
        const { data, error } = await dbFetchProfile(user.id);
        if (active && !error && data) {
          const oneRMs = {};
          (data.one_rms || []).forEach(r => { oneRMs[r.exercise_id] = String(r.weight); });
          setProfile({ bodyWeight: data.body_weight || "", level: data.level || "débutant", oneRMs });
        }
      } else {
        try {
          const local = JSON.parse(localStorage.getItem("forge_profile") || "null");
          if (active) setProfile(local || { bodyWeight: "", level: "débutant", oneRMs: {} });
        } catch { if (active) setProfile({ bodyWeight: "", level: "débutant", oneRMs: {} }); }
      }
      if (active) setLoadingProfile(false);
    }
    load();
    return () => { active = false; };
  }, [user]);

  // Sauvegarde en localStorage uniquement en mode invité (Supabase est mis à jour via update()/setOneRM() directement)
  useEffect(() => {
    if (!user) { try { localStorage.setItem("forge_profile", JSON.stringify(profile)); } catch {} }
  }, [profile, user]);

  const update = (patch) => {
    setProfile(p => ({ ...p, ...patch }));
    if (user) {
      const dbPatch = {};
      if ("bodyWeight" in patch) dbPatch.body_weight = patch.bodyWeight || null;
      if ("level" in patch) dbPatch.level = patch.level;
      if (Object.keys(dbPatch).length) dbUpdateProfile(user.id, dbPatch);
    }
  };

  const setOneRM = (exerciseId, value) => {
    setProfile(p => ({ ...p, oneRMs: { ...p.oneRMs, [exerciseId]: value } }));
    if (user && value) dbSetOneRM(user.id, exerciseId, parseFloat(value));
  };

  return { profile, update, setOneRM, loadingProfile };
}

// ─── MOTEUR DE GAMIFICATION (streaks, records, badges, données graphiques) ──
// Convertit "DD/MM/YYYY" (format toLocaleDateString("fr-FR")) en objet Date pour les calculs.
function parseFrDate(str) {
  const [d, m, y] = str.split("/").map(Number);
  return new Date(y, m - 1, d);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Calcule le streak actuel (jours consécutifs avec au moins une séance) et le meilleur streak historique.
 * Tolérance : une séance par jour calendaire suffit à maintenir le streak ; un jour sans séance le casse,
 * sauf si c'est "aujourd'hui" et qu'il reste du temps dans la journée (on ne casse pas le streak en cours tant
 * que la journée n'est pas terminée).
 */
function computeStreaks(sessions) {
  if (!sessions.length) return { current: 0, best: 0 };
  const days = [...new Set(sessions.map(s => {
    const d = parseFrDate(s.date);
    return Math.floor(d.getTime() / DAY_MS);
  }))].sort((a, b) => b - a); // décroissant, le plus récent en premier

  const todayIdx = Math.floor(Date.now() / DAY_MS);

  // Streak actuel : on part d'aujourd'hui (ou hier si pas de séance aujourd'hui) et on remonte
  let current = 0;
  let cursor = days[0] === todayIdx ? todayIdx : (days[0] === todayIdx - 1 ? todayIdx - 1 : null);
  if (cursor !== null) {
    let i = 0;
    while (i < days.length && days[i] === cursor) {
      current++;
      cursor--;
      i++;
    }
  }

  // Meilleur streak historique sur toute la liste
  let best = 1, run = 1;
  for (let i = 1; i < days.length; i++) {
    if (days[i - 1] - days[i] === 1) { run++; } else { best = Math.max(best, run); run = 1; }
  }
  best = Math.max(best, run, current);

  return { current, best };
}

/**
 * Calcule, pour chaque exercice, la charge max jamais soulevée (poids × reps comme tie-break)
 * à partir de l'historique des séances. Utilisé pour détecter les nouveaux records (PR).
 */
function computePersonalRecords(sessions) {
  const records = {}; // { exerciseName: { weight, reps, date } }
  // on parcourt du plus ancien au plus récent pour pouvoir détecter à quel moment chaque record a été battu
  const chrono = [...sessions].sort((a, b) => parseFrDate(a.date) - parseFrDate(b.date));
  const newRecordEvents = []; // { date, exerciseName, weight, reps }

  chrono.forEach(session => {
    session.exercises.forEach(ex => {
      ex.sets.forEach(set => {
        const w = parseFloat(set.weight) || 0;
        if (w <= 0) return;
        const existing = records[ex.name];
        if (!existing || w > existing.weight) {
          records[ex.name] = { weight: w, reps: set.reps, date: session.date };
          newRecordEvents.push({ date: session.date, exerciseName: ex.name, weight: w, reps: set.reps });
        }
      });
    });
  });

  return { records, newRecordEvents };
}

/**
 * Construit les séries de données pour les graphiques de progression :
 * - volumePerSession : volume total (kg × reps) par séance, dans l'ordre chronologique
 * - loadPerExercise : pour un exercice donné, la charge max utilisée à chaque séance où il apparaît
 */
function buildProgressionData(sessions) {
  const chrono = [...sessions].sort((a, b) => parseFrDate(a.date) - parseFrDate(b.date));

  const volumePerSession = chrono.map(s => ({
    date: s.date,
    volume: Math.round(s.exercises.reduce((acc, ex) => acc + ex.sets.reduce((a, set) => a + (parseFloat(set.weight) || 0) * (parseInt(set.reps) || 0), 0), 0)),
  }));

  const loadPerExerciseMap = {};
  chrono.forEach(s => {
    s.exercises.forEach(ex => {
      const maxWeight = Math.max(...ex.sets.map(set => parseFloat(set.weight) || 0), 0);
      if (maxWeight <= 0) return;
      if (!loadPerExerciseMap[ex.name]) loadPerExerciseMap[ex.name] = [];
      loadPerExerciseMap[ex.name].push({ date: s.date, weight: maxWeight });
    });
  });

  return { volumePerSession, loadPerExerciseMap };
}

// Badges à débloquer — chaque badge a une condition évaluée sur (sessions, streaks, records)
const BADGE_DEFS = [
  { id: "first_session", icon: "🎬", label: "Première séance", desc: "Enregistre ta première séance", check: ({ sessions }) => sessions.length >= 1 },
  { id: "five_sessions", icon: "🔥", label: "5 séances", desc: "Enregistre 5 séances", check: ({ sessions }) => sessions.length >= 5 },
  { id: "twenty_sessions", icon: "💪", label: "20 séances", desc: "Enregistre 20 séances", check: ({ sessions }) => sessions.length >= 20 },
  { id: "fifty_sessions", icon: "🏆", label: "50 séances", desc: "Enregistre 50 séances", check: ({ sessions }) => sessions.length >= 50 },
  { id: "streak_3", icon: "⚡", label: "3 jours de suite", desc: "Maintiens un streak de 3 jours", check: ({ streaks }) => streaks.best >= 3 },
  { id: "streak_7", icon: "🌟", label: "Semaine complète", desc: "Maintiens un streak de 7 jours", check: ({ streaks }) => streaks.best >= 7 },
  { id: "streak_30", icon: "👑", label: "30 jours de suite", desc: "Maintiens un streak de 30 jours", check: ({ streaks }) => streaks.best >= 30 },
  { id: "first_pr", icon: "📈", label: "Premier record", desc: "Bats un record personnel sur un exercice", check: ({ records }) => Object.keys(records).length >= 1 },
  { id: "five_prs", icon: "🚀", label: "5 records différents", desc: "Bats un record sur 5 exercices différents", check: ({ records }) => Object.keys(records).length >= 5 },
  { id: "volume_10k", icon: "🪨", label: "10 000 kg soulevés", desc: "Atteins 10 000 kg de volume cumulé", check: ({ totalVolume }) => totalVolume >= 10000 },
];

function computeBadges(sessions) {
  const streaks = computeStreaks(sessions);
  const { records } = computePersonalRecords(sessions);
  const totalVolume = sessions.reduce((acc, s) => acc + s.exercises.reduce((a, ex) => a + ex.sets.reduce((x, set) => x + (parseFloat(set.weight) || 0) * (parseInt(set.reps) || 0), 0), 0), 0);
  const ctx = { sessions, streaks, records, totalVolume };
  return BADGE_DEFS.map(b => ({ ...b, unlocked: b.check(ctx) }));
}

/**
 * Analyse les 3 dernières séances pour détecter des tendances de performance par exercice :
 * progression (charge en hausse), stagnation (charge identique sur plusieurs séances),
 * ou régression (charge en baisse / reps ratées). Sert à alimenter le coach IA pour qu'il
 * adapte ses conseils plutôt que de donner des réponses génériques.
 */
function analyzePerformanceTrend(sessions, maxExercises = 5) {
  if (!sessions.length) return "Aucun historique de séance disponible.";
  const chrono = [...sessions].sort((a, b) => parseFrDate(a.date) - parseFrDate(b.date));
  const recent = chrono.slice(-6); // ~6 dernières séances pour avoir assez de signal

  const perExercise = {};
  recent.forEach(s => {
    s.exercises.forEach(ex => {
      const maxWeight = Math.max(...ex.sets.map(set => parseFloat(set.weight) || 0), 0);
      if (maxWeight <= 0) return;
      if (!perExercise[ex.name]) perExercise[ex.name] = [];
      perExercise[ex.name].push({ date: s.date, weight: maxWeight });
    });
  });

  const lines = [];
  Object.entries(perExercise).slice(0, maxExercises).forEach(([name, points]) => {
    if (points.length < 2) return;
    const first = points[0].weight, last = points[points.length - 1].weight;
    const delta = last - first;
    let trend;
    if (delta > 0) trend = `progression (+${delta.toFixed(1)}kg sur les dernières séances)`;
    else if (delta < 0) trend = `régression (${delta.toFixed(1)}kg) — possible fatigue, surcharge ou récupération insuffisante`;
    else trend = "stagnation — même charge depuis plusieurs séances, un palier à débloquer";
    lines.push(`${name} : ${trend} (historique : ${points.map(p => p.weight + "kg").join(" → ")})`);
  });

  const streaks = computeStreaks(sessions);
  lines.push(`Régularité : streak actuel de ${streaks.current} jour(s), meilleur streak de ${streaks.best} jour(s).`);

  return lines.length ? lines.join("\n") : "Pas assez de données chiffrées pour dégager une tendance claire.";
}

// ─── USAGE HOOK ──────────────────────────────────────────────────────────────
function useUsage(user, sessionsCount) {
  const [usage, setUsage] = useState({});
  const [isPro, setIsPro] = useState(false);
  const [loadingUsage, setLoadingUsage] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingUsage(true);
      if (user) {
        const { data, error } = await dbFetchProfile(user.id);
        if (active && !error && data) setIsPro(!!data.is_pro);
        const { data: usageData } = await dbFetchUsage(user.id);
        if (active && usageData) setUsage({ programs: usageData.programs_used || 0, chatMessages: usageData.chat_messages_used || 0 });
      } else {
        try { setUsage(JSON.parse(localStorage.getItem("forge_usage") || "{}")); } catch { setUsage({}); }
        setIsPro(localStorage.getItem("forge_pro") === "true");
      }
      if (active) setLoadingUsage(false);
    }
    load();
    return () => { active = false; };
  }, [user]);

  // La limite "sessions" est dérivée du nombre réel de séances enregistrées plutôt que d'un compteur séparé,
  // pour rester cohérente même si des séances sont supprimées ou si la source de données change.
  const get = (key) => key === "sessions" ? sessionsCount : (usage[key] || 0);

  const increment = (key) => {
    if (key === "sessions") return; // dérivé automatiquement, pas d'incrément manuel
    const u = { ...usage, [key]: (usage[key] || 0) + 1 };
    setUsage(u);
    if (user) {
      const field = key === "programs" ? "programs_used" : "chat_messages_used";
      dbIncrementUsage(user.id, field);
    } else {
      localStorage.setItem("forge_usage", JSON.stringify(u));
    }
  };

  const canUse = (key) => isPro || get(key) < FREE_LIMITS[key];
  const remaining = (key) => Math.max(0, FREE_LIMITS[key] - get(key));

  const activatePro = () => {
    setIsPro(true);
    if (user) dbUpdateProfile(user.id, { is_pro: true, pro_since: new Date().toISOString() });
    else localStorage.setItem("forge_pro", "true");
  };
  const deactivatePro = () => {
    setIsPro(false);
    if (user) dbUpdateProfile(user.id, { is_pro: false });
    else localStorage.setItem("forge_pro", "false");
  };

  return { isPro, usage, increment, get, canUse, remaining, activatePro, deactivatePro, loadingUsage };
}

// ─── PAYWALL MODAL ───────────────────────────────────────────────────────────
function PaywallModal({ onClose, onUpgrade, reason }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <div style={{ textAlign: "center", paddingBottom: 8 }}>
          <div style={{ fontSize: 40, marginBottom: 8 }}>🔒</div>
          <div style={{ fontFamily: "'DM Sans'", fontWeight: 700, fontSize: 26, color: T.gold, marginBottom: 6 }}>
            LIMITE ATTEINTE
          </div>
          <div style={{ color: T.textMuted, fontSize: 14, marginBottom: 24, lineHeight: 1.6 }}>
            {reason}<br />Passe à <strong style={{ color: T.gold }}>FORGE PRO</strong> pour un accès illimité.
          </div>
        </div>

        <div className="pricing-grid">
          <div className="pricing-card">
            <div className="pricing-name">Gratuit</div>
            <div className="pricing-price">0€</div>
            <div className="pricing-period">pour toujours</div>
            {[
              { on: true, label: "Base d'exercices" },
              { on: false, label: `${FREE_LIMITS.programs} programme IA / mois` },
              { on: false, label: `${FREE_LIMITS.sessions} séances max` },
              { on: false, label: `${FREE_LIMITS.chatMessages} messages coach` },
            ].map((f, i) => (
              <div key={i} className={`pricing-feature ${f.on ? "on" : ""}`}>
                <span>{f.on ? "✓" : "–"}</span>{f.label}
              </div>
            ))}
          </div>
          <div className="pricing-card pro">
            <div className="pricing-popular">POPULAIRE</div>
            <div className="pricing-name" style={{ color: T.gold }}>Pro</div>
            <div className="pricing-price gold">{PRO_PRICE}</div>
            <div className="pricing-period">ou 79,99€/an (−33%)</div>
            {[
              "Base d'exercices",
              "Programmes IA illimités",
              "Séances illimitées",
              "Coach IA illimité",
              "Graphiques de progression",
              "Export PDF",
            ].map((f, i) => (
              <div key={i} className="pricing-feature on"><span style={{ color: T.accent }}>✓</span>{f}</div>
            ))}
          </div>
        </div>

        <button className="btn btn-pro" style={{ width: "100%", fontSize: 16, padding: "14px" }} onClick={onUpgrade}>
          ⚡ Passer à PRO — {PRO_PRICE}
        </button>
        <button className="btn btn-ghost" style={{ width: "100%", marginTop: 10, fontSize: 13 }} onClick={onClose}>
          Continuer en gratuit
        </button>
      </div>
    </div>
  );
}

// ─── USAGE BANNER ────────────────────────────────────────────────────────────
function UsageBanner({ usage, isPro, onUpgrade }) {
  if (isPro) return (
    <div className="usage-banner" style={{ borderColor: T.gold + "50", background: "#1a150050" }}>
      <span className="badge badge-pro">⚡ PRO</span>
      <span style={{ fontSize: 13, color: T.textMuted }}>Accès illimité à toutes les fonctionnalités</span>
    </div>
  );

  const items = [
    { label: "Programmes IA", used: usage.get("programs"), max: FREE_LIMITS.programs },
    { label: "Séances", used: usage.get("sessions"), max: FREE_LIMITS.sessions },
    { label: "Messages coach", used: usage.get("chatMessages"), max: FREE_LIMITS.chatMessages },
  ];

  return (
    <div className="usage-banner">
      {items.map(({ label, used, max }) => {
        const pct = Math.min(100, (used / max) * 100);
        const cls = pct >= 100 ? "full" : pct >= 66 ? "warn" : "ok";
        return (
          <div key={label} className="usage-item">
            <div className="usage-label">{label}</div>
            <div className="usage-val" style={{ color: pct >= 100 ? T.red : T.text }}>{used}/{max}</div>
            <div className="limit-bar"><div className={`limit-fill ${cls}`} style={{ width: pct + "%" }} /></div>
          </div>
        );
      })}
      <div style={{ flex: 1 }} />
      <button className="btn btn-pro" style={{ padding: "8px 16px", fontSize: 12 }} onClick={onUpgrade}>
        ⚡ Passer PRO
      </button>
    </div>
  );
}

// ─── APP ─────────────────────────────────────────────────────────────────────
// ─── AUTHENTIFICATION ────────────────────────────────────────────────────────
function useAuth() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user || null);
      setAuthLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  return { user, authLoading };
}

// ─── ÉCRAN DE CONNEXION ──────────────────────────────────────────────────────
function AuthScreen({ onGuestMode }) {
  const [view, setView] = useState("landing"); // "landing" | "login" | "signup"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const translateError = (msg) => ({
    "Invalid login credentials": "Email ou mot de passe incorrect.",
    "User already registered": "Un compte existe déjà avec cet email.",
    "Email not confirmed": "Confirme ton email avant de te connecter.",
    "Password should be at least 6 characters.": "6 caractères minimum.",
  }[msg] || msg);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(""); setInfo("");
    if (!email || !password) { setError("Renseigne ton email et ton mot de passe."); return; }
    if (password.length < 6) { setError("6 caractères minimum."); return; }
    setLoading(true);
    const { data, error } = view === "login" ? await dbSignIn(email, password) : await dbSignUp(email, password);
    setLoading(false);
    if (error) { setError(translateError(error.message)); return; }
    if (view === "signup" && !data.session) { setInfo("Compte créé ! Vérifie ta boîte mail pour confirmer."); return; }
  };

  const handleGoogle = async () => {
    setError("");
    const { error } = await dbSignInWithGoogle();
    if (error) setError(translateError(error.message));
  };

  const FEATURES = [
    { icon: "🏋️", title: "Base d'exercices intelligente", desc: "Charges suggérées calculées selon ton profil et ton 1RM réel — pas des estimations génériques." },
    { icon: "⚡", title: "Programme IA sur-mesure", desc: "Claude analyse ton historique de séances et adapte le programme à ta progression réelle." },
    { icon: "📈", title: "Progression qui se voit", desc: "Graphiques de volume, records personnels, streaks — tu vois exactement où tu en es." },
    { icon: "🤖", title: "Coach IA conversationnel", desc: "Pose tes questions à tout moment. Le coach connaît tes charges et tes tendances." },
  ];

  if (view === "landing") return (
    <div className="app">
      <style>{css}</style>
      <div className="landing">
        {/* HERO */}
        <div className="landing-hero">
          <div className="landing-glow" />
          <div className="landing-logo">FORGE</div>
          <div className="landing-tagline">
            Le coaching sportif que tu mérites.<br />
            <strong>Alimenté par l'IA. Calibré sur toi.</strong>
          </div>
          <div className="landing-cta">
            <button className="btn btn-primary" style={{ fontSize: 15, padding: "14px 32px" }} onClick={() => setView("signup")}>
              Commencer gratuitement
            </button>
            <button className="btn btn-ghost" style={{ fontSize: 15, padding: "14px 32px" }} onClick={() => setView("login")}>
              Se connecter
            </button>
          </div>
          <div className="landing-stats">
            {[
              { num: "15+", label: "Exercices guidés" },
              { num: "IA", label: "Coach personnel" },
              { num: "100%", label: "Personnalisé" },
              { num: "0€", label: "Pour commencer" },
            ].map(s => (
              <div key={s.label} style={{ textAlign: "center" }}>
                <div className="landing-stat-num">{s.num}</div>
                <div className="landing-stat-label">{s.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* FEATURES */}
        <div className="landing-features">
          {FEATURES.map(f => (
            <div key={f.title} className="landing-feature">
              <div className="landing-feature-icon">{f.icon}</div>
              <div className="landing-feature-title">{f.title}</div>
              <div className="landing-feature-desc">{f.desc}</div>
            </div>
          ))}
        </div>

        {/* BOTTOM CTA */}
        <div style={{ textAlign: "center", padding: "40px 24px 60px" }}>
          <div style={{ fontSize: 28, fontFamily: "'DM Sans', sans-serif", fontWeight: 800, marginBottom: 12 }}>
            Prêt à forger ton physique ?
          </div>
          <div style={{ color: T.textMuted, fontSize: 14, marginBottom: 28 }}>Gratuit pour commencer. PRO à 9,99€/mois.</div>
          <button className="btn btn-primary" style={{ fontSize: 15, padding: "14px 40px" }} onClick={() => setView("signup")}>
            Créer mon compte gratuit
          </button>
          <div style={{ marginTop: 16 }}>
            <button onClick={onGuestMode} style={{ background: "none", border: "none", color: T.textMuted, cursor: "pointer", fontSize: 12, textDecoration: "underline" }}>
              Continuer sans compte (données locales uniquement)
            </button>
          </div>
        </div>

        <div className="landing-footer">
          © 2026 FORGE · Propulsé par l'IA Claude d'Anthropic
        </div>
      </div>
    </div>
  );

  return (
    <div className="app">
      <style>{css}</style>
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <div style={{ maxWidth: 400, width: "100%" }}>
          <button onClick={() => setView("landing")} style={{ background: "none", border: "none", color: T.textMuted, cursor: "pointer", fontSize: 13, marginBottom: 24, display: "flex", alignItems: "center", gap: 6 }}>
            ← Retour
          </button>
          <div className="card" style={{ padding: 36 }}>
            <div style={{ fontFamily: "'DM Sans', sans-serif", fontWeight: 800, fontSize: 26, color: T.accent, letterSpacing: 4, textAlign: "center", marginBottom: 4, textShadow: `0 0 20px ${T.accentGlow}` }}>FORGE</div>
            <div style={{ textAlign: "center", color: T.textMuted, fontSize: 13, marginBottom: 28 }}>
              {view === "login" ? "Bon retour 👋" : "Crée ton compte gratuit"}
            </div>

            <button onClick={handleGoogle} className="btn btn-ghost" style={{ width: "100%", marginBottom: 20 }}>
              🔵 Continuer avec Google
            </button>

            <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "20px 0", color: T.textMuted, fontSize: 11, letterSpacing: 1, textTransform: "uppercase" }}>
              <div style={{ flex: 1, height: 1, background: T.borderSoft }} />ou<div style={{ flex: 1, height: 1, background: T.borderSoft }} />
            </div>

            <form onSubmit={handleSubmit}>
              <div style={{ marginBottom: 12 }}>
                <input type="email" placeholder="ton@email.com" value={email} onChange={e => setEmail(e.target.value)} className="search-input" style={{ marginBottom: 0 }} />
              </div>
              <div style={{ marginBottom: 16 }}>
                <input type="password" placeholder="Mot de passe (6 min.)" value={password} onChange={e => setPassword(e.target.value)} className="search-input" style={{ marginBottom: 0 }} />
              </div>
              {error && <div style={{ color: T.red, fontSize: 13, marginBottom: 14, padding: "10px 14px", background: `${T.red}10`, borderRadius: 8, border: `1px solid ${T.red}30` }}>{error}</div>}
              {info && <div style={{ color: T.accent, fontSize: 13, marginBottom: 14, padding: "10px 14px", background: T.accentGlow, borderRadius: 8 }}>{info}</div>}
              <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: "100%", fontSize: 14 }}>
                {loading ? <span style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}><div className="dot-pulse"><span /><span /><span /></div></span> : view === "login" ? "Se connecter" : "Créer mon compte"}
              </button>
            </form>

            <div style={{ textAlign: "center", marginTop: 20, fontSize: 13, color: T.textMuted }}>
              {view === "login" ? (
                <>Pas encore de compte ?{" "}<button onClick={() => { setView("signup"); setError(""); setInfo(""); }} style={{ background: "none", border: "none", color: T.accent, cursor: "pointer", fontWeight: 700 }}>Inscris-toi</button></>
              ) : (
                <>Déjà un compte ?{" "}<button onClick={() => { setView("login"); setError(""); setInfo(""); }} style={{ background: "none", border: "none", color: T.accent, cursor: "pointer", fontWeight: 700 }}>Connecte-toi</button></>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { user, authLoading } = useAuth();
  const [guestMode, setGuestMode] = useState(() => localStorage.getItem("forge_guest_mode") === "true");
  const [tab, setTab] = useState("exercises");
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [migrating, setMigrating] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);
  const [paywallReason, setPaywallReason] = useState("");
  const [prToast, setPrToast] = useState(null);

  const { profile, update: updateProfile, setOneRM } = useProfile(user);
  const usage = useUsage(user, sessions.length);

  // Charge les séances depuis Supabase (utilisateur connecté) ou localStorage (invité),
  // et déclenche la migration automatique des données locales à la première connexion.
  useEffect(() => {
    let active = true;
    async function load() {
      setSessionsLoading(true);
      if (user) {
        const alreadyMigrated = localStorage.getItem("forge_migrated") === "true";
        const hasLocalData = JSON.parse(localStorage.getItem("forge_sessions") || "[]").length > 0;
        if (!alreadyMigrated && hasLocalData) {
          setMigrating(true);
          await dbMigrateLocalData(user.id);
          setMigrating(false);
        }
        const { data, error } = await dbFetchSessions(user.id);
        if (active && !error) setSessions(data || []);
      } else {
        try { setSessions(JSON.parse(localStorage.getItem("forge_sessions") || "[]")); } catch { setSessions([]); }
      }
      if (active) setSessionsLoading(false);
    }
    load();
    return () => { active = false; };
  }, [user]);

  // Sauvegarde locale uniquement en mode invité (sans compte) — sinon Supabase fait foi.
  useEffect(() => {
    if (!user) { try { localStorage.setItem("forge_sessions", JSON.stringify(sessions)); } catch {} }
  }, [sessions, user]);

  useEffect(() => { localStorage.setItem("forge_guest_mode", guestMode ? "true" : "false"); }, [guestMode]);

  const triggerPaywall = (reason) => { setPaywallReason(reason); setShowPaywall(true); };
  const handleUpgrade = () => { usage.activatePro(); setShowPaywall(false); };

  const addSession = async (s) => {
    const { records: prevRecords } = computePersonalRecords(sessions);
    let bestNewPR = null;
    s.exercises.forEach(ex => {
      ex.sets.forEach(set => {
        const w = parseFloat(set.weight) || 0;
        if (w <= 0) return;
        const prev = prevRecords[ex.name];
        if (!prev || w > prev.weight) {
          if (!bestNewPR || w > bestNewPR.weight) bestNewPR = { exerciseName: ex.name, weight: w, reps: set.reps };
        }
      });
    });

    setSessions(prev => [s, ...prev]); // mise à jour optimiste de l'UI
    if (user) {
      const { error } = await dbSaveSession(user.id, s);
      if (error) console.error("Erreur de sauvegarde de séance :", error);
    }
    if (bestNewPR) { setPrToast(bestNewPR); setTimeout(() => setPrToast(null), 5000); }
  };

  const badges = computeBadges(sessions);
  const streaks = computeStreaks(sessions);

  // Garde d'authentification : affiche l'écran de connexion sauf si l'utilisateur est connecté
  // ou a explicitement choisi le mode invité.
  if (authLoading) {
    return <div className="app"><style>{css}</style><div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: T.textMuted }}>Chargement...</div></div>;
  }
  if (!user && !guestMode) {
    return <AuthScreen onGuestMode={() => setGuestMode(true)} />;
  }

  return (
    <div className="app">
      <style>{css}</style>
      <nav className="nav">
        <div className="nav-logo">FORGE</div>
        {[
          { key: "exercises", label: "EXERCICES" },
          { key: "program", label: "PROGRAMME IA" },
          { key: "tracker", label: "SÉANCES" },
          { key: "progress", label: "PROGRESSION" },
          { key: "coach", label: "COACH IA" },
          { key: "profile", label: "PROFIL" },
          { key: "pricing", label: "TARIFS" },
        ].map(t => (
          <button key={t.key} className={`nav-btn ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
        <div className="nav-spacer" />
        <div className="nav-plan">
          {streaks.current > 0 && (
            <span className="badge badge-orange" title="Streak actuel">🔥 {streaks.current}</span>
          )}
          {usage.isPro
            ? <span className="badge badge-pro">⚡ PRO</span>
            : <button className="btn btn-pro" style={{ padding: "6px 14px", fontSize: 12 }} onClick={() => triggerPaywall("Découvre tout ce que FORGE PRO peut faire pour toi.")}>Passer PRO</button>
          }
          {usage.isPro && <button className="btn btn-ghost" style={{ padding: "5px 10px", fontSize: 11 }} onClick={usage.deactivatePro}>↩ Gratuit</button>}
          {user ? (
            <button className="btn btn-ghost" style={{ padding: "5px 10px", fontSize: 11 }} onClick={() => dbSignOut()}>↪ Déconnexion</button>
          ) : (
            <button className="btn btn-ghost" style={{ padding: "5px 10px", fontSize: 11 }} onClick={() => setGuestMode(false)}>Créer un compte</button>
          )}
        </div>
      </nav>

      <main className="main">
        {!user && guestMode && (
          <div className="card-sm" style={{ marginBottom: 16, fontSize: 13, color: T.textMuted, display: "flex", gap: 10, alignItems: "center" }}>
            <span style={{ fontSize: 18 }}>⚠️</span>
            Mode invité — tes données restent uniquement sur cet appareil. <button onClick={() => setGuestMode(false)} style={{ background: "none", border: "none", color: T.accent, cursor: "pointer", fontWeight: 600, textDecoration: "underline" }}>Créer un compte</button> pour les sauvegarder en ligne.
          </div>
        )}
        {migrating && (
          <div className="card-sm" style={{ marginBottom: 16, fontSize: 13, color: T.accent, display: "flex", gap: 10, alignItems: "center" }}>
            <div className="dot-pulse"><span /><span /><span /></div>
            Migration de tes données locales vers ton compte...
          </div>
        )}
        <UsageBanner usage={usage} isPro={usage.isPro} onUpgrade={() => triggerPaywall("Accède à tout FORGE sans limites.")} />
        {tab === "exercises" && <ExercisesTab profile={profile} />}
        {tab === "program" && <ProgramTab usage={usage} triggerPaywall={triggerPaywall} profile={profile} sessions={sessions} />}
        {tab === "tracker" && <TrackerTab sessions={sessions} addSession={addSession} usage={usage} triggerPaywall={triggerPaywall} profile={profile} sessionsLoading={sessionsLoading} />}
        {tab === "progress" && <ProgressTab sessions={sessions} badges={badges} streaks={streaks} isPro={usage.isPro} triggerPaywall={triggerPaywall} />}
        {tab === "coach" && <CoachTab usage={usage} triggerPaywall={triggerPaywall} sessions={sessions} profile={profile} />}
        {tab === "profile" && <ProfileTab profile={profile} updateProfile={updateProfile} setOneRM={setOneRM} />}
        {tab === "pricing" && <PricingTab isPro={usage.isPro} onUpgrade={() => { usage.activatePro(); setTab("exercises"); }} />}
      </main>

      {showPaywall && <PaywallModal reason={paywallReason} onClose={() => setShowPaywall(false)} onUpgrade={handleUpgrade} />}

      {prToast && (
        <div className="pr-toast">
          <div className="pr-toast-icon">🏆</div>
          <div>
            <div className="pr-toast-title">Nouveau record !</div>
            <div className="pr-toast-sub">{prToast.exerciseName} · {prToast.weight}kg × {prToast.reps} reps</div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── EXERCISES ───────────────────────────────────────────────────────────────
function ExercisesTab({ profile }) {
  const [muscle, setMuscle] = useState("Tous");
  const [level, setLevel] = useState("Tous");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);

  const filtered = EXERCISES.filter(e =>
    (muscle === "Tous" || e.muscle === muscle) &&
    (level === "Tous" || e.level === level) &&
    (e.name.toLowerCase().includes(search.toLowerCase()) || e.muscle.toLowerCase().includes(search.toLowerCase()))
  );

  const hasProfileData = profile?.bodyWeight || Object.keys(profile?.oneRMs || {}).length > 0;

  return (
    <>
      <h2 className="section-title">BASE D'EXERCICES</h2>
      <p className="section-sub">{EXERCISES.length} exercices · filtres par muscle, niveau, recherche libre — accès gratuit</p>
      {!hasProfileData && (
        <div className="card-sm" style={{ marginBottom: 16, fontSize: 13, color: T.textMuted, display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 18 }}>💡</span>
          Renseigne ton profil (poids, niveau, charges max) dans l'onglet <strong style={{ color: T.text }}>PROFIL</strong> pour voir des charges suggérées personnalisées.
        </div>
      )}
      <input className="search-input" placeholder="Rechercher un exercice ou muscle..." value={search} onChange={e => setSearch(e.target.value)} />
      <div className="filters" style={{ marginBottom: 8 }}>
        {MUSCLES.map(m => <button key={m} className={`filter-btn ${muscle === m ? "active" : ""}`} onClick={() => setMuscle(m)}>{m}</button>)}
      </div>
      <div className="filters">
        {LEVELS.map(l => <button key={l} className={`filter-btn ${level === l ? "active" : ""}`} onClick={() => setLevel(l)}>{l}</button>)}
      </div>
      <div className="ex-grid">
        {filtered.map(ex => {
          const load = estimateLoad(ex, profile);
          return (
            <div key={ex.id} className={`ex-card ${selected?.id === ex.id ? "selected" : ""}`} onClick={() => setSelected(ex)}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                <div style={{ fontWeight: 600, fontSize: 15 }}>{ex.name} {ex.videoFile && <span title="Vidéo disponible">🎬</span>}</div>
                <span className={`badge ${levelBadge(ex.level)}`}>{ex.level}</span>
              </div>
              <div style={{ marginBottom: 8 }}>
                <span className="ex-tag muscle">{ex.muscle}</span>
                <span className="ex-tag">{ex.equipment}</span>
              </div>
              <div style={{ fontSize: 12, color: T.textMuted, lineHeight: 1.5, marginBottom: load ? 8 : 0 }}>{ex.desc}</div>
              {load && (
                <div style={{ fontSize: 12, color: T.accent, fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}>
                  🏋️ ~{load.weight} kg <span style={{ color: T.textMuted, fontWeight: 400 }}>· {load.reps} reps {load.source === "1RM" ? "(basé sur ton 1RM)" : "(estimation)"}</span>
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && <div className="empty" style={{ gridColumn: "1/-1" }}><div className="empty-icon">🔍</div>Aucun résultat</div>}
      </div>
      {selected && (
        <div className="modal-bg" onClick={() => setSelected(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div className="modal-title">{selected.name}</div>
              <button className="btn btn-ghost" style={{ padding: "6px 12px" }} onClick={() => setSelected(null)}>✕</button>
            </div>
            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              <span className={`badge ${levelBadge(selected.level)}`}>{selected.level}</span>
              <span className="ex-tag muscle">{selected.muscle}</span>
              <span className="ex-tag">{selected.equipment}</span>
            </div>
            <p style={{ fontSize: 14, color: T.textMuted, lineHeight: 1.6, marginBottom: 16 }}>{selected.desc}</p>

            {selected.videoFile ? (
              <video
                key={selected.videoFile}
                src={selected.videoFile}
                controls
                playsInline
                style={{ width: "100%", borderRadius: 8, marginBottom: 16, background: "#000", display: "block" }}
              />
            ) : selected.videoYoutube ? (
              <a href={selected.videoYoutube} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>
                <div className="card-sm" style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
                  <div style={{ fontSize: 24 }}>▶️</div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>Voir la technique sur YouTube</div>
                    <div style={{ fontSize: 11, color: T.textMuted }}>Vidéo officielle bientôt disponible — recherche en attendant</div>
                  </div>
                </div>
              </a>
            ) : null}

            <div style={{ background: T.surfaceUp, border: `1px solid ${T.border}`, borderRadius: 8, padding: "12px 16px", fontSize: 13 }}>
              <div style={{ color: T.textMuted, marginBottom: 8, fontSize: 12 }}>RECOMMANDATIONS</div>
              <div style={{ marginBottom: 6 }}>📐 Séries : 3–4 · Répétitions : 8–12 · Repos : 60–90s</div>
              {(() => {
                const load = estimateLoad(selected, profile);
                if (!load) return selected.bwRatio === null
                  ? <div style={{ color: T.textMuted, fontSize: 12 }}>Exercice au poids du corps — pas de charge externe à calculer.</div>
                  : <div style={{ color: T.textMuted, fontSize: 12 }}>Renseigne ton profil pour voir une charge suggérée ici.</div>;
                return (
                  <div style={{ color: T.accent, fontWeight: 600 }}>
                    🏋️ Charge suggérée : ~{load.weight} kg pour {load.reps} reps
                    <div style={{ color: T.textMuted, fontWeight: 400, fontSize: 11, marginTop: 2 }}>
                      {load.source === "1RM" ? "Calculée à partir de ton 1RM renseigné" : "Estimation basée sur ton poids de corps et ton niveau — ajuste selon ton ressenti"}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ─── PROGRAM ─────────────────────────────────────────────────────────────────
function ProgramTab({ usage, triggerPaywall, profile, sessions }) {
  const levelMap = { "débutant": "Débutant", "intermédiaire": "Intermédiaire", "avancé": "Avancé" };
  const [form, setForm] = useState({ goal: "Prise de masse", level: levelMap[profile?.level] || "Débutant", days: "3", equipment: "Salle complète", constraints: "" });
  const [output, setOutput] = useState("");
  const [loading, setLoading] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Re-synchronise le niveau par défaut si le profil change et que l'utilisateur n'a pas encore généré
  useEffect(() => {
    if (profile?.level) setForm(f => ({ ...f, level: levelMap[profile.level] || f.level }));
  }, [profile?.level]);

  const hasProfileData = profile?.bodyWeight || Object.keys(profile?.oneRMs || {}).length > 0;

  const buildProfileBlock = () => {
    if (!hasProfileData) return "Aucune donnée de profil renseignée (pas de poids de corps ni de 1RM) — propose des charges en termes relatifs (ex: RPE, % de la charge habituelle) plutôt qu'en kg absolus.";
    const lines = [];
    if (profile.bodyWeight) lines.push(`Poids de corps : ${profile.bodyWeight} kg`);
    const oneRMEntries = Object.entries(profile.oneRMs || {}).filter(([, v]) => v);
    if (oneRMEntries.length) {
      lines.push("Charges maximales (1RM) connues :");
      oneRMEntries.forEach(([id, val]) => {
        const ex = EXERCISES.find(e => e.id === Number(id));
        if (ex) lines.push(`  - ${ex.name} : ${val} kg`);
      });
    }
    // Pour les exercices porteurs sans 1RM connu, on fournit l'estimation calculée par l'app comme référence
    const estimated = LOADABLE_EXERCISES
      .filter(ex => !profile.oneRMs?.[ex.id])
      .map(ex => {
        const load = estimateLoad(ex, profile, form.goal);
        return load ? `  - ${ex.name} : ~${load.weight} kg pour ${load.reps} reps (estimation app)` : null;
      })
      .filter(Boolean);
    if (estimated.length) lines.push("Charges estimées par l'app pour les autres exercices porteurs :", ...estimated);
    return lines.join("\n");
  };

  const generate = async () => {
    if (!usage.canUse("programs")) {
      triggerPaywall(`Tu as utilisé ton ${FREE_LIMITS.programs} programme gratuit ce mois-ci.`);
      return;
    }
    setLoading(true); setOutput("");
    usage.increment("programs");
    const performanceContext = sessions?.length ? analyzePerformanceTrend(sessions) : "Aucun historique de séance — première génération, pas de données de performance à exploiter.";
    const prompt = `Tu es un coach sportif expert. Crée un programme d'entraînement personnalisé :
- Objectif : ${form.goal}
- Niveau : ${form.level}
- Jours/semaine : ${form.days}
- Équipement : ${form.equipment}
- Contraintes : ${form.constraints || "aucune"}

Profil physique de la personne :
${buildProfileBlock()}

Tendances de performance basées sur l'historique réel de séances de la personne :
${performanceContext}

Fournis un programme structuré semaine par semaine avec exercices, séries × répétitions, repos et conseils de progression. Indique une charge de travail suggérée en kg pour chaque exercice porteur (avec barre/haltères), en te basant sur les données du profil ci-dessus quand elles sont disponibles (1RM ou estimation déjà fournie) — sinon utilise une formulation relative (ex: "charge modérée, RPE 7"). Précise que ces charges sont indicatives et doivent être ajustées selon le ressenti.

Important — auto-régulation : si les tendances de performance indiquent une stagnation sur un exercice, propose une variation (changement d'angle, de tempo, ou semaine de décharge) plutôt que de répéter la même charge. Si elles indiquent une régression, réduis légèrement le volume ou la charge sur cet exercice et mentionne explicitement la nécessité de récupération. Si elles indiquent une progression nette, propose une légère surcharge progressive cohérente avec la tendance observée.`;
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "claude-sonnet-4-6", max_tokens: 1500, messages: [{ role: "user", content: prompt }] })
      });
      const data = await res.json();
      setOutput(data.content?.map(b => b.text || "").join("") || "Erreur.");
    } catch { setOutput("Erreur de connexion."); }
    setLoading(false);
  };


  const remaining = usage.remaining("programs");

  return (
    <>
      <h2 className="section-title">GÉNÉRATEUR DE PROGRAMME</h2>
      <p className="section-sub">
        Renseigne ton profil, l'IA génère un programme sur-mesure ·{" "}
        {usage.isPro
          ? <span style={{ color: T.gold }}>illimité ⚡</span>
          : <span style={{ color: remaining === 0 ? T.red : T.textMuted }}>{remaining} génération{remaining > 1 ? "s" : ""} gratuite{remaining > 1 ? "s" : ""} restante{remaining > 1 ? "s" : ""}</span>
        }
      </p>

      {hasProfileData ? (
        <div className="card-sm" style={{ marginBottom: 16, fontSize: 13, display: "flex", gap: 10, alignItems: "flex-start" }}>
          <span style={{ fontSize: 18 }}>🏋️</span>
          <div>
            <div style={{ fontWeight: 600, marginBottom: 2 }}>Charges personnalisées activées</div>
            <div style={{ color: T.textMuted, fontSize: 12 }}>
              Le programme utilisera ton profil ({profile.bodyWeight ? `${profile.bodyWeight} kg` : "poids non renseigné"}, {Object.values(profile.oneRMs || {}).filter(Boolean).length} charge{Object.values(profile.oneRMs || {}).filter(Boolean).length > 1 ? "s" : ""} max connue{Object.values(profile.oneRMs || {}).filter(Boolean).length > 1 ? "s" : ""}) pour suggérer des charges en kg précises.
            </div>
          </div>
        </div>
      ) : (
        <div className="card-sm" style={{ marginBottom: 16, fontSize: 13, color: T.textMuted, display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 18 }}>💡</span>
          Renseigne ton profil dans l'onglet <strong style={{ color: T.text }}>PROFIL</strong> pour obtenir des charges en kg précises dans ton programme.
        </div>
      )}

      <div className="card">
        <div className="prog-form">
          <div className="prog-row">
            <div><label className="prog-label">OBJECTIF</label>
              <select className="prog-select" value={form.goal} onChange={e => set("goal", e.target.value)}>
                {["Prise de masse", "Perte de poids", "Force", "Endurance", "Tonification", "Remise en forme"].map(o => <option key={o}>{o}</option>)}
              </select>
            </div>
            <div><label className="prog-label">NIVEAU</label>
              <select className="prog-select" value={form.level} onChange={e => set("level", e.target.value)}>
                {["Débutant", "Intermédiaire", "Avancé"].map(o => <option key={o}>{o}</option>)}
              </select>
            </div>
          </div>
          <div className="prog-row">
            <div><label className="prog-label">JOURS / SEMAINE</label>
              <select className="prog-select" value={form.days} onChange={e => set("days", e.target.value)}>
                {["2", "3", "4", "5", "6"].map(o => <option key={o}>{o}</option>)}
              </select>
            </div>
            <div><label className="prog-label">ÉQUIPEMENT</label>
              <select className="prog-select" value={form.equipment} onChange={e => set("equipment", e.target.value)}>
                {["Salle complète", "Haltères seulement", "Barre + disques", "Poids du corps", "Machines guidées"].map(o => <option key={o}>{o}</option>)}
              </select>
            </div>
          </div>
          <div><label className="prog-label">CONTRAINTES (optionnel)</label>
            <textarea className="prog-textarea" placeholder="Ex : douleur au genou, focus sur les épaules..." value={form.constraints} onChange={e => set("constraints", e.target.value)} />
          </div>
          <button className="btn btn-primary" onClick={generate} disabled={loading} style={{ width: "fit-content" }}>
            {loading ? "Génération..." : "⚡ Générer mon programme"}
          </button>
        </div>
      </div>
      {loading && <div className="ai-output"><div className="dot-pulse"><span /><span /><span /> <span style={{ marginLeft: 8, color: T.textMuted }}>L'IA construit ton programme...</span></div></div>}
      {output && <div className="ai-output">{output}</div>}
    </>
  );
}

// ─── TRACKER ─────────────────────────────────────────────────────────────────
function TrackerTab({ sessions, addSession, usage, triggerPaywall, profile, sessionsLoading }) {
  const [showNew, setShowNew] = useState(false);
  const totalVol = sessions.reduce((acc, s) => acc + s.exercises.reduce((a, e) =>
    a + e.sets.reduce((x, set) => x + (parseFloat(set.weight) || 0) * (parseInt(set.reps) || 0), 0), 0), 0);
  const remaining = usage.remaining("sessions");

  const handleNew = () => {
    if (!usage.canUse("sessions")) {
      triggerPaywall(`Tu as atteint la limite de ${FREE_LIMITS.sessions} séances en version gratuite.`);
      return;
    }
    setShowNew(true);
  };

  if (sessionsLoading) return (
    <div className="empty"><div className="dot-pulse" style={{ justifyContent: "center" }}><span /><span /><span /></div><div style={{ marginTop: 12 }}>Chargement des séances...</div></div>
  );

  return (
    <>
      <h2 className="section-title">SUIVI DES SÉANCES</h2>
      <p className="section-sub">
        Enregistre et suis ta progression ·{" "}
        {usage.isPro
          ? <span style={{ color: T.gold }}>illimité ⚡</span>
          : <span style={{ color: remaining === 0 ? T.red : T.textMuted }}>{remaining} séance{remaining > 1 ? "s" : ""} gratuite{remaining > 1 ? "s" : ""} restante{remaining > 1 ? "s" : ""}</span>
        }
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 24 }}>
        {[
          { label: "SÉANCES", val: sessions.length },
          { label: "SÉRIES TOTALES", val: sessions.reduce((a, s) => a + s.exercises.reduce((b, e) => b + e.sets.length, 0), 0) },
          { label: "VOLUME TOTAL (kg)", val: Math.round(totalVol).toLocaleString() },
        ].map(s => (
          <div key={s.label} className="card" style={{ textAlign: "center" }}>
            <div style={{ fontSize: 28, fontFamily: "'DM Sans'", fontWeight: 700, color: T.accent }}>{s.val}</div>
            <div style={{ fontSize: 11, color: T.textMuted, marginTop: 2 }}>{s.label}</div>
          </div>
        ))}
      </div>
      <button className="btn btn-primary" style={{ marginBottom: 20 }} onClick={handleNew}>+ Nouvelle séance</button>
      <div className="session-list">
        {sessions.length === 0 && <div className="empty"><div className="empty-icon">💪</div>Aucune séance enregistrée</div>}
        {sessions.map((s, i) => (
          <div key={i} className="session-card">
            <div className="session-header">
              <div><div className="session-title">{s.name}</div><div className="session-date">{s.date} · {s.exercises.length} exercice(s)</div></div>
              <div className="stat-chip">Volume : <span>{Math.round(s.exercises.reduce((a, e) => a + e.sets.reduce((x, set) => x + (parseFloat(set.weight) || 0) * (parseInt(set.reps) || 0), 0), 0))} kg</span></div>
            </div>
            {s.exercises.map((ex, j) => (
              <div key={j} style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: T.accent, marginBottom: 4 }}>{ex.name}</div>
                {ex.sets.map((set, k) => (
                  <div key={k} style={{ display: "flex", gap: 12, fontSize: 12, color: T.textMuted, padding: "2px 0" }}>
                    <span>Série {k + 1}</span>
                    <span style={{ color: T.text }}>{set.weight}kg × {set.reps} reps</span>
                    {set.note && <span>— {set.note}</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
      {showNew && <NewSessionModal
        onClose={() => setShowNew(false)}
        onSave={s => { usage.increment("sessions"); addSession(s); setShowNew(false); }}
        profile={profile}
      />}
    </>
  );
}

function NewSessionModal({ onClose, onSave, profile }) {
  const [name, setName] = useState("Séance du " + new Date().toLocaleDateString("fr-FR"));
  const [exercises, setExercises] = useState([{ name: "", sets: [{ weight: "", reps: "", note: "" }] }]);
  const addEx = () => setExercises(e => [...e, { name: "", sets: [{ weight: "", reps: "", note: "" }] }]);
  const removeEx = (i) => setExercises(e => e.filter((_, j) => j !== i));

  const setExName = (i, v) => {
    const exData = EXERCISES.find(e => e.name === v);
    const load = exData ? estimateLoad(exData, profile) : null;
    setExercises(e => e.map((ex, j) => j === i ? {
      ...ex,
      name: v,
      // pré-remplit la première série vide avec la charge suggérée, sans écraser une saisie existante
      sets: ex.sets.map((s, k) => (k === 0 && !s.weight && load) ? { ...s, weight: String(load.weight), reps: s.reps || load.reps.split("-")[0] } : s)
    } : ex));
  };

  const addSet = (i) => setExercises(e => e.map((ex, j) => {
    if (j !== i) return ex;
    const exData = EXERCISES.find(d => d.name === ex.name);
    const load = exData ? estimateLoad(exData, profile) : null;
    return { ...ex, sets: [...ex.sets, { weight: load ? String(load.weight) : "", reps: load ? load.reps.split("-")[0] : "", note: "" }] };
  }));
  const removeSet = (i, k) => setExercises(e => e.map((ex, j) => j === i ? { ...ex, sets: ex.sets.filter((_, l) => l !== k) } : ex));
  const setSetVal = (i, k, field, v) => setExercises(e => e.map((ex, j) => j === i ? { ...ex, sets: ex.sets.map((s, l) => l === k ? { ...s, [field]: v } : s) } : ex));
  const save = () => { const f = exercises.filter(e => e.name.trim()); if (!f.length) return; onSave({ name, date: new Date().toLocaleDateString("fr-FR"), exercises: f }); };

  const hasProfileData = profile?.bodyWeight || Object.keys(profile?.oneRMs || {}).length > 0;

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
        <div className="modal-title">NOUVELLE SÉANCE</div>
        {hasProfileData && (
          <div style={{ fontSize: 12, color: T.accent, marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}>
            🏋️ Charges pré-remplies selon ton profil — modifie-les librement.
          </div>
        )}
        <input className="search-input" value={name} onChange={e => setName(e.target.value)} style={{ marginBottom: 16 }} />
        {exercises.map((ex, i) => (
          <div key={i} className="card-sm" style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              <select className="prog-select" style={{ flex: 1 }} value={ex.name} onChange={e => setExName(i, e.target.value)}>
                <option value="">— Choisir un exercice —</option>
                {EXERCISES.map(e => <option key={e.id} value={e.name}>{e.name}</option>)}
              </select>
              <button className="btn btn-ghost" style={{ padding: "6px 10px" }} onClick={() => removeEx(i)}>✕</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 70px 70px 1fr", gap: 6, marginBottom: 6, fontSize: 11, color: T.textMuted }}>
              <span /><span style={{ textAlign: "center" }}>POIDS kg</span><span style={{ textAlign: "center" }}>REPS</span><span>NOTE</span>
            </div>
            {ex.sets.map((s, k) => (
              <div key={k} style={{ display: "grid", gridTemplateColumns: "1fr 70px 70px 1fr auto", gap: 6, marginBottom: 6, alignItems: "center" }}>
                <span style={{ fontSize: 12, color: T.textMuted }}>Série {k + 1}</span>
                <input className="mini-input" type="number" placeholder="0" value={s.weight} onChange={e => setSetVal(i, k, "weight", e.target.value)} />
                <input className="mini-input" type="number" placeholder="0" value={s.reps} onChange={e => setSetVal(i, k, "reps", e.target.value)} />
                <input className="mini-input" style={{ textAlign: "left" }} placeholder="note..." value={s.note} onChange={e => setSetVal(i, k, "note", e.target.value)} />
                <button onClick={() => removeSet(i, k)} style={{ background: "none", border: "none", color: T.textMuted, cursor: "pointer" }}>✕</button>
              </div>
            ))}
            <button className="btn btn-ghost" style={{ fontSize: 12, padding: "5px 12px" }} onClick={() => addSet(i)}>+ Série</button>
          </div>
        ))}
        <button className="btn btn-ghost" style={{ width: "100%", marginBottom: 16 }} onClick={addEx}>+ Exercice</button>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="btn btn-ghost" onClick={onClose} style={{ flex: 1 }}>Annuler</button>
          <button className="btn btn-primary" onClick={save} style={{ flex: 2 }}>💾 Enregistrer</button>
        </div>
      </div>
    </div>
  );
}

// ─── COACH ───────────────────────────────────────────────────────────────────
// ─── PROGRESSION (streaks, badges, graphiques) ──────────────────────────────
function ProgressTab({ sessions, badges, streaks, isPro, triggerPaywall }) {
  const [chartExercise, setChartExercise] = useState(null);
  const { volumePerSession, loadPerExerciseMap } = buildProgressionData(sessions);
  const { records } = computePersonalRecords(sessions);
  const unlockedCount = badges.filter(b => b.unlocked).length;

  const exercisesWithData = Object.keys(loadPerExerciseMap);
  const activeExercise = chartExercise && loadPerExerciseMap[chartExercise] ? chartExercise : exercisesWithData[0];

  if (sessions.length === 0) {
    return (
      <>
        <h2 className="section-title">PROGRESSION</h2>
        <p className="section-sub">Tes statistiques, streaks, badges et graphiques de progression</p>
        <div className="empty">
          <div className="empty-icon">📈</div>
          Aucune donnée pour le moment.<br />
          <span style={{ fontSize: 12 }}>Enregistre ta première séance pour voir ta progression ici.</span>
        </div>
      </>
    );
  }

  return (
    <>
      <h2 className="section-title">PROGRESSION</h2>
      <p className="section-sub">Tes statistiques, streaks, badges et graphiques de progression</p>

      {/* STREAK HERO */}
      <div className="streak-hero">
        <div className="streak-flame">🔥</div>
        <div>
          <div className="streak-num">{streaks.current}</div>
          <div className="streak-label">jour{streaks.current > 1 ? "s" : ""} de suite</div>
        </div>
        <div style={{ flex: 1 }} />
        <div className="streak-best">Record personnel : <span>{streaks.best} jour{streaks.best > 1 ? "s" : ""}</span></div>
      </div>

      {/* VOLUME CHART */}
      {isPro ? (
        <div className="chart-card">
          <div className="chart-title">📊 Volume total par séance (kg)</div>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={volumePerSession}>
              <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
              <XAxis dataKey="date" tick={{ fill: T.textMuted, fontSize: 11 }} />
              <YAxis tick={{ fill: T.textMuted, fontSize: 11 }} />
              <Tooltip contentStyle={{ background: T.surfaceUp, border: `1px solid ${T.border}`, borderRadius: 8, fontSize: 12 }} labelStyle={{ color: T.text }} />
              <Line type="monotone" dataKey="volume" stroke={T.accent} strokeWidth={2} dot={{ fill: T.accent, r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="paywall" style={{ marginTop: 0, marginBottom: 20, padding: "24px" }}>
          <div className="paywall-icon">📊</div>
          <div className="paywall-title" style={{ fontSize: 18 }}>Graphiques réservés à PRO</div>
          <div className="paywall-sub" style={{ marginBottom: 16 }}>Débloque les courbes de volume et de charge par exercice pour suivre ta progression dans le détail.</div>
          <button className="btn btn-pro" onClick={() => triggerPaywall("Les graphiques de progression sont une fonctionnalité PRO.")}>⚡ Passer à PRO</button>
        </div>
      )}

      {/* PER-EXERCISE LOAD CHART */}
      {isPro && exercisesWithData.length > 0 && (
        <div className="chart-card">
          <div className="chart-title">🏋️ Charge max par séance</div>
          <div className="filters" style={{ marginBottom: 16 }}>
            {exercisesWithData.map(name => (
              <button key={name} className={`filter-btn ${activeExercise === name ? "active" : ""}`} onClick={() => setChartExercise(name)}>{name}</button>
            ))}
          </div>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={loadPerExerciseMap[activeExercise] || []}>
              <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
              <XAxis dataKey="date" tick={{ fill: T.textMuted, fontSize: 11 }} />
              <YAxis tick={{ fill: T.textMuted, fontSize: 11 }} domain={["auto", "auto"]} />
              <Tooltip contentStyle={{ background: T.surfaceUp, border: `1px solid ${T.border}`, borderRadius: 8, fontSize: 12 }} labelStyle={{ color: T.text }} formatter={(v) => [`${v} kg`, "Charge max"]} />
              <Line type="monotone" dataKey="weight" stroke={T.gold} strokeWidth={2} dot={{ fill: T.gold, r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* PERSONAL RECORDS */}
      {Object.keys(records).length > 0 && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="chart-title">🏆 Records personnels</div>
          <div className="pr-list">
            {Object.entries(records).map(([name, r]) => (
              <div key={name} className="pr-row">
                <span>{name}</span>
                <span><span className="pr-weight">{r.weight} kg</span> <span style={{ color: T.textMuted }}>× {r.reps} reps · {r.date}</span></span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BADGES */}
      <div className="card">
        <div className="chart-title">🎖️ Badges <span style={{ color: T.textMuted, fontWeight: 400, fontSize: 12 }}>({unlockedCount}/{badges.length} débloqués)</span></div>
        <div className="badge-grid">
          {badges.map(b => (
            <div key={b.id} className={`badge-card ${b.unlocked ? "unlocked" : "locked"}`} title={b.desc}>
              <div className="badge-card-icon">{b.icon}</div>
              <div className="badge-card-label">{b.label}</div>
              <div className="badge-card-desc">{b.desc}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function CoachTab({ usage, triggerPaywall, sessions, profile }) {
  const [messages, setMessages] = useState([
    { role: "ai", text: "Salut ! Je suis ton coach IA. Pose-moi n'importe quelle question sur l'entraînement, la nutrition ou la récupération 💪" }
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const chatRef = useRef();
  const remaining = usage.remaining("chatMessages");

  useEffect(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, [messages]);

  const send = async () => {
    const text = input.trim();
    if (!text || loading) return;
    if (!usage.canUse("chatMessages")) {
      triggerPaywall(`Tu as utilisé tes ${FREE_LIMITS.chatMessages} messages gratuits ce mois-ci.`);
      return;
    }
    setInput("");
    usage.increment("chatMessages");
    const newMessages = [...messages, { role: "user", text }];
    setMessages(newMessages);
    setLoading(true);
    const history = newMessages.slice(1).map(m => ({ role: m.role === "user" ? "user" : "assistant", content: m.text }));
    try {
      const performanceContext = analyzePerformanceTrend(sessions || []);
      const profileLine = profile?.bodyWeight ? `Poids de corps : ${profile.bodyWeight}kg, niveau ${profile.level}.` : "Profil physique non renseigné.";
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6", max_tokens: 1000,
          system: `Tu es FORGE, un coach sportif expert, bienveillant et motivant. Tu réponds en français, de façon concise et pratique.

Contexte sur la personne (utilise-le uniquement si la question s'y prête, ne le récite pas systématiquement) :
${profileLine}
Tendances de performance récentes (basées sur son historique de séances réel) :
${performanceContext}

Si la personne pose une question liée à sa progression, ses charges, ou si tu détectes une stagnation/régression dans les tendances ci-dessus, adapte ton conseil en conséquence (ex: suggérer un palier de décharge en cas de stagnation prolongée, féliciter et encourager une augmentation progressive en cas de progression nette, recommander du repos en cas de régression qui suggère une fatigue accumulée).`,
          messages: history
        })
      });
      const data = await res.json();
      setMessages(m => [...m, { role: "ai", text: data.content?.map(b => b.text || "").join("") || "Erreur." }]);
    } catch { setMessages(m => [...m, { role: "ai", text: "Erreur de connexion." }]); }
    setLoading(false);
  };

  const SUGGESTIONS = ["Comment progresser en squat ?", "Programme débutant 3j/sem ?", "Que manger avant une séance ?", "Comment éviter le surentraînement ?"];

  return (
    <>
      <h2 className="section-title">COACH IA</h2>
      <p className="section-sub">
        Conseils personnalisés en temps réel ·{" "}
        {usage.isPro
          ? <span style={{ color: T.gold }}>illimité ⚡</span>
          : <span style={{ color: remaining === 0 ? T.red : T.textMuted }}>{remaining} message{remaining > 1 ? "s" : ""} gratuit{remaining > 1 ? "s" : ""} restant{remaining > 1 ? "s" : ""}</span>
        }
      </p>
      {messages.length === 1 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          {SUGGESTIONS.map(s => <button key={s} className="filter-btn" onClick={() => setInput(s)}>{s}</button>)}
        </div>
      )}
      <div className="chat-box" ref={chatRef}>
        {messages.map((m, i) => <div key={i} className={`msg ${m.role === "user" ? "msg-user" : "msg-ai"}`}>{m.text}</div>)}
        {loading && <div className="msg msg-ai"><div className="dot-pulse"><span /><span /><span /></div></div>}
      </div>
      <div className="chat-input-row">
        <input className="chat-input" placeholder={remaining === 0 && !usage.isPro ? "Limite atteinte — passe à PRO" : "Pose ta question..."} value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === "Enter" && send()} />
        <button className="btn btn-primary" onClick={send} disabled={loading || !input.trim()}>Envoyer</button>
      </div>
    </>
  );
}

// ─── PRICING PAGE ─────────────────────────────────────────────────────────────
function PricingTab({ isPro, onUpgrade }) {
  const free = [
    { on: true, label: "Base d'exercices complète" },
    { on: true, label: `${FREE_LIMITS.programs} programme IA / mois` },
    { on: true, label: `${FREE_LIMITS.sessions} séances enregistrées` },
    { on: true, label: `${FREE_LIMITS.chatMessages} messages coach IA` },
    { on: false, label: "Programmes illimités" },
    { on: false, label: "Séances & historique illimités" },
    { on: false, label: "Coach IA illimité" },
    { on: false, label: "Graphiques de progression" },
    { on: false, label: "Export PDF" },
  ];
  const pro = [
    { on: true, label: "Base d'exercices complète" },
    { on: true, label: "Programmes IA illimités" },
    { on: true, label: "Séances & historique illimités" },
    { on: true, label: "Coach IA illimité" },
    { on: true, label: "Graphiques de progression" },
    { on: true, label: "Export PDF du programme" },
    { on: true, label: "Support prioritaire" },
    { on: true, label: "Nouvelles fonctionnalités en avant-première" },
  ];

  return (
    <>
      <h2 className="section-title">TARIFS</h2>
      <p className="section-sub">Simple et transparent — commence gratuitement, passe PRO quand tu es prêt</p>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 40, maxWidth: 700 }}>
        <div className="card">
          <div style={{ fontFamily: "'DM Sans'", fontWeight: 700, fontSize: 22, marginBottom: 4 }}>GRATUIT</div>
          <div style={{ fontSize: 36, fontWeight: 700, color: T.accent, marginBottom: 2 }}>0€</div>
          <div style={{ fontSize: 12, color: T.textMuted, marginBottom: 20 }}>pour toujours</div>
          {free.map((f, i) => (
            <div key={i} style={{ display: "flex", gap: 8, fontSize: 13, padding: "5px 0", color: f.on ? T.text : T.textMuted, borderBottom: `1px solid ${T.border}30` }}>
              <span style={{ color: f.on ? T.accent : T.border }}>{f.on ? "✓" : "–"}</span>{f.label}
            </div>
          ))}
          <button className="btn btn-ghost" style={{ width: "100%", marginTop: 20 }} disabled>Plan actuel</button>
        </div>

        <div className="card" style={{ border: `1px solid ${T.gold}`, background: "linear-gradient(135deg, #1a1500, #13131A)", position: "relative" }}>
          <div style={{ position: "absolute", top: -12, left: "50%", transform: "translateX(-50%)", background: T.gold, color: "#000", fontSize: 10, fontWeight: 700, padding: "3px 14px", borderRadius: 20, whiteSpace: "nowrap" }}>PLUS POPULAIRE</div>
          <div style={{ fontFamily: "'DM Sans'", fontWeight: 700, fontSize: 22, color: T.gold, marginBottom: 4 }}>PRO</div>
          <div style={{ fontSize: 36, fontWeight: 700, color: T.gold, marginBottom: 2 }}>9,99€</div>
          <div style={{ fontSize: 12, color: T.textMuted, marginBottom: 4 }}>par mois</div>
          <div style={{ fontSize: 12, color: T.accent, marginBottom: 20 }}>ou 79,99€/an — économise 40€</div>
          {pro.map((f, i) => (
            <div key={i} style={{ display: "flex", gap: 8, fontSize: 13, padding: "5px 0", color: T.text, borderBottom: `1px solid ${T.border}30` }}>
              <span style={{ color: T.accent }}>✓</span>{f.label}
            </div>
          ))}
          {isPro
            ? <button className="btn btn-pro" style={{ width: "100%", marginTop: 20 }} disabled>✓ Plan actif</button>
            : <button className="btn btn-pro" style={{ width: "100%", marginTop: 20 }} onClick={onUpgrade}>⚡ Passer à PRO</button>
          }
        </div>
      </div>

      <div className="card" style={{ maxWidth: 700 }}>
        <div style={{ fontFamily: "'DM Sans'", fontWeight: 700, fontSize: 20, marginBottom: 16 }}>FOIRE AUX QUESTIONS</div>
        {[
          { q: "Puis-je annuler à tout moment ?", r: "Oui, sans engagement. L'annulation prend effet à la fin de la période en cours." },
          { q: "Mes données sont-elles conservées si je passe au gratuit ?", r: "Oui, toutes tes séances et programmes restent accessibles, mais tu ne pourras plus en créer de nouveaux au-delà des limites gratuites." },
          { q: "Y a-t-il un essai gratuit du plan PRO ?", r: "Le plan gratuit te permet de tester toutes les fonctionnalités avec des limites. Pas besoin de CB pour démarrer." },
        ].map((f, i) => (
          <div key={i} style={{ borderBottom: `1px solid ${T.border}`, padding: "14px 0" }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>{f.q}</div>
            <div style={{ fontSize: 13, color: T.textMuted, lineHeight: 1.6 }}>{f.r}</div>
          </div>
        ))}
      </div>
    </>
  );
}

// ─── PROFILE ──────────────────────────────────────────────────────────────────
// Liste des exercices "porteurs" pour lesquels un 1RM a du sens (charge externe).
const LOADABLE_EXERCISES = EXERCISES.filter(e => e.bwRatio !== null);

function ProfileTab({ profile, updateProfile, setOneRM }) {
  return (
    <>
      <h2 className="section-title">PROFIL</h2>
      <p className="section-sub">Renseigne tes infos pour obtenir des charges suggérées personnalisées dans les exercices et les séances</p>

      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ fontFamily: "'DM Sans'", fontWeight: 700, fontSize: 18, marginBottom: 16 }}>INFOS GÉNÉRALES</div>
        <div className="prog-row">
          <div>
            <label className="prog-label">POIDS DE CORPS (kg)</label>
            <input
              className="prog-select"
              type="number"
              placeholder="Ex : 75"
              value={profile.bodyWeight}
              onChange={e => updateProfile({ bodyWeight: e.target.value })}
            />
          </div>
          <div>
            <label className="prog-label">NIVEAU GLOBAL</label>
            <select className="prog-select" value={profile.level} onChange={e => updateProfile({ level: e.target.value })}>
              {["débutant", "intermédiaire", "avancé"].map(l => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
        </div>
        <div style={{ fontSize: 12, color: T.textMuted, marginTop: 12, lineHeight: 1.5 }}>
          Utilisé pour estimer une charge quand tu n'as pas renseigné de 1RM pour un exercice donné.
        </div>
      </div>

      <div className="card">
        <div style={{ fontFamily: "'DM Sans'", fontWeight: 700, fontSize: 18, marginBottom: 4 }}>CHARGES MAXIMALES (1RM)</div>
        <div style={{ fontSize: 12, color: T.textMuted, marginBottom: 16, lineHeight: 1.5 }}>
          Optionnel mais recommandé : ton 1RM (charge max sur une répétition) donne des suggestions bien plus précises que l'estimation par niveau. Laisse vide si tu ne connais pas.
        </div>
        <div style={{ display: "grid", gap: 10 }}>
          {LOADABLE_EXERCISES.map(ex => (
            <div key={ex.id} style={{ display: "grid", gridTemplateColumns: "1fr 100px", gap: 10, alignItems: "center" }}>
              <span style={{ fontSize: 13 }}>{ex.name}</span>
              <div style={{ position: "relative" }}>
                <input
                  className="mini-input"
                  type="number"
                  placeholder="kg"
                  value={profile.oneRMs?.[ex.id] || ""}
                  onChange={e => setOneRM(ex.id, e.target.value)}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card-sm" style={{ marginTop: 20, fontSize: 12, color: T.textMuted, lineHeight: 1.6 }}>
        💡 <strong style={{ color: T.text }}>Comment ça marche :</strong> si tu renseignes un 1RM pour un exercice, la charge suggérée est calculée comme un pourcentage de ce 1RM selon l'objectif choisi dans le générateur de programme. Sans 1RM, l'app estime une charge à partir de ton poids de corps et de ton niveau global — une approximation utile pour démarrer, à ajuster selon ton ressenti.
      </div>
    </>
  );
}
