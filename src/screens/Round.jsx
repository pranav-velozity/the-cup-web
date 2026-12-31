import { useEffect, useState, useCallback, useRef } from "react";
import { useRoundsApi, useGroupsApi } from "../api.js";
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
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [groups, setGroups] = useState([]);
  const [shareTo, setShareTo] = useState({});
  const [posted, setPosted] = useState(null);   // post result
  const stripRef = useRef(null);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sc = round?.scorecard;
  const holes = round?.holes || [];
  const editable = round && !round.posted_at;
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
      const up = await rounds.hole(round.id, sel + 1, next);
      setRound(up);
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
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const vsParLabel = (v) => (v == null ? "—" : v === 0 ? "E" : v > 0 ? `+${v}` : `${v}`);

  if (phase === "loading") return (<div className="screen"><Bar title="Round" onBack={back} /><Spinner /></div>);

  // ---------- setup ----------
  if (phase === "setup") return (
    <div className="screen">
      <Bar title="Quick round" onBack={back} />
      <div className="pad">
        <p className="sub">Just you and the course. Pick where you're playing — or skip the course for a plain card.</p>
        {err && <div className="ban err">{err}</div>}
        <CoursePicker value={cs} onChange={setCs} endpoints={rounds} />
        <div className="lab" style={{ marginTop: 14 }}>Your handicap index <span className="muted" style={{ textTransform: "none", letterSpacing: 0 }}>· optional</span></div>
        <input className="inp" style={{ width: 110 }} placeholder="12.4" inputMode="decimal"
          value={hcp} onChange={(e) => setHcp(e.target.value)} />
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
      <div className="pad">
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
              <button className="gbtn" onClick={() => setGross(-1)} disabled={holes[sel] == null || holes[sel] <= 1}>−</button>
              <button className="gnum" style={{ minWidth: 96 }} onClick={() => {
                if (holes[sel] == null) { setGross(0); setTimeout(advance, 350); }
                else setGross(0, null);
              }}>
                {holes[sel] == null ? (sc ? `Par ${sc.par[sel]}` : "Score") : holes[sel]}
              </button>
              <button className="gbtn" onClick={() => setGross(+1)} disabled={holes[sel] == null || holes[sel] >= 20}>+</button>
              <button className="gbtn" style={{ width: "auto", padding: "0 14px", fontSize: 14 }} onClick={advance} disabled={sel >= 17}>Next ›</button>
            </div>
            <p className="help" style={{ textAlign: "center", marginTop: 6 }}>
              Tap the score to take par, − / + to adjust, tap it again to clear.
            </p>
            <button className="btn grn" style={{ marginTop: 16 }} disabled={!round.holes_played}
              onClick={() => { setSheetOpen(true); }}>
              Finish & post round
            </button>
          </>
        ) : (
          posted?.seasonResults?.length ? (
            <div className="ban ok" style={{ marginTop: 10 }}>
              Season match settled! Check the group board for the result.
            </div>
          ) : (
            <p className="help" style={{ textAlign: "center", marginTop: 10 }}>This round is posted — it's part of the record now.</p>
          )
        )}
      </div>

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
