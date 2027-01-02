  // The concierge conversation: cAddi asks back until the draft is ready;
  // a finished draft is a card you TAP to open the pre-filled screen.
  const routeAction = (a) => {
    if (!a) return;
    if (a.action === "create_tournament") go("create", { params: { prefill: a } });
    else if (a.action === "quick_round") go("round", { params: { courseQuery: a.courseQuery } });
    else if (a.action === "join") go("join", { params: { code: a.code } });
    else if (a.action === "watch") go("board", { code: a.code });
    else if (a.action === "open_groups") go("groups");
  };

  const send = async (text) => {
    const t = (text ?? ask).trim();
    if (!t || askBusy) return;
    setAsk(""); setAskBusy(true);
    const next = [...convo, { role: "user", content: t }];
    setConvo(next);
    try {
      const persona = (() => { try { return localStorage.getItem("toto-caddi-persona") || "needle"; } catch { return "needle"; } })();
      const out = await api("/api/caddi/converse", {
        method: "POST",
        body: JSON.stringify({ messages: next.map((m) => ({ role: m.role, content: m.content })), draft, persona }),
      });
      setDraft(out.draft || {});
      // Codes route straight through — no card needed for "join 48213".
      if (out.complete && (out.action?.action === "join" || out.action?.action === "watch")) {
        setConvo((c) => [...c, { role: "assistant", content: out.say }]);
        routeAction(out.action);
      } else {
        setConvo((c) => [...c, { role: "assistant", content: out.say, action: out.complete ? out.action : null }]);
        if (status.voice) speak(out.say, { onEnded: (played) => {
          if (played && autoLoop.current && srSupported && !out.complete) listen(true);
        } });
      }
    } catch (e) {
      setConvo((c) => [...c, { role: "assistant",
        content: e.message?.includes("configured")
          ? "My brain isn't plugged in yet — the buttons below still work."
          : "One second — didn't catch that. Try again." }]);
      autoLoop.current = false;
    }
    setAskBusy(false);
  };

  const listen = (auto = false) => {
    startListening({ auto,
      onInterim: (t) => setAsk(t),
      onFinal: (t) => { if (t) { autoLoop.current = true; send(t); } else autoLoop.current = false; } });
  };

  const draftCard = (a) => {
    if (!a) return null;
    if (a.action === "create_tournament") {
      const days = (a.days || []).map((d, i) =>
        `Day ${i + 1}: ${d.scoring === "stroke" ? "Stroke" : "Match"} · ${d.format === "scramble" ? "Scramble" : "Singles"}${d.count ? ` · ${d.count}` : ""}`);
      return (
        <button className="draftcard" onClick={() => routeAction(a)}>
          <b>🏆 {a.name || "New tournament"}</b>
          {(a.teamA || a.teamB) && <p>{a.teamA || "Team A"} vs {a.teamB || "Team B"}</p>}
          {days.map((d) => <p key={d}>{d}</p>)}
          <span className="draftgo">Open setup — everything's filled in ›</span>
        </button>
      );
    }
    if (a.action === "quick_round") {
      return (
        <button className="draftcard" onClick={() => routeAction(a)}>
          <b>⛳ Quick round{a.courseQuery ? ` · ${a.courseQuery}` : ""}</b>
          <span className="draftgo">Tee off ›</span>
        </button>
      );
    }
    if (a.action === "create_season") {
      return (
        <button className="draftcard" onClick={async () => {
          try {
            const r = await groupsApi.mine();
            const gs = r.groups || [];
            if (!gs.length) { setConvo((c) => [...c, { role: "assistant", content: "You need a group first — say 'open groups' and make one, then we'll start the season." }]); return; }
            if (gs.length === 1) {
              await groupsApi.createComp(gs[0].id, { name: a.name, scoring: { mode: a.mode, n: a.n }, endsOn: a.endsOn || null });
              setConvo((c) => [...c, { role: "assistant", content: `${a.name} is live in ${gs[0].name}. Every round posted there counts now.` }]);
            } else setSeasonPick({ action: a, groups: gs });
          } catch (e) { setConvo((c) => [...c, { role: "assistant", content: e.message || "Couldn't start the season." }]); }
        }}>
          <b>🏆 {a.name}</b>
          <p>{a.mode === "cumulative" ? "every round counts" : `best ${a.n ?? 10} rounds count`} · net stableford{a.endsOn ? ` · to ${a.endsOn}` : ""}</p>
          <span className="draftgo">Start the season ›</span>
        </button>
      );
    }
    if (a.action === "set_goal") {
      return (
        <button className="draftcard" onClick={async () => {
          try {
            await goalsApi.create(a);
            const g = await goalsApi.list();
            setGoals(Array.isArray(g) ? g : []);
            setConvo((c) => [...c, { role: "assistant", content: "Locked in. I'll hold you to it — every round." }]);
          } catch (e) {
            setConvo((c) => [...c, { role: "assistant", content: e.message || "Couldn't save that goal." }]);
          }
        }}>
          <b>🎯 {a.title}</b>
          <p>{a.direction === "over" ? "over" : a.direction === "reach" ? "reach" : "under"} {a.target ?? "—"}{a.horizon ? ` · by ${a.horizon}` : ""}</p>
          <span className="draftgo">Set this goal ›</span>
        </button>
      );
    }
    return null;
  };

import { useEffect, useState, useCallback, useRef } from "react";
import { useUser } from "@clerk/clerk-react";
import { useApi, useRoundsApi, useGroupsApi, useGoalsApi } from "../api.js";
import { useNav } from "../store.jsx";
import { Spinner, Wordmark } from "../components.jsx";
import InstallPrompt, { InstallButton } from "../components/InstallPrompt.jsx";
import { getRecent } from "../lib/recent.js";
import SoulOrb from "../components/SoulOrb.jsx";
import { buildSoul } from "../lib/soul.js";
import { useCaddiVoice, useCaddiStatus } from "../lib/voice.js";
import { soundOn, setSoundOn } from "../lib/sound.js";
import { hasUnseen } from "./Notifications.jsx";
import { enablePush, notifGranted } from "../lib/push.js";
import { usePullToRefresh, pullIndicatorStyle } from "../lib/usePullToRefresh.js";

// Home v2 — one card, one conversation. A smart hero (continue the live
// thing, else start a quick round), the cAddi bar as the front door for
// everything else, and one unified "Your golf" list. cAddi parses the ask
// server-side and opens the matching screen PRE-FILLED — it never creates.
// The neuron ticker: a window two cards tall; the column glides up one card
// at a time, the next card entering from below. No blinking, no remounting
// of what's visible — after each glide the list shifts and the transform
// resets with the transition off, so the frame is pixel-identical.
function SoulTicker({ pills, onOpen }) {
  const [idx, setIdx] = useState(0);
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (pills.length <= 2) return;
    const t = setInterval(() => {
      setGo(true);
      setTimeout(() => { setGo(false); setIdx((v) => (v + 1) % pills.length); }, 600);
    }, 3600);
    return () => clearInterval(t);
  }, [pills.length]);
  if (!pills.length) return null;
  const show = pills.length > 2 ? [0, 1, 2].map((k) => pills[(idx + k) % pills.length]) : pills;
  return (
    <div className={`soulticker${pills.length <= 2 ? " short" : ""}`}>
      <div className={`soulticker-col${go ? " go" : ""}`}>
        {show.map((n, i) => (
          <button key={`${n.key}-${idx + i}`} className="soulcard" onClick={() => onOpen(n.ask)}>
            <span className={`souldot ${n.valence}`} />
            <span className="soulcard-t">{n.pill}</span>
            <span className="soulcard-c">›</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function fmtDate(d) {
  if (!d) return "";
  try { return new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" }); }
  catch { return ""; }
}
const vsParLabel = (v) => (v == null ? "" : v === 0 ? "E" : v > 0 ? `+${v}` : `${v}`);

function TournamentRow({ t, sub, onOpen, onDelete }) {
  const [pos, setPos] = useState(0);
  const [drag, setDrag] = useState(0);
  const startX = useRef(null);
  const moved = useRef(false);
  const x = Math.max(-88, Math.min(0, pos + drag));
  return (
    <div style={{ position: "relative", marginBottom: 11, borderRadius: 16, overflow: "hidden" }}>
      {onDelete && (
        <button onClick={onDelete}
          style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 88, background: "#D9534F",
            color: "#fff", border: "none", fontWeight: 800, fontSize: 14, cursor: "pointer" }}>Delete</button>
      )}
      <div className="act" role="button" tabIndex={0}
        style={{ marginBottom: 0, position: "relative", transform: `translateX(${x}px)`,
          transition: startX.current == null ? "transform .2s ease" : "none" }}
        onTouchStart={(e) => { if (!onDelete) return; startX.current = e.touches[0].clientX; moved.current = false; }}
        onTouchMove={(e) => { if (startX.current == null) return; const d = e.touches[0].clientX - startX.current; if (Math.abs(d) > 6) moved.current = true; setDrag(d); }}
        onTouchEnd={() => { const open = pos + drag < -44; setPos(open ? -88 : 0); setDrag(0); startX.current = null; }}
        onClick={() => { if (moved.current) return; if (pos < 0) { setPos(0); } else { onOpen(); } }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <b style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.title}</b>
          <span className="muted" style={{ fontSize: 11.5, fontWeight: 600, flex: "0 0 auto" }}>{fmtDate(t.date)}</span>
        </div>
        <p>{sub}</p>
      </div>
    </div>
  );
}

export default function Home() {
  const api = useApi();
  const rounds = useRoundsApi();
  const goalsApi = useGoalsApi();
  const groupsApi = useGroupsApi();
  const { user } = useUser();
  const { go } = useNav();
  const [items, setItems] = useState(null);   // unified "Your golf" list
  const [gstats, setGstats] = useState(null);  // soul input
  const [ghcp, setGhcp] = useState(null);
  const [goals, setGoals] = useState([]);      // the contract
  const [seasonPick, setSeasonPick] = useState(null); // {action, groups} when >1 group
  const askRef = useRef(null);
  useEffect(() => {
    rounds.stats().then((r) => { setGstats(r?.stats || null); setGhcp(r?.handicap?.index ?? null); }).catch(() => {});
    goalsApi.list().then((g) => setGoals(Array.isArray(g) ? g : [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [mineIds, setMineIds] = useState(new Set());
  const [snd, setSnd] = useState(soundOn());
  const [ask, setAsk] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const convoRef = useRef(null);
  const PROMPTS = ["Set a goal", "Set up a tournament", "Play a quick round", "Join with a code"];
  const [pIdx, setPIdx] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPIdx((i) => (i + 1) % PROMPTS.length), 2600);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [convo, setConvo] = useState([]);     // the concierge conversation
  const [draft, setDraft] = useState({});     // the growing setup draft
  const autoLoop = useRef(false);
  const listen = (auto = false) => {
    let heard = ""; // iOS often never marks a result final — keep the interim
    startListening({ auto,
      onInterim: (t) => { heard = t; setAsk(t); },
      onFinal: (t) => { autoLoop.current = false; const q = (t || heard).trim(); if (q) send(q); } });
  };
  const padRef = useRef(null);
  const status = useCaddiStatus(api);
  const { srSupported, listening, startListening, stopListening, voiceOn, setVoiceOn,
          speak, primeAudio } = useCaddiVoice();
  const recent = getRecent()[0] || null;
  const first = user?.firstName || "there";
  const hour = new Date().getHours();
  const daypart = hour < 5 ? "Evening" : hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";

  useEffect(() => {
    padRef.current?.scrollTo?.({ top: padRef.current.scrollHeight, behavior: "smooth" });
  }, [convo]);

  const toggleSound = () => { const v = !snd; setSoundOn(v); setSnd(v); };

  const retries = useRef(0);
  const load = useCallback(() => {
    Promise.allSettled([
      api("/api/organizer/tournaments"),
      api("/api/player/tournaments"),
      rounds.mine(),
      groupsApi.mine(),
    ]).then(([o, p, r, g]) => {
      // Early-session fetches can all fail (auth token settling, rate limits):
      // keep the spinner and retry instead of showing an empty state.
      if ([o, p, r, g].every((x) => x.status === "rejected")) {
        if (retries.current < 3) { retries.current++; setTimeout(load, 1500 * retries.current); }
        return;
      }
      retries.current = 0;
      const own = o.status === "fulfilled" ? o.value || [] : [];
      const joined = p.status === "fulfilled" ? p.value || [] : [];
      const myRounds = r.status === "fulfilled" ? r.value.rounds || [] : [];
      const myGroups = g.status === "fulfilled" ? g.value.groups || [] : [];
      setMineIds(new Set(own.map((t) => t.id)));
      const rows = [
        ...own.map((t) => ({ kind: "tournament", id: `t${t.id}`, date: t.created_at, title: t.name,
          sub: `${t.team_a_name} vs ${t.team_b_name} · code ${t.code}`, open: () => go("hub", { code: t.code }), t })),
        ...joined.filter((j) => !own.some((x) => x.id === j.id)).map((t) => ({ kind: "playing", id: `p${t.id}`,
          date: t.created_at, title: t.name, sub: `Playing · ${t.team_a_name} vs ${t.team_b_name}`,
          open: () => go("board", { code: t.code }) })),
        ...myRounds.slice(0, 5).map((rr) => ({ kind: "round", id: `r${rr.id}`, date: rr.started_at,
          title: `⛳ ${rr.course_name || "Casual round"}`,
          sub: `${rr.posted_at ? "" : "In progress · "}${rr.holes_played}/18 · ${rr.gross_total ?? "—"} gross${rr.vs_par != null ? ` · ${vsParLabel(rr.vs_par)}` : ""}${rr.stableford != null ? ` · ${rr.stableford} pts` : ""}`,
          open: () => go("round", { params: { roundId: rr.id } }) })),
        ...myGroups.slice(0, 4).map((gg) => ({ kind: "group", id: `g${gg.id}`, date: gg.created_at,
          title: `👥 ${gg.name}`, sub: `${gg.member_count} member${gg.member_count === 1 ? "" : "s"}`,
          open: () => go("group", { params: { groupId: gg.id } }) })),
      ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 8);
      setItems(rows);
    });
  }, [api, rounds, groupsApi, go]);

  useEffect(() => { load(); }, [load]);
  const ptr = usePullToRefresh(load);
  useEffect(() => { if (notifGranted()) enablePush(api).catch(() => {}); }, [api]);

  const del = async (t) => {
    if (!window.confirm(`Delete "${t.name}"? This removes its roster, pairings and scores, and can't be undone.`)) return;
    try { await api(`/api/organizer/tournaments/${t.id}`, { method: "DELETE" }); load(); }
    catch (e) { window.alert(e.message); }
  };

  // The concierge: one ask in, one prefilled screen out.
  const send = async (forced) => {
    const text = (typeof forced === "string" ? forced : ask).trim();
    if (!text || askBusy) return;
    setAskBusy(true); setCline(null);
    setConvo((c) => [...c, { role: "user", content: text }]);
    try {
      const out = await api("/api/caddi/intent", { method: "POST", body: JSON.stringify({ text }) });
      setAsk("");
      if (out.action === "create_tournament") go("create", { params: { prefill: out } });
      else if (out.action === "quick_round") go("round", { params: { courseQuery: out.courseQuery } });
      else if (out.action === "join") go("join", { params: { code: out.code } });
      else if (out.action === "watch") {
        try { await api(`/api/score/${out.code}/board`); go("board", { code: out.code }); }
        catch { setCline(`No tournament found with code ${out.code}.`); }
      }
      else if (out.action === "open_groups") go("groups");
      else setConvo((c) => [...c, { role: "assistant", content: out.reply || "What are we playing?" }]);
    } catch (e) {
      setConvo((c) => [...c, { role: "assistant", content: e.message?.includes("configured")
        ? "My brain isn't plugged in yet — the buttons below still work."
        : "Didn't catch that — try again." }]);
    }
    setAskBusy(false);
  };

  return (
    <div className="screen" ref={ptr.ref} {...ptr.handlers}>
      <div style={pullIndicatorStyle(ptr.pull, ptr.refreshing)}>
        <span style={{ fontSize: 20, transform: ptr.refreshing ? "none" : `rotate(${ptr.pull * 3}deg)`, animation: ptr.refreshing ? "spin .8s linear infinite" : "none" }}>↻</span>
      </div>
      <div className="bar">
        <span style={{ fontWeight: 700 }}>Hi {first}</span>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <button onClick={toggleSound} title={snd ? "Sound on" : "Sound off"}
            style={{ background: "none", border: "none", cursor: "pointer", color: snd ? "#2E7D5B" : "#9aa394", padding: 0, display: "flex" }}>
            {snd ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a9 9 0 0 1 0 14" /></svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M22 9l-6 6M16 9l6 6" /></svg>
            )}
          </button>
          <img src="/icons/logo.png" alt="cAddi" className="barlogo" />
        </div>
      </div>
      <div className="pad" ref={padRef}>
        <InstallPrompt />


      {/* the concierge dock — talk or type, thumb height */}
      <div className="homedock docktop">
        <div className="caddibar" style={{ marginTop: 0 }}>
          {srSupported && status.configured && (
            <button className={`cmic${listening ? " live" : ""}`} style={{ width: 38, height: 38, fontSize: 14 }}
              aria-label="Talk to cAddi" onClick={() => (listening ? stopListening() : listen())}>
              {listening ? "●" : "\uD83C\uDF99"}
            </button>
          )}
          <input ref={askRef} placeholder={listening ? "Listening…" : ""}
            value={ask} enterKeyHint="go" onChange={(e) => setAsk(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { autoLoop.current = false; primeAudio(); send(); } }} />
          {!ask && !listening && (
            <span key={pIdx} className="askprompt" aria-hidden>{`${PROMPTS[pIdx]}…`}</span>
          )}
          <button className="csend" style={{ width: 38, height: 38 }}
            onClick={() => { autoLoop.current = false; primeAudio(); send(); }} disabled={askBusy || !ask.trim()}>↑</button>
        </div>
        <div className="homechips" style={{ marginTop: 0, marginBottom: 8 }}>
          <button className="honorbtn" onClick={() => go("round")}>⛳ Quick round</button>
          <button className="honorbtn" onClick={() => go("create")}>🏆 Tournament</button>
          <button className="honorbtn" onClick={() => go("join")}>Join a code</button>
          {status.voice && (
            <button className="cvoice" style={{ marginLeft: "auto" }} onClick={() => { primeAudio(); setVoiceOn(!voiceOn); if (voiceOn) autoLoop.current = false; }}>
              {voiceOn ? "\uD83D\uDD0A" : "\uD83D\uDD07"}
            </button>
          )}
        </div>
      </div>




        <div ref={convoRef} />
        {convo.length > 0 && (
          <div className="homeconvo">
            {convo.map((m, i) => (
              <div key={i}>
                <div className={`bub ${m.role === "user" ? "me" : "c"}`}>{m.content}</div>
                {m.action && draftCard(m.action)}
              </div>
            ))}
            {seasonPick && (
              <div className="draftcard" style={{ cursor: "default" }}>
                <b>Which group?</b>
                {seasonPick.groups.map((g) => (
                  <button key={g.id} className="honorbtn" style={{ marginTop: 6, display: "block", width: "100%" }}
                    onClick={async () => {
                      const a = seasonPick.action;
                      try {
                        await groupsApi.createComp(g.id, { name: a.name, scoring: { mode: a.mode, n: a.n }, endsOn: a.endsOn || null });
                        setConvo((c) => [...c, { role: "assistant", content: `${a.name} is live in ${g.name}. Every round posted there counts now.` }]);
                      } catch (e) { setConvo((c) => [...c, { role: "assistant", content: e.message || "Couldn't start the season." }]); }
                      setSeasonPick(null);
                    }}>{g.name}</button>
                ))}
              </div>
            )}
            {askBusy && <div className="bub c thinking">…</div>}
          </div>
        )}


        {/* one list to rule them all */}

        <div className="lab" style={{ marginTop: 16 }}>Your golf</div>
        {/* one smart hero: the live thing, else a quick round */}
        {recent ? (
          <button className="continuecard" onClick={() => go("board", { code: recent.code })}>
            <span className="livedot" style={{ flex: "0 0 auto" }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: 14.5, display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Continue · {recent.name}</b>
              <div className="cc-sub">{recent.role === "player" ? "You're playing" : recent.role === "organizer" ? "Your tournament" : "Watching"} · straight to the live board</div>
            </div>
            <span style={{ fontSize: 18, opacity: .6 }}>›</span>
          </button>
        ) : (
          <button className="quickround" onClick={() => go("round")}>
            <span className="qr-ic">⛳</span>
            <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
              <b style={{ fontSize: 15, display: "block" }}>Quick round</b>
              <span className="qr-sub">Just you and the course — live net &amp; points</span>
            </div>
            <span style={{ fontSize: 18, opacity: .55 }}>›</span>
          </button>
        )}


        {items === null ? <Spinner /> :
          items.length === 0 ? (
            <p className="muted" style={{ fontSize: 13 }}>Nothing yet — tee something up above.</p>
          ) : (
            items.slice(0, 1).map((it) =>
              it.kind === "tournament" ? (
                <TournamentRow key={it.id} t={it} sub={it.sub} onOpen={it.open}
                  onDelete={mineIds.has(it.t.id) ? () => del(it.t) : null} />
              ) : (
                <button key={it.id} className="act" onClick={it.open}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                    <b style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{it.title}</b>
                    <span className="muted" style={{ fontSize: 11.5, fontWeight: 600, flex: "0 0 auto" }}>{fmtDate(it.date)}</span>
                  </div>
                  <p>{it.sub}</p>
                </button>
              ))
          )}
        {Array.isArray(items) && items.length > 1 && (
          <button className="golftrail" onClick={() => go("rounds")}>
            {items.slice(1, 3).map((it) => it.title || it.name || "round").join(" · ")} · all ›
          </button>
        )}

        {(() => {
          const soul = buildSoul(gstats, ghcp, goals);
          const open = (q) => go("game", { params: { seed: q } });
          const pills = (soul?.neurons || []).filter((n) => n.pill)
            .sort((a, b) => (a.valence === b.valence ? b.mag - a.mag : a.valence === "leak" ? -1 : 1));
          return (
            <>
              <div className="lab" style={{ marginTop: 36, display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ color: "#111213" }}>your neuron+</span>
                <span style={{ fontWeight: 700, letterSpacing: ".02em", textTransform: "none", fontSize: 10.5, color: "var(--gold2)" }}>for connected game improvement</span>
              </div>
              <SoulOrb headliners={soul?.headliners || []} litDims={soul?.litDims || []} height={252}
                onNeuron={(n) => open(n.ask)}
                onDim={(d) => open(`Tell me about my ${d.toLowerCase()} — what do you see?`)} />
              {pills.length ? (
                <SoulTicker pills={pills} onOpen={open} />
              ) : (
                <p className="muted" style={{ textAlign: "center", fontSize: 12.5 }}>
                  Play a round, tap in putts and fairways — your neuron+ lights up from there.
                </p>
              )}
            </>
          );
        })()}

        <InstallButton />

        <div style={{ textAlign: "center", marginTop: 28, marginBottom: 4 }}>
          <div style={{ fontSize: 9, color: "var(--mut)", opacity: .45, marginTop: 3, letterSpacing: ".14em" }}><Wordmark size={9} /> · v5.3</div>
        </div>
      </div>

    </div>
  );
}
