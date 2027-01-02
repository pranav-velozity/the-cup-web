import { useEffect, useState, useCallback, useRef } from "react";
import { useApi, useRoundsApi, useGroupsApi, usePacksApi, useGoalsApi } from "../api.js";
import CourseView from "../components/CourseView.jsx";
import GreenView from "../components/GreenView.jsx";
import { onGreen, greenGrid, greenDims, pinDims } from "../lib/green.js";
import { buildSoul } from "../lib/soul.js";
import CaddiShell from "../components/CaddiShell.jsx";
import { windForHole, playsLike, bearingBetween, riseToGreen } from "../lib/geo.js";
import { yardsBetween } from "../lib/geo.js";
import { useNav } from "../store.jsx";
import { Bar, Spinner } from "../components.jsx";
import CoursePicker from "../components/CoursePicker.jsx";
import { playTap, playConfirm } from "../lib/sound.js";

// Quick round — one player, one card. Setup (course + tees + handicap) →
// play (gross per hole, live totals) → post (share to groups).
export default function Round() {
  const rounds = useRoundsApi();
  const groupsApi = useGroupsApi();
  const { go, back, params } = useNav();
  const [round, setRound] = useState(null);     // server round row
  const [phase, setPhase] = useState(params?.roundId ? "loading" : "setup");
  const [cs, setCs] = useState(null);           // CoursePicker value
  const [hcp, setHcp] = useState("");
  const [autoHcp, setAutoHcp] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [groups, setGroups] = useState([]);
  const [shareTo, setShareTo] = useState({});
  const [posted, setPosted] = useState(null);   // post result
  const [debrief, setDebrief] = useState(null); // the car-park moment
  const [view, setView] = useState("card");     // card | course
  const [voicePin, setVoicePin] = useState(null); // {depth, side, n} from "pin is back left"
  const [pack, setPack] = useState(null);        // null=not loaded, "loading", false=failed, obj
  const [wind, setWind] = useState(null);
  const [pins, setPins] = useState({});          // hole -> pos
  const [greens, setGreens] = useState({});      // hole -> lidar data | "loading" | false
  const arrivedOn = useRef({});                  // hole -> auto-switched already
  const [pos, setPos] = useState(null);          // GPS
  const [gpsState, setGpsState] = useState(null); // live | waiting | blocked
  const [drive, setDrive] = useState(null);      // pending confirm { hole, yds }
  const driveMax = useRef({});                   // hole -> max yds from tee
  const driveSeen = useRef({});                  // hole -> first-seen ts of current max
  const driveDismissed = useRef({});              // hole -> true
  const watchId = useRef(null);
  const windTimer = useRef(null);
  const packs = usePacksApi();
  const stripRef = useRef(null);
  const api = useApi();
  const nudgeBus = useRef(null);
  const nudged = useRef({});          // "trigger:hole" -> true
  const statSkip = useRef({});        // "fw:3" -> skipped this hole
  const [statRedo, setStatRedo] = useState(null);
  const [, setStatTick] = useState(0);
  const fireNudgeRef = useRef(null);
  const soulRef = useRef(null);         // who's playing: patterns + goals for cAddi

  useEffect(() => {
    if (!params?.roundId) return;
    rounds.get(params.roundId)
      .then((r) => {
        setRound(r);
        setPhase("play");
        const h = r.holes || [];
        const next = h.findIndex((g) => g == null);
        setSel(next === -1 ? 17 : next);
      })
      .catch((e) => { setErr(e.message); setPhase("setup"); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params?.roundId]);

  useEffect(() => {
    groupsApi.mine().then((d) => setGroups(d.groups || [])).catch(() => {});
    rounds.handicap().then((h) => {
      if (h?.index != null) { setAutoHcp(h); setHcp((v) => v || String(h.index)); }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const editable = !!round && !round.posted_at;

  const openCourse = () => {
    setView("course");
    if (pack === null && round?.course_id && round?.tee_name) {
      setPack("loading");
      packs.pack(round.course_id, round.tee_name, round.tee_gender || undefined)
        .then(setPack).catch(() => setPack(false));
      if (editable) packs.wind(round.course_id).then(setWind).catch(() => {});
      packs.pins(round.course_id)
        .then((d) => setPins(Object.fromEntries((d.pins || []).map((p) => [p.hole, p.pos]))))
        .catch(() => {});
    }
    if (watchId.current == null && navigator.geolocation && editable) {
      setGpsState((g) => g || "waiting");
      const ok = (p) => { setPos({ latitude: p.coords.latitude, longitude: p.coords.longitude }); setGpsState("live"); };
      const bad = (e) => setGpsState(e?.code === 1 ? "blocked" : "waiting");
      navigator.geolocation.getCurrentPosition(ok, bad, { enableHighAccuracy: true, timeout: 8000 });
      watchId.current = navigator.geolocation.watchPosition(ok, bad,
        { enableHighAccuracy: true, maximumAge: 4000, timeout: 12000 });
    }
    if (windTimer.current == null && round?.course_id && editable) {
      windTimer.current = setInterval(() => {
        packs.wind(round.course_id).then(setWind).catch(() => {});
      }, 10 * 60 * 1000);
    }
  };
  useEffect(() => () => {
    if (watchId.current != null) navigator.geolocation?.clearWatch(watchId.current);
    if (windTimer.current != null) clearInterval(windTimer.current);
  }, []);

  // Passive drive measurement: the farthest GPS sample from this hole's tee
  // is the drive. On leaving the hole, ask one tap: count it?
  const packHole = pack && pack !== "loading" ? pack.holes?.[sel] : null;
  // A GPS fix nowhere near the hole is your sofa, not your lie: fall back to
  // tee yardages instead of measuring from another continent.
  const holeGreenC = packHole ? (packHole.map?.points?.green?.center || packHole.geometry?.green?.center) : null;
  const farFromHole = !!(pos && holeGreenC && yardsBetween(pos, holeGreenC) > 700);
  const stagePos = editable && !farFromHole ? pos : null;
  const stageGps = !editable ? "off" : farFromHole ? "far" : gpsState;
  useEffect(() => {
    if (!pos || !packHole) return;
    const tee = packHole.map?.points?.tee || packHole.geometry?.tee;
    if (!tee) return;
    const toGreen = packHole.map?.points?.green?.center || packHole.geometry?.green?.center;
    const y = yardsBetween(tee, pos);
    const left = toGreen ? yardsBetween(pos, toGreen) : null;
    const holeYds = Number(packHole.yards) || 999;
    const k = packHole.number;
    // A drive position: well past the tee, not at the green, and roughly ON
    // the hole (tee->me->green adds up) — cart-path detours don't count.
    const inCorridor = left == null || (y + left) <= holeYds * 1.15 + 40;
    if (y != null && y > 120 && y < holeYds && (left == null || left > 25) && inCorridor) {
      if (!driveMax.current[k] || y > driveMax.current[k] + 6) {
        driveMax.current[k] = Math.round(y);
        driveSeen.current[k] = Date.now();
      }
      // The ask-at-the-ball moment: position has settled for ~20s.
      const stable = Date.now() - (driveSeen.current[k] || 0) > 20000;
      if (stable && !drive && !driveDismissed.current[k] && editable &&
          driveMax.current[k] >= 180 && Number(packHole.par) !== 3) {
        setDrive({ hole: k, yds: Math.min(driveMax.current[k], holeYds - 10) });
      }
    }
  }, [pos, packHole, drive, editable]);
  const loadGreen = (holeNo) => {
    if (!round?.course_id || greens[holeNo] !== undefined) return;
    setGreens((g) => ({ ...g, [holeNo]: "loading" }));
    packs.green(round.course_id, holeNo)
      .then((d) => setGreens((g) => ({ ...g, [holeNo]: d })))
      .catch(() => setGreens((g) => ({ ...g, [holeNo]: false })));
  };

  // approach range: inside 160 of the green, the club decision moment
  useEffect(() => {
    if (!pos || !packHole) return;
    const gc = packHole.map?.points?.green?.center || packHole.geometry?.green?.center;
    if (!gc) return;
    const dC = yardsBetween(pos, gc);
    if (dC != null && dC < 160 && dC > 40) fireNudgeRef.current?.("approach", { yardsOut: Math.round(dC) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, packHole]);

  // Walk onto the green -> the view turns into the green, once per hole.
  useEffect(() => {
    if (!pos || !packHole || view === "green") return;
    const holeNo = packHole.number;
    const gd = greens[holeNo];
    if (gd && gd !== "loading" && gd.outline) {
      if (onGreen(gd.outline, pos) && !arrivedOn.current[holeNo]) {
        arrivedOn.current[holeNo] = true;
        setView("green");
        fireNudgeRef.current?.("green_arrival");
      }
      return;
    }
    // prefetch the green once you're inside ~40yds of the center
    const gc = packHole.map?.points?.green?.center || packHole.geometry?.green?.center;
    if (gc && gd === undefined && yardsBetween(pos, gc) < 40) loadGreen(holeNo);
  }, [pos, packHole, greens, view]);

  // tee talk on a freshly opened hole, once the course pack is in
  const teeTimer = useRef(null);
  useEffect(() => {
    if (!packHole || !editable) return;
    clearTimeout(teeTimer.current);
    teeTimer.current = setTimeout(() => fireNudgeRef.current?.("tee_talk"), 1200);
    return () => clearTimeout(teeTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, packHole == null]);

  const prevSel = useRef(sel);
  useEffect(() => {
    const was = prevSel.current;
    prevSel.current = sel;
    if (was === sel || !pack || pack === "loading") return;
    const holeNo = was + 1;
    const y = driveMax.current[holeNo];
    const par = pack.scorecard?.par?.[was];
    const holeYds = Number(pack.holes?.[was]?.yards) || 999;
    if (y && y >= 180 && par !== 3 && editable && !driveDismissed.current[holeNo])
      setDrive({ hole: holeNo, yds: Math.min(y, holeYds - 10) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);
  const confirmDrive = async (yes) => {
    const d = drive; setDrive(null);
    if (d) driveDismissed.current[d.hole] = true;
    if (!yes || !d) return;
    try { await rounds.moment(round.id, { kind: "long_drive", hole: d.hole, value: d.yds, unit: "yds", geo: pos || undefined }); }
    catch (e) { setErr(e.message); }
  };

  const markPin = async (p) => {
    const holeNo = sel + 1;
    setPins((x) => ({ ...x, [holeNo]: p }));
    try { await packs.markPin(round.course_id, holeNo, p, round.player_name || undefined); }
    catch { /* shared pins are best-effort */ }
  };

  const sc = round?.scorecard;
  const holes = round?.holes || [];
  const mine = round?.player_clerk_id !== undefined; // owner-only routes guarantee this

  const teeOff = async () => {
    setBusy(true); setErr(null);
    try {
      const body = { handicapIndex: hcp.trim() || null };
      if (cs?.course && cs?.tee) {
        body.courseId = cs.course.courseId;
        body.courseName = cs.course.name;
        body.tee = cs.tee.name;
        body.gender = cs.tee.gender || undefined;
      }
      const r = await rounds.start(body);
      setRound(r); setPhase("play"); setSel(0);
      playConfirm();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const setGross = async (delta, absolute) => {
    if (!editable) return;
    const par = Number(sc?.par?.[sel]) || 4;
    const cur = holes[sel];
    let next;
    if (absolute !== undefined) next = absolute;
    else if (cur == null) next = par;
    else next = Math.min(20, Math.max(1, Number(cur) + delta));
    const optimistic = holes.slice();
    while (optimistic.length < 18) optimistic.push(null);
    optimistic[sel] = next;
    setRound((r) => ({ ...r, holes: optimistic }));
    playTap();
    try {
      const up = await rounds.hole(round.id, sel + 1, { gross: next });
      setRound(up);
      setStatRedo(null);
      if (next != null && par && next < par)
        fireNudge("score_react", { justScored: { hole: sel + 1, gross: next, par, label: next <= par - 2 ? "eagle or better" : "birdie" } });
      if (next != null && par && next >= par + 2)
        fireNudge("score_react", { justScored: { hole: sel + 1, gross: next, par, label: "rough hole — one forward reset cue from their patterns, positive image only" } }, `reset:${sel + 1}`);
    } catch (e) { setErr(e.message); }
  };

  const advance = () => { if (sel < 17) { setSel(sel + 1); scrollStrip(sel + 1); } };
  const scrollStrip = (i) => {
    const el = stripRef.current?.children?.[i];
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  const doPost = async () => {
    setBusy(true); setErr(null);
    try {
      const ids = Object.keys(shareTo).filter((k) => shareTo[k]);
      const res = await rounds.post(round.id, ids);
      setRound(res.round); setPosted(res); setSheetOpen(false);
      playConfirm();
      // the car-park moment: cAddi closes the loop on today
      try {
        let persona = "needle";
        try { persona = localStorage.getItem("toto-caddi-persona") || "needle"; } catch { /* fine */ }
        rounds.debrief(round.id, persona).then((d) => {
          if (!d?.headline) return;
          setDebrief(d);
          nudgeBus.current?.say?.(`${d.headline} ${d.one_thing || ""}`.trim(), null);
        }).catch(() => {});
      } catch { /* fine */ }
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const vsParLabel = (v) => (v == null ? "—" : v === 0 ? "E" : v > 0 ? `+${v}` : `${v}`);

  // Live grounding for cAddi — whatever the screen knows right now.
  const caddiContext = () => {
    const ctx = {
      mode: "solo_round",
      course: round?.course_name || null, tee: round?.tee_name || null,
      handicapIndex: round?.handicap_index ?? null,
      hole: sel + 1,
      stage: view, posted: !editable,
      patterns: soulRef.current?.soul?.neurons
        ? [...soulRef.current.soul.neurons].sort((a, b) => b.mag - a.mag).slice(0, 4).map((n) => n.pill)
        : undefined,
      goals: soulRef.current?.goals?.length ? soulRef.current.goals.map((g) => g.title) : undefined,
      score: { gross: round?.gross_total, vsPar: round?.vs_par, stableford: round?.stableford, holesPlayed: round?.holes_played },
    };
    // the full card, hole by hole with the captured stats, so "where did I
    // lose shots" is answerable from what the player actually did
    if (sc && round?.holes?.length) {
      ctx.card = round.holes.map((g, i) => {
        if (g == null) return null;
        const par = sc.par[i], d = g - par;
        let s = `H${i + 1} par${par} si${sc.si[i]}: ${g} (${d === 0 ? "E" : d > 0 ? `+${d}` : d})`;
        const pu = round.putts?.[i]; if (pu != null) s += `, ${pu} putts`;
        const fw = round.fairways?.[i];
        if (fw) s += fw === "hit" ? ", fairway hit" : `, fairway missed ${fw}`;
        const pen = round.penalties?.[i]; if (pen) s += `, ${pen} penalty`;
        return s;
      }).filter(Boolean).join("; ");
    }
    if (sc) ctx.holeFacts = { par: sc.par[sel], yards: sc.yards[sel], si: sc.si[sel] };
    if (packHole) {
      const green = packHole.map?.points?.green || packHole.geometry?.green || {};
      const me = stagePos || packHole.map?.points?.tee || packHole.geometry?.tee || null;
      const d = (t) => (me && t ? Math.round(yardsBetween(me, t)) : null);
      ctx.distances = { toCenter: d(green.center), toFront: d(green.front), toBack: d(green.back), fromGPS: !!stagePos };
      const w = windForHole(wind, sel + 1);
      if (w) {
        ctx.wind = w;
        const b = me && green.center ? bearingBetween(me, green.center) : null;
        const rise = riseToGreen(packHole, me);
        if (rise != null) ctx.riseToGreenFt = rise;
        const p = ctx.distances.toCenter != null ? playsLike(ctx.distances.toCenter, w.speedMph, w.fromDeg, b, rise) : null;
        if (p) ctx.playsLike = p.yards;
      }
      if (pins[sel + 1]) ctx.pin = pins[sel + 1];
    }
    const gd = greens[sel + 1];
    if (gd && gd !== "loading" && gd.grid) {
      try {
        const gg = greenGrid(gd);
        const t = packHole?.map?.points?.tee || packHole?.geometry?.tee;
        const gc = packHole?.map?.points?.green?.center || packHole?.geometry?.green?.center;
        const aDeg = t && gc ? bearingBetween(t, gc) : 0;
        const dm = greenDims(gg, aDeg);
        if (dm) ctx.green = { depthYds: dm.depthYds, widthYds: dm.widthYds };
        const pp = pins[sel + 1];
        if (pp) {
          const [dep, side] = String(pp).split("-");
          const puv = { v: dep === "front" ? 0.72 : dep === "back" ? 0.28 : 0.5,
                        u: side === "left" ? 0.3 : side === "right" ? 0.7 : 0.5 };
          const pd2 = pinDims(gg, aDeg, puv);
          if (pd2) ctx.green = { ...ctx.green, flag: { yardsOfGreenBeforeFlag: pd2.onYds, yardsBehindFlag: pd2.behindYds, widthAtFlagYds: pd2.acrossYds } };
        }
        if (gd.slopeSummary) ctx.green = { ...ctx.green, slope: gd.slopeSummary };
      } catch { /* the card still works */ }
    }
    return ctx;
  };

  // "show me the green" — the screen answers itself, instantly and free.
  const localIntent = (t) => {
    if (!round?.course_id) return null;
    // "pin is back left today" — place the flag by voice, on the real green
    if (/\bpin\b/i.test(t) && !/\bshow\b/i.test(t)) {
      const words = (t.match(/\b(front|back|middle|center|centre|left|right)\b/gi) || []).map((w) => w.toLowerCase());
      if (words.length) {
        const depth = words.find((w) => w === "front" || w === "back" || w === "middle") || "middle";
        const side = words.find((w) => w === "left" || w === "right") || "center";
        setVoicePin({ depth, side, n: Date.now() });
        openCourse(); setView("green"); loadGreen(sel + 1);
        return `Pin's ${depth}${side === "center" ? "" : ` ${side}`}. Green's up — numbers follow the flag.`;
      }
    }
    const m = /\b(?:show|open|switch(?:\s+to)?|go\s+to|see|bring\s+up|pull\s+up)\b[^.]*?\b(green|course|map|card|score)/i.exec(t)
      || /^(green|course|map|card)[.!?]?$/i.exec(t);
    if (!m) return null;
    const what = m[1].toLowerCase();
    if (what === "green") { openCourse(); setView("green"); loadGreen(sel + 1); return "On the green. Tap where your ball is."; }
    if (what === "course" || what === "map") { openCourse(); return "Course is up."; }
    openCourse(); setView("card"); return "Card's up.";
  };

  // ---- proactive cAddi: the screen detects the moment, cAddi gets one line ----
  // (effects above run before fireNudge exists on first render; the ref bridges)
  const fireNudge = (trigger, extra = {}, key = null) => {
    if (!editable || !round?.course_id) return;
    try { if ((localStorage.getItem("toto-caddi-profile") || "advise") === "consult") return; } catch { /* fine */ }
    if (nudgeBus.current?.muted?.()) return;
    const k = key || `${trigger}:${sel + 1}`;
    if (nudged.current[k]) return;
    nudged.current[k] = true;
    let persona = "needle";
    try { persona = localStorage.getItem("toto-caddi-persona") || "needle"; } catch { /* fine */ }
    api("/api/caddi/nudge", {
      method: "POST",
      body: JSON.stringify({ trigger, persona, roundId: round.id, hole: sel + 1,
        context: { ...caddiContext(), ...extra } }),
    }).then((r) => { if (r?.say) nudgeBus.current?.say(r.say, r.eventId); })
      .catch(() => { delete nudged.current[k]; });
  };

  fireNudgeRef.current = fireNudge;

  if (phase === "loading") return (<div className="screen"><Bar title="Round" onBack={back} /><Spinner /></div>);

  // ---------- setup ----------
  if (phase === "setup") return (
    <div className="screen">
      <Bar title="Quick round" onBack={back} />
      <div className="pad">
        <p className="sub">Just you and the course. Pick where you're playing — or skip the course for a plain card.</p>
        {err && <div className="ban err">{err}</div>}
        <CoursePicker value={cs} onChange={setCs} endpoints={rounds} initialQuery={params?.courseQuery} />
        <div className="lab" style={{ marginTop: 14 }}>Your handicap index <span className="muted" style={{ textTransform: "none", letterSpacing: 0 }}>· optional</span></div>
        <input className="inp" style={{ width: 110 }} placeholder="12.4" inputMode="decimal"
          value={hcp} onChange={(e) => setHcp(e.target.value)} />
        {autoHcp && String(autoHcp.index) === hcp.trim() && (
          <p className="help" style={{ marginTop: 5 }}>
            Your cAddi handicap{autoHcp.provisional ? " (provisional)" : ""} from {autoHcp.roundsUsed} posted round{autoHcp.roundsUsed === 1 ? "" : "s"} — edit it if you hold an official index.
          </p>
        )}
        <button className="btn grn" style={{ marginTop: 18 }} disabled={busy || (cs?.course && !cs?.tee)}
          onClick={teeOff}>{busy ? "…" : "Tee off ›"}</button>
        {cs?.course && !cs?.tee && <p className="help" style={{ textAlign: "center", marginTop: 8 }}>Pick your tees first.</p>}
      </div>
    </div>
  );

  // ---------- play ----------
  return (
    <div className="screen">
      <Bar title={round.course_name || "Round"} onBack={() => go("rounds")} />
      <div className="pad pad-dock">
        <div className="muted" style={{ fontSize: 12, fontWeight: 600 }}>
          {round.course_name ? `${round.course_name}${round.tee_name ? ` · ${round.tee_name}` : ""}` : "No course attached"}
          {round.handicap_index != null ? ` · HCP ${round.handicap_index}` : ""}
          {round.posted_at ? " · posted" : ""}
        </div>

        <div className="roundtotals">
          <div className="rt"><b>{round.gross_total ?? "—"}</b><span>GROSS</span></div>
          <div className="rt"><b>{vsParLabel(round.vs_par)}</b><span>VS PAR</span></div>
          <div className="rt"><b>{round.stableford ?? "—"}</b><span>PTS</span></div>
          <div className="rt"><b>{round.holes_played || 0}/18</b><span>HOLES</span></div>
        </div>

        {round.course_id && (
          <div className="seg" style={{ marginTop: 2 }}>
            <button className={`segbtn${view === "card" ? " on" : ""}`} onClick={() => setView("card")}>Card</button>
            <button className={`segbtn${view === "course" ? " on" : ""}`} onClick={openCourse}>Course</button>
            <button className={`segbtn${view === "green" ? " on" : ""}`} onClick={() => { openCourse(); setView("green"); loadGreen(sel + 1); }}>Green</button>
          </div>
        )}

        {drive && (
          <div className="drivecard">
            <b>🚀 ~{drive.yds} yds off the tee on {drive.hole}</b>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button className="btn grn" style={{ flex: 1, padding: "9px" }} onClick={() => confirmDrive(true)}>Count it</button>
              <button className="btn ghost" style={{ flex: 1, padding: "9px" }} onClick={() => confirmDrive(false)}>Nah</button>
            </div>
          </div>
        )}

        {view === "green" && (
          greens[sel + 1] === "loading" || greens[sel + 1] === undefined ? (
            <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 700 }}>Reading the green…</p></div>
          ) : greens[sel + 1] === false ? (
            <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>No lidar for this green — the card still works.</p></div>
          ) : (
            <GreenView data={greens[sel + 1]} position={stagePos} pinPos={pins[sel + 1]} holeNumber={sel + 1}
              voicePin={voicePin}
              onRead={(read) => fireNudge("putt_moment", { puttRead: read },
                nudgeBus.current?.handsFree?.() ? `putt:${sel + 1}:${Date.now()}` : null)}
              approachDeg={(() => {
                const t = packHole?.map?.points?.tee || packHole?.geometry?.tee;
                const gc = packHole?.map?.points?.green?.center || packHole?.geometry?.green?.center;
                return t && gc ? bearingBetween(t, gc) : 0;
              })()} />
          )
        )}

        {view === "course" && (
          pack === "loading" ? (
            <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 700 }}>Preparing the course… first load of the day takes a moment.</p></div>
          ) : pack === false ? (
            <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>Couldn't load the course view — numbers still work from the card.</p></div>
          ) : packHole ? (
            <CourseView hole={packHole} wind={wind} pin={pins[sel + 1]} onMarkPin={markPin}
              position={stagePos} gpsState={stageGps} markerName={round.player_name}
              onHazTap={(t) => fireNudge("hazard_touch", { tapped: t })} />
          ) : null
        )}

        <div className="cellstrip" ref={stripRef}>
          {Array.from({ length: 18 }, (_, i) => {
            const g = holes[i];
            const par = sc ? Number(sc.par[i]) : null;
            const tone = g == null || par == null ? "" : g < par ? " birdie" : g > par ? " over" : " par";
            return (
              <button key={i} className={`cell${sel === i ? " sel" : ""}${tone}`} onClick={() => { setSel(i); }}>
                <span className="cellno">{i + 1}</span>
                <span className="cellval">{g ?? ""}</span>
              </button>
            );
          })}
        </div>

        <div style={{ textAlign: "center", fontWeight: 800, fontSize: 18, margin: "8px 0 2px" }}>Hole {sel + 1}</div>
        {sc && (
          <div className="muted" style={{ textAlign: "center", fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
            Par {sc.par[sel]} · {sc.yards[sel]} yds · SI {sc.si[sel]}
          </div>
        )}
        {err && <div className="ban err">{err}</div>}

        {editable ? (
          <>
            <div className="grossrow" style={{ justifyContent: "center", borderBottom: "none" }}>
              <button className="gbtn" onClick={() => setGross(-1, holes[sel] == null && sc ? Number(sc.par[sel]) - 1 : undefined)}
                disabled={(holes[sel] ?? (sc ? Number(sc.par[sel]) : null)) == null || (holes[sel] ?? Number(sc?.par?.[sel])) <= 1}>−</button>
              <button className={`gnum${holes[sel] == null ? " ghost" : ""}`} style={{ minWidth: 96 }} onClick={() => {
                if (holes[sel] == null) { setGross(0); setTimeout(advance, 350); }
                else setGross(0, null);
              }}>
                {holes[sel] ?? (sc ? Number(sc.par[sel]) : "—")}
              </button>
              <button className="gbtn" onClick={() => setGross(+1, holes[sel] == null && sc ? Number(sc.par[sel]) + 1 : undefined)}
                disabled={(holes[sel] ?? 0) >= 20}>+</button>
              <button className="gbtn" style={{ width: "auto", padding: "0 14px", fontSize: 14 }} onClick={advance} disabled={sel >= 17}>Next ›</button>
            </div>
            <p className="help" style={{ textAlign: "center", marginTop: 6 }}>
              − / + from par, or tap the number to take par. Tap it again to clear.
            </p>
            {holes[sel] != null && (() => {
              // thumb, thumb, thumb: one question at a time, then a quiet summary
              const par = Number(sc?.par?.[sel]) || 4;
              const gross = holes[sel];
              const fw = round.fairways?.[sel] ?? null;
              const pu = round.putts?.[sel] ?? null;
              const pen = round.penalties?.[sel] ?? null;
              const save = async (body, after) => {
                try { setRound(await rounds.hole(round.id, sel + 1, { gross, ...body })); playTap(); after?.(); }
                catch (e) { setErr(e.message); }
              };
              const extra = pu != null ? gross - pu - (par - 2) : 0;
              const needPen = pu != null && pen === null && extra >= 2 && !statSkip.current[`pen:${sel}`];
              const step = statRedo === sel ? (par !== 3 ? "drive" : "putts")
                : par !== 3 && fw === null && !statSkip.current[`fw:${sel}`] ? "drive"
                : pu === null && !statSkip.current[`pu:${sel}`] ? "putts"
                : needPen ? "pen" : "done";
              const skip = (k) => { statSkip.current[k] = true; setStatTick((t) => t + 1); };
              if (step === "drive") return (
                <div className="puttrow statflow">
                  <span className="sf-q">Drive?</span>
                  {[["left", "◀ Left"], ["hit", "Center"], ["right", "Right ▶"]].map(([v, lbl]) => (
                    <button key={v} className={`puttchip sf-wide${fw === v ? " on" : ""}`}
                      onClick={() => { setStatRedo(null); save({ fairway: v }); }}>{lbl}</button>
                  ))}
                  <button className="sf-skip" onClick={() => { setStatRedo(null); skip(`fw:${sel}`); }}>skip</button>
                </div>
              );
              if (step === "putts") return (
                <div className="puttrow statflow">
                  <span className="sf-q">Putts?</span>
                  {[0, 1, 2, 3, 4].map((n) => (
                    <button key={n} className={`puttchip${pu === n ? " on" : ""}${n >= 3 ? " snake" : ""}`}
                      onClick={() => save({ putts: n }, () => {
                        if (n >= 3) fireNudge("score_react", { justScored: { hole: sel + 1, putts: n, label: "three putts or worse" } }, `snake:${sel + 1}`);
                      })}>{n}{n === 4 ? "+" : ""}</button>
                  ))}
                  <button className="sf-skip" onClick={() => skip(`pu:${sel}`)}>skip</button>
                </div>
              );
              if (step === "pen") return (
                <div className="puttrow statflow">
                  <span className="sf-q">Penalty in there?</span>
                  <button className="puttchip sf-wide" onClick={() => save({ penalties: 0 })}>None</button>
                  {[1, 2].map((n) => (
                    <button key={n} className={`puttchip sf-wide snake${(extra >= 4 ? 2 : 1) === n ? " sug" : ""}`}
                      onClick={() => save({ penalties: n })}>{n}{n === 2 ? "+" : ""}</button>
                  ))}
                </div>
              );
              const bits = [];
              if (fw) bits.push(fw === "hit" ? "✓ fairway" : fw === "left" ? "◀ left" : "right ▶");
              if (pu != null) bits.push(`${pu} putt${pu === 1 ? "" : "s"}`);
              if (pen) bits.push(`${pen} pen`);
              if (pu != null && gross - pu <= par - 2) bits.push("GIR");
              return (
                <button className="sf-sum" onClick={() => {
                  delete statSkip.current[`fw:${sel}`]; delete statSkip.current[`pu:${sel}`]; delete statSkip.current[`pen:${sel}`];
                  setStatRedo(sel);
                }}>{bits.length ? bits.join(" · ") : "add drive & putts"}</button>
              );
            })()}
            <button className="btn grn" style={{ marginTop: 16 }} disabled={!round.holes_played}
              onClick={() => { setSheetOpen(true); }}>
              Finish & post round
            </button>
          </>
        ) : (
          <>
          {debrief && (
            <div className="debrief">
              <div className="db-head">{debrief.headline}</div>
              {debrief.cost && <p className="db-cost">{debrief.cost}</p>}
              {Array.isArray(debrief.goals) && debrief.goals.map((g, i) => (
                <p key={i} className="db-goal"><b>{g.title}</b> — {g.note}</p>
              ))}
              {debrief.one_thing && <p className="db-one">Next round: {debrief.one_thing}</p>}
            </div>
          )}
          {posted?.seasonResults?.length ? (
            <div className="ban ok" style={{ marginTop: 10 }}>
              Season match settled! Check the group board for the result.
            </div>
          ) : (
            <p className="help" style={{ textAlign: "center", marginTop: 10 }}>This round is posted — it's part of the record now.</p>
          )}
          </>
        )}
      </div>

      <CaddiShell context={caddiContext} onLocal={localIntent} bus={nudgeBus} />
      {sheetOpen && (
        <div className="gdrawer-scrim" onClick={() => setSheetOpen(false)}>
          <div className="postsheet" onClick={(e) => e.stopPropagation()}>
            <div style={{ fontWeight: 800, fontSize: 16 }}>Post this round?</div>
            <p className="sub" style={{ marginTop: 4 }}>
              {round.holes_played}/18 holes · {round.gross_total ?? "—"} gross
              {round.stableford != null ? ` · ${round.stableford} pts` : ""} — posting locks the card.
            </p>
            {groups.length > 0 && (
              <>
                <div className="lab" style={{ marginTop: 10 }}>Share to</div>
                {groups.map((g) => (
                  <div key={g.id} className="checkrow" onClick={() => setShareTo((s) => ({ ...s, [g.id]: !s[g.id] }))}>
                    <div className={`checkbox${shareTo[g.id] ? " on" : ""}`}>✓</div>
                    <b style={{ fontSize: 13.5 }}>{g.name}</b>
                  </div>
                ))}
                <p className="help" style={{ marginTop: 4 }}>Sharing fills your leg of any open season match in that group.</p>
              </>
            )}
            <button className="btn grn" style={{ marginTop: 14 }} disabled={busy} onClick={doPost}>{busy ? "…" : "Post round"}</button>
            <button className="linkbtn" style={{ marginTop: 8 }} onClick={() => setSheetOpen(false)}>Keep playing</button>
          </div>
        </div>
      )}
    </div>
  );
}
