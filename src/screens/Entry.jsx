import { useEffect, useState, useCallback, useRef } from "react";
import { useApi, useScoreApi } from "../api.js";
import { useNav } from "../store.jsx";
import { Bar, Avatar, Spinner, Ticker, Wordmark } from "../components.jsx";
import { mscore, matchDone } from "../lib/scoring.js";
import { enqueue, flush, pendingCount } from "../lib/outbox.js";
import { playTap, playConfirm } from "../lib/sound.js";
import { T } from "../theme.js";
import { courseHandicap, allocateStrokes } from "../lib/handicap.js";
import { usePacksApi } from "../api.js";
import CourseView from "../components/CourseView.jsx";
import GreenView from "../components/GreenView.jsx";
import { onGreen, greenGrid, greenDims, pinDims } from "../lib/green.js";
import CaddiSheet from "../components/CaddiSheet.jsx";
import { yardsBetween, windForHole, playsLike, bearingBetween, riseToGreen } from "../lib/geo.js";
import StrokeEntry from "./StrokeEntry.jsx";
import PhotoTiles from "../components/CameraAdd.jsx";

export default function Entry() {
  const api = useApi();
  const score = useScoreApi();
  const { code, entry, back } = useNav();
  const [board, setBoard] = useState(null);
  const [holes, setHoles] = useState(null);
  const [sel, setSel] = useState(entry?.hole ?? 0);
  const [pending, setPending] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const [sheet, setSheet] = useState(null);      // gross sheet (players + scorecard) or null
  const [grossLocal, setGrossLocal] = useState({}); // { "<hole>:<entryId>": gross } optimistic
  const [classic, setClassic] = useState(false);  // escape hatch: direct winner entry
  const [honorFor, setHonorFor] = useState(null); // kind pending a player pick
  const [msg, setMsg] = useState(null);
  const [view, setView] = useState("card");
  const [pack, setPack] = useState(null);
  const [wind, setWind] = useState(null);
  const [pins, setPins] = useState({});
  const [greens, setGreens] = useState({});
  const [puttsLocal, setPuttsLocal] = useState({}); // "hole:entry" -> n
  const arrivedOn = useRef({});
  const [pos, setPos] = useState(null);
  const [gpsState, setGpsState] = useState(null);
  const watchId = useRef(null);
  const windTimer = useRef(null);
  const packs = usePacksApi();
  const timelineRef = useRef(null);

  const matchId = entry?.matchId;

  const loadBoard = useCallback(async () => {
    try {
      const b = await api(`/api/score/${code}/board`);
      setBoard(b);
      const m = b.matches.find((x) => x.id === matchId);
      if (m && holes === null) setHoles(m.holes.slice());
    } catch { /* offline: keep local */ }
  }, [api, code, matchId, holes]);

  useEffect(() => { loadBoard(); }, [loadBoard]);

  // Gross sheet: only singles match-play days with a course attached use it.
  useEffect(() => {
    if (!board || sheet !== null) return;
    const mm = board.matches.find((x) => x.id === matchId);
    const meta = (board.dayMeta || []).find((d) => d.dayIndex === mm?.dayIndex);
    if (!mm || mm.format !== "singles" || !meta?.hasCourse) { setSheet(false); return; }
    score.gross(matchId).then((g) => setSheet(g?.scorecard ? g : false)).catch(() => setSheet(false));
  }, [board, matchId, sheet, score]);

  // Drain the outbox when we (re)gain connectivity.
  const trySync = useCallback(async () => {
    try {
      await flush(score.batch);
      setPending(await pendingCount());
      loadBoard();
    } catch { setPending(await pendingCount()); }
  }, [score, loadBoard]);

  useEffect(() => {
    const on = () => { setOnline(true); trySync(); };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    pendingCount().then(setPending);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [trySync]);

  useEffect(() => {
    if (timelineRef.current) {
      const el = timelineRef.current.children[sel];
      el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    }
  }, [sel]);

  // Stroke-diff matches live in board.strokeDays, not board.matches — hand off
  // to the dedicated number-entry screen (before the match-play holes guard,
  // which would otherwise spin forever for a stroke match).
  if (board && (board.strokeDays || []).some((d) => d.pairs.some((p) => p.matchId === matchId)))
    return <StrokeEntry code={code} matchId={matchId} back={back} />;

  if (!board || holes === null) return (<div className="screen"><Bar title="Board" onBack={back} /><Spinner /></div>);

  const m = board.matches.find((x) => x.id === matchId);
  if (!m) return (<div className="screen"><Bar title="Board" onBack={back} /><div className="pad"><div className="ban err">Match not found.</div></div></div>);

  const A = board.teamA, B = board.teamB;
  const s = mscore(holes);

  // You may only score a match you're in (or any match if you're the organizer).
  // Viewers reach this screen read-only; the server enforces the same rule.
  const editable = !!(board.canScoreAll || (board.yourMatchIds || []).includes(matchId));

  // Optimistic team totals: latest board, with THIS match's local score swapped in.
  let totA = 0, totB = 0;
  for (const mm of board.matches) {
    if (mm.id === matchId) { totA += s.a * m.pph; totB += s.b * m.pph; }
    else { totA += mm.pointsA; totB += mm.pointsB; }
  }

  const openCourse = () => {
    setView("course");
    if (pack === null && sheet?.courseId && sheet?.tee) {
      setPack("loading");
      packs.pack(sheet.courseId, sheet.tee, sheet.teeGender || undefined)
        .then(setPack).catch(() => setPack(false));
      packs.wind(sheet.courseId).then(setWind).catch(() => {});
      packs.pins(sheet.courseId)
        .then((d) => setPins(Object.fromEntries((d.pins || []).map((p) => [p.hole, p.pos]))))
        .catch(() => {});
    }
    if (watchId.current == null && navigator.geolocation) {
      setGpsState((g) => g || "waiting");
      const ok = (p) => { setPos({ latitude: p.coords.latitude, longitude: p.coords.longitude }); setGpsState("live"); };
      const bad = (e) => setGpsState(e?.code === 1 ? "blocked" : "waiting");
      navigator.geolocation.getCurrentPosition(ok, bad, { enableHighAccuracy: true, timeout: 8000 });
      watchId.current = navigator.geolocation.watchPosition(ok, bad,
        { enableHighAccuracy: true, maximumAge: 4000, timeout: 12000 });
    }
    if (windTimer.current == null && sheet?.courseId) {
      windTimer.current = setInterval(() => {
        packs.wind(sheet.courseId).then(setWind).catch(() => {});
      }, 10 * 60 * 1000);
    }
  };
  useEffect(() => () => {
    if (watchId.current != null) navigator.geolocation?.clearWatch(watchId.current);
    if (windTimer.current != null) clearInterval(windTimer.current);
  }, []);
  const markPin = async (p) => {
    setPins((x) => ({ ...x, [sel + 1]: p }));
    try { await packs.markPin(sheet.courseId, sel + 1, p); } catch { /* best-effort */ }
  };
  const packHole = pack && pack !== "loading" ? pack.holes?.[sel] : null;

  const loadGreen = (holeNo) => {
    if (!sheet?.courseId || greens[holeNo] !== undefined) return;
    setGreens((g) => ({ ...g, [holeNo]: "loading" }));
    packs.green(sheet.courseId, holeNo)
      .then((d) => setGreens((g) => ({ ...g, [holeNo]: d })))
      .catch(() => setGreens((g) => ({ ...g, [holeNo]: false })));
  };

  useEffect(() => {
    if (!pos || !packHole || view === "green") return;
    const holeNo = packHole.number;
    const gd = greens[holeNo];
    if (gd && gd !== "loading" && gd.outline) {
      if (onGreen(gd.outline, pos) && !arrivedOn.current[holeNo]) {
        arrivedOn.current[holeNo] = true;
        setView("green");
      }
      return;
    }
    const gc = packHole.map?.points?.green?.center || packHole.geometry?.green?.center;
    if (gc && gd === undefined && yardsBetween(pos, gc) < 40) loadGreen(holeNo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, packHole, greens, view]);

  const setPutts = async (p, n) => {
    const hole = sel + 1;
    const key = `${hole}:${p.rosterEntryId}`;
    const cur = puttsLocal[key] ?? p.putts?.[hole] ?? null;
    const next = cur === n ? null : n;
    setPuttsLocal((x) => ({ ...x, [key]: next }));
    playTap();
    const clientTs = new Date().toISOString();
    await enqueue({ matchId, hole, rosterEntryId: p.rosterEntryId, gross: grossOf(p, hole), putts: next, clientTs });
    setPending(await pendingCount());
    if (navigator.onLine) trySync();
  };

  const caddiContext = () => {
    const ctx = { mode: "tournament_match", hole: sel + 1 };
    if (m) {
      ctx.match = {
        format: m.format, score: `${m.nameA} ${mscore(holes).a}-${mscore(holes).b} ${m.nameB}`,
        thru: holes.filter((h) => h).length, holesRemaining: 18 - holes.filter((h) => h).length, playAll: m.playAll,
        net: !!sheet?.net,
      };
    }
    if (sc) ctx.holeFacts = { par: sc.par[sel], yards: sc.yards[sel], si: sc.si[sel], course: sheet?.scorecard?.courseName };
    if (sheet?.players) ctx.players = sheet.players.map((p) => ({
      name: p.name, side: p.side, courseHandicap: p.courseHandicap,
      strokesThisHole: (strokesFor(p)[sel] || 0), gross: p.gross?.[sel + 1] ?? null,
    }));
    if (packHole) {
      const green = packHole.map?.points?.green || packHole.geometry?.green || {};
      const me = pos || packHole.map?.points?.tee || packHole.geometry?.tee || null;
      const d = (t) => (me && t ? Math.round(yardsBetween(me, t)) : null);
      ctx.distances = { toCenter: d(green.center), toFront: d(green.front), toBack: d(green.back), fromGPS: !!pos };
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

  // ---- gross mode ---------------------------------------------------------
  const grossMode = !!(sheet && sheet.scorecard && !classic);
  const sc = sheet?.scorecard;
  const strokesFor = (p) => {
    if (!sheet?.net || !sc || p.handicapIndex == null) return new Array(18).fill(0);
    if (Array.isArray(p.strokesByHole)) return p.strokesByHole;
    const ch = courseHandicap(p.handicapIndex, sc.slope, sc.rating, sc.totals?.par);
    return ch == null ? new Array(18).fill(0) : allocateStrokes(ch, sc.si);
  };
  const grossOf = (p, hole) => {
    const k = `${hole}:${p.rosterEntryId}`;
    if (k in grossLocal) return grossLocal[k];
    const v = p.gross?.[hole];
    return v == null ? null : Number(v);
  };

  const setGross = async (p, delta, absolute) => {
    if (!editable) return;
    const hole = sel + 1;
    const par = Number(sc?.par?.[sel]) || 4;
    const cur = grossOf(p, hole);
    let next;
    if (absolute !== undefined) next = absolute;
    else if (cur == null) next = par;                 // first tap lands on par
    else next = Math.min(20, Math.max(1, cur + delta));
    setGrossLocal((g) => ({ ...g, [`${hole}:${p.rosterEntryId}`]: next }));
    playTap();

    // Optimistic derived result when both gross are in.
    const other = (sheet.players || []).find((x) => x.rosterEntryId !== p.rosterEntryId);
    const mine = next, theirs = other ? grossOf(other, hole) : null;
    if (mine == null) {
      const nh = holes.slice(); nh[sel] = null; setHoles(nh);
    } else if (other && theirs != null) {
      const sA = p.side === "A" ? mine - strokesFor(p)[sel] : theirs - strokesFor(other)[sel];
      const sB = p.side === "B" ? mine - strokesFor(p)[sel] : theirs - strokesFor(other)[sel];
      const res = sA < sB ? "A" : sB < sA ? "B" : "T";
      const nh = holes.slice(); nh[sel] = res; setHoles(nh);
      if (!matchDone(mscore(holes), m.playAll) && matchDone(mscore(nh), m.playAll)) playConfirm();
    }

    const clientTs = new Date().toISOString();
    await enqueue({ matchId, hole, rosterEntryId: p.rosterEntryId, gross: next, clientTs });
    setPending(await pendingCount());
    if (navigator.onLine) trySync();
  };

  const callHonor = async (kind, p) => {
    setHonorFor(null);
    try {
      await score.honorMoment(matchId, sel + 1, kind, p.rosterEntryId);
      playConfirm();
      setMsg({ k: "ok", t: `${kind === "chip_in" ? "Chip-in" : kind === "sandy" ? "Sandy" : "Snake"} recorded for ${shortName(p.name) || "player"} on ${sel + 1}.` });
      setTimeout(() => setMsg(null), 3200);
    } catch (e) {
      setMsg({ k: "err", t: e.message || "Couldn't record that — try again when you're online." });
      setTimeout(() => setMsg(null), 4000);
    }
  };

  const tap = async (r) => {
    if (!editable) return;
    const next = holes.slice();
    next[sel] = next[sel] === r ? null : r;
    setHoles(next);
    playTap();
    // Flourish the moment a match becomes decided.
    if (!matchDone(mscore(holes), m.playAll) && matchDone(mscore(next), m.playAll)) playConfirm();
    if (next[sel] && sel < 17) setSel(sel + 1);

    const clientTs = new Date().toISOString();
    await enqueue({ matchId, hole: sel + 1, result: next[sel], clientTs });
    setPending(await pendingCount());
    if (navigator.onLine) trySync();
  };

  const cellBg = (r) => r === "A" ? A.color : r === "B" ? B.color : r === "T" ? T.tie : "#fff";

  return (
    <div className="screen" style={{ position: "relative" }}>
      <Bar title="Board" onBack={back} />
      <div className="pad">
        <Ticker items={board.ticker} colorA={board.teamA.color} colorB={board.teamB.color} style={{ marginTop: 0, marginBottom: 12 }} />
        <div className="muted" style={{ fontSize: 12, fontWeight: 600 }}>
          Day {m.dayIndex + 1} · {sheet?.net ? "Net match play" : "Match play"} · {m.format === "scramble" ? "Scramble" : "Singles"} · Match {m.ordinal || ""}
          {m.pph > 1 ? ` · ${m.pph} pts/hole` : ""}
          {sc ? <> · {sheet.scorecard.courseName || "Course"}{sheet.scorecard.teeName ? ` · ${sheet.scorecard.teeName}` : ""}</> : null}
        </div>

        {!online && <div className="offline" style={{ marginTop: 10 }}>📡 Offline — scores are saved on your phone and will sync when you're back. {pending} waiting.</div>}
        {online && pending > 0 && <div className="offline" style={{ marginTop: 10 }}>Syncing {pending}…</div>}
        {!editable && (
          <div className="ban" style={{ marginTop: 10, background: "#F4F4F1", color: "#6b6b64" }}>
            👀 View only — you're not playing in this match, so you can't change its score.
          </div>
        )}
        {msg && <div className={`ban ${msg.k}`} style={{ marginTop: 10 }}>{msg.t}</div>}

        <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "12px 0 6px" }}>
          <Avatar team={{ name: A.name, color: A.color }} size={40} />
          <div style={{ flex: 1, fontWeight: 700, color: A.color }}>{m.nameA}</div>
          <div style={{ fontWeight: 800, fontSize: 30 }}>{s.a}–{s.b}</div>
          <div style={{ flex: 1, textAlign: "right", fontWeight: 700, color: B.color }}>{m.nameB}</div>
          <Avatar team={{ name: B.name, color: B.color }} size={40} />
        </div>
        <div className="muted" style={{ textAlign: "center", fontSize: 12 }}>holes won</div>

        <div className="timeline" ref={timelineRef}>
          {holes.map((r, i) => (
            <div key={i} className={`cell${i === sel ? " sel" : ""}`} onClick={() => setSel(i)}
              style={{ background: cellBg(r), color: r ? "#fff" : "#c2c8ba", borderColor: r ? cellBg(r) : "var(--line)" }}>
              {i + 1}
            </div>
          ))}
        </div>

        {sheet?.courseId && (
          <div className="seg" style={{ margin: "8px 0 2px" }}>
            <button className={`segbtn${view === "card" ? " on" : ""}`} onClick={() => setView("card")}>Card</button>
            <button className={`segbtn${view === "course" ? " on" : ""}`} onClick={openCourse}>Course</button>
            <button className={`segbtn${view === "green" ? " on" : ""}`} onClick={() => { openCourse(); setView("green"); loadGreen(sel + 1); }}>Green</button>
          </div>
        )}
        {view === "green" && (
          greens[sel + 1] === "loading" || greens[sel + 1] === undefined ? (
            <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 700 }}>Reading the green…</p></div>
          ) : greens[sel + 1] === false ? (
            <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>No lidar for this green — the card still works.</p></div>
          ) : (
            <GreenView data={greens[sel + 1]} position={pos} pinPos={pins[sel + 1]} holeNumber={sel + 1}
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
            <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>Couldn't load the course view — numbers still work below.</p></div>
          ) : packHole ? (
            <CourseView hole={packHole} wind={wind} pin={pins[sel + 1]} onMarkPin={markPin} position={pos} gpsState={gpsState} />
          ) : null
        )}
        <div style={{ textAlign: "center", fontWeight: 800, fontSize: 18, margin: "6px 0 2px" }}>Hole {sel + 1}</div>
        {sc && (
          <div className="muted" style={{ textAlign: "center", fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
            Par {sc.par[sel]} · {sc.yards[sel]} yds · SI {sc.si[sel]}
          </div>
        )}

        {grossMode ? (
          <>
            <div style={{ opacity: editable ? 1 : .4, pointerEvents: editable ? "auto" : "none" }}>
              {(sheet.players || []).map((p) => {
                const g = grossOf(p, sel + 1);
                const dots = strokesFor(p)[sel] || 0;
                const col = p.side === "A" ? A.color : B.color;
                const par = Number(sc.par[sel]);
                return (
                  <div key={p.rosterEntryId} className="grossrow">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, color: col, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {p.name || (p.side === "A" ? m.nameA : m.nameB)}
                        {dots !== 0 && <span className="strokedots" title={`${Math.abs(dots)} stroke${Math.abs(dots) > 1 ? "s" : ""} here`}>{dots > 0 ? "●".repeat(Math.min(dots, 3)) : "○"}</span>}
                      </div>
                      {g != null && sheet.net && (
                        <div className="muted" style={{ fontSize: 11, fontWeight: 600 }}>net {g - dots}</div>
                      )}
                    </div>
                    <button className="gbtn" onClick={() => setGross(p, -1, g == null ? par - 1 : undefined)}
                      disabled={!editable || (g ?? par) <= 1}>−</button>
                    <button className={`gnum${g == null ? " ghost" : ""}`} style={g != null ? { borderColor: col, color: g < par ? col : "var(--ink)" } : {}}
                      onClick={() => setGross(p, 0, g == null ? undefined : null)}>
                      {g ?? par}
                    </button>
                    <button className="gbtn" onClick={() => setGross(p, +1, g == null ? par + 1 : undefined)}
                      disabled={!editable || (g ?? 0) >= 20}>+</button>
                    {g != null && (
                      <span className="puttmini">
                        {[1, 2, 3].map((n) => {
                          const cur = puttsLocal[`${sel + 1}:${p.rosterEntryId}`] ?? p.putts?.[sel + 1] ?? null;
                          return (
                            <button key={n} className={`puttchip mini${cur === n ? " on" : ""}${n >= 3 ? " snake" : ""}`}
                              onClick={() => setPutts(p, n)}>{n}{n === 3 ? "+" : ""}</button>
                          );
                        })}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="help" style={{ textAlign: "center", marginTop: 8 }}>
              {editable
                ? `− / + from par, or tap the number to take par. The hole ${sheet.net ? "goes to the lower NET" : "goes to the lower"} score automatically. Tap a set number to clear.`
                : "You can follow this match live, but only players in it (or the organizer) can enter scores."}
            </div>

            {editable && (
              <div className="honorrow">
                {[["chip_in", "🎯 Chip-in"], ["sandy", "🏖 Sandy"], ["snake", "🐍 Snake"]].map(([k, label]) => (
                  <button key={k} className="honorbtn" onClick={() => setHonorFor(k)}>{label}</button>
                ))}
              </div>
            )}
            {honorFor && (
              <div className="honorpick">
                <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>Who?</span>
                {(sheet.players || []).map((p) => (
                  <button key={p.rosterEntryId} className="honorbtn" style={{ borderColor: p.side === "A" ? A.color : B.color }}
                    onClick={() => callHonor(honorFor, p)}>{shortName(p.name) || p.side}</button>
                ))}
                <button className="honorbtn" onClick={() => setHonorFor(null)}>✕</button>
              </div>
            )}
            {editable && (
              <button className="linkbtn" style={{ marginTop: 8 }} onClick={() => setClassic(true)}>
                Enter the hole winner directly instead
              </button>
            )}
          </>
        ) : (
          <>
            <div style={{ display: "flex", gap: 9, opacity: editable ? 1 : .4, pointerEvents: editable ? "auto" : "none", marginTop: 8 }}>
              <button className="bigbtn" style={{ background: A.color }} onClick={() => tap("A")} disabled={!editable}>{shortName(m.nameA)}</button>
              <button className="bigbtn" style={{ background: "#C9C9C2", color: "#221D13" }} onClick={() => tap("T")} disabled={!editable}>Tie</button>
              <button className="bigbtn" style={{ background: B.color }} onClick={() => tap("B")} disabled={!editable}>{shortName(m.nameB)}</button>
            </div>
            <div className="help" style={{ textAlign: "center", marginTop: 10 }}>
              {editable
                ? "Tap a winner — it auto-jumps to the next hole. Tap the same one again to clear."
                : "You can follow this match live, but only players in it (or the organizer) can enter scores."}
            </div>
            {editable && sheet && sheet.scorecard && classic && (
              <button className="linkbtn" style={{ marginTop: 6 }} onClick={() => setClassic(false)}>
                ‹ Back to stroke entry
              </button>
            )}
          </>
        )}

        <PhotoTiles code={code} canAdd={!!(board.canScoreAll || board.yourMatchIds?.length)} />

        <div style={{ borderTop: "1px solid var(--line)", marginTop: 16, paddingTop: 14, textAlign: "center" }}>
          <div className="lab">Team total</div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12 }}>
            <span style={{ fontWeight: 600 }}>{A.name}</span>
            <b style={{ color: A.color, fontSize: 26 }}>{totA}</b>
            <span className="muted">–</span>
            <b style={{ color: B.color, fontSize: 26 }}>{totB}</b>
            <span style={{ fontWeight: 600 }}>{B.name}</span>
          </div>
        </div>

      </div>

      <CaddiSheet context={caddiContext}
        header={view === "course" && packHole ? (
          <CourseView hole={packHole} wind={wind} pin={pins[sel + 1]} onMarkPin={markPin}
            position={pos} gpsState={gpsState} compact />
        ) : null} />
    </div>
  );
}

function shortName(n) { return (n || "").split(/[ &]/)[0]; }
