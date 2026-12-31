import { useEffect, useState, useCallback } from "react";
import { useApi } from "../api.js";
import { useNav } from "../store.jsx";
import { Bar, Spinner } from "../components.jsx";
import { SWATCHES } from "../theme.js";
import { SCORING, FORMATS, SCORING_ORDER, FORMAT_ORDER, comboInfo, summarize, countLabel, countWord, defaultPph } from "../lib/formats.js";
import CoursePicker from "../components/CoursePicker.jsx";

// Post-setup editing. Names/teams are always editable; a day's format/count
// locks the moment it has scores (the server enforces the same rule).
export default function EditTournament() {
  const api = useApi();
  const { code, back } = useNav();
  const [t, setT] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const [name, setName] = useState("");
  const [an, setAn] = useState(""); const [ac, setAc] = useState("");
  const [bn, setBn] = useState(""); const [bc, setBc] = useState("");
  const [days, setDays] = useState([]);
  const [locks, setLocks] = useState(new Set());
  const [sheetDay, setSheetDay] = useState(null);

  const load = useCallback(async () => {
    try {
      const list = await api("/api/organizer/tournaments");
      const mine = list.find((x) => x.code === code);
      if (!mine) { setErr("Tournament not found"); return; }
      const d = await api(`/api/organizer/tournaments/${mine.id}`);
      setT(d);
      setName(d.name); setAn(d.team_a_name); setAc(d.team_a_color); setBn(d.team_b_name); setBc(d.team_b_color);
      const matchCounts = {};
      for (const m of d.matches) matchCounts[m.day_index] = (matchCounts[m.day_index] || 0) + 1;
      setDays(d.days.map((x) => ({
        day_index: x.day_index, scoring: x.scoring || "match", format: x.format,
        count: matchCounts[x.day_index] || 0, pph: x.points_per_hole, playAll: x.play_all !== false,
        courseSel: x.course_id
          ? { course: { courseId: x.course_id, name: x.course_name },
              tee: x.tee_name ? { name: x.tee_name, gender: x.tee_gender || null } : null,
              net: x.net !== false }
          : null,
      })));
      setLocks(new Set(d.scoredDays || []));
    } catch (e) { setErr(e.message); }
  }, [api, code]);

  useEffect(() => { load(); }, [load]);

  const setDay = (i, patch) => setDays((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  const save = async () => {
    setBusy(true); setErr(null); setSaved(false);
    try {
      await api(`/api/organizer/tournaments/${t.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: name.trim() || t.name, teamA: { name: an.trim() || "Team A", color: ac }, teamB: { name: bn.trim() || "Team B", color: bc } }),
      });
      const editable = days.filter((d) => !locks.has(d.day_index));
      if (editable.length) {
        await api(`/api/organizer/tournaments/${t.id}/days`, {
          method: "PUT",
          body: JSON.stringify({ days: editable.map((d) => ({ ...d, count: +d.count })) }),
        });
      }
      // Course changes (attach / change / detach), unlocked days only.
      for (const d of editable) {
        const was = t.days.find((x) => x.day_index === d.day_index);
        const cs = d.courseSel;
        const had = !!was?.course_id;
        const wants = !!(cs?.course && cs?.tee);
        const changed = wants
          ? String(cs.course.courseId) !== String(was?.course_id || "") ||
            cs.tee.name !== was?.tee_name || (cs.tee.gender || null) !== (was?.tee_gender || null) ||
            (cs.net !== false) !== (was?.net !== false)
          : had;
        if (!changed) continue;
        await api(`/api/organizer/tournaments/${t.id}/days/${d.day_index}/course`, {
          method: "PUT",
          body: JSON.stringify(wants
            ? { courseId: cs.course.courseId, courseName: cs.course.name,
                tee: cs.tee.name, gender: cs.tee.gender || undefined, net: cs.net !== false }
            : { courseId: null }),
        });
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2200);
      load();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  if (err && !t) return (<div className="screen"><Bar title="Hub" onBack={back} /><div className="pad"><div className="ban err">{err}</div></div></div>);
  if (!t) return (<div className="screen"><Bar title="Hub" onBack={back} /><Spinner /></div>);

  const countsOk = days.every((d) => locks.has(d.day_index) || +d.count >= 1);
  const fmtChanged = (d) => t.days.find((x) => x.day_index === d.day_index)?.format !== d.format;

  return (
    <div className="screen">
      <Bar title="Hub" onBack={back} />
      <div className="pad">
        <div className="h1">Edit tournament</div>
        <p className="sub">Names and teams any time. A day locks once it has scores.</p>
        {err && <div className="ban err">{err}</div>}
        {saved && <div className="ban" style={{ background: "#E9F6EF", color: "#16794A" }}>Saved ✓</div>}

        <div className="field"><label className="lab">Tournament name</label>
          <input className="inp" value={name} onChange={(e) => setName(e.target.value)} /></div>

        {[["A", an, setAn, ac, setAc], ["B", bn, setBn, bc, setBc]].map(([side, nm, setNm, col, setCol]) => (
          <div key={side} style={{ border: "1px solid var(--line)", background: "#fff", borderRadius: 14, padding: 13, marginBottom: 11 }}>
            <label className="lab">Team {side}</label>
            <input className="inp" value={nm} onChange={(e) => setNm(e.target.value)} />
            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              {SWATCHES.map((s) => (
                <button key={s} onClick={() => setCol(s)}
                  style={{ width: 30, height: 30, borderRadius: "50%", background: s, cursor: "pointer",
                    border: col === s ? "3px solid #221D13" : "3px solid transparent" }} />
              ))}
            </div>
          </div>
        ))}

        <div className="lab" style={{ marginTop: 6 }}>Days</div>
        <div className="daytilegrid">
          {days.map((d, i) => {
            const locked = locks.has(d.day_index);
            return (
              <button key={d.day_index} className="daytile" disabled={locked}
                style={locked ? { opacity: .62, cursor: "not-allowed" } : undefined}
                onClick={() => !locked && setSheetDay(i)}>
                <div className="daytile-top">
                  <span className="daytile-num">Day {d.day_index + 1}</span>
                  {locked
                    ? <svg className="daytile-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                    : <svg className="daytile-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={SCORING[d.scoring].icon} /></svg>}
                </div>
                <div className="daytile-fmt">{summarize(d)}{d.courseSel?.course ? <><br/>⛳ {d.courseSel.course.name}</> : null}</div>
                <div className="daytile-cnt">
                  <span>{d.count} {countWord(d)}</span>
                  {locked ? <span className="muted" style={{ fontSize: 11 }}>Locked · has scores</span> : <span className="daytile-edit">Edit ›</span>}
                </div>
              </button>
            );
          })}
        </div>

        <button className="btn grn" style={{ marginTop: 18 }} onClick={save} disabled={busy || !countsOk}>
          {busy ? "Saving…" : "Save changes"}
        </button>
        <p className="help" style={{ textAlign: "center", marginTop: 10 }}>
          Changing a day's format clears that day's pairings — you'll re-assign them in Pairings.
        </p>
      </div>

      {sheetDay !== null && <div className="caddi-scrim" onClick={() => setSheetDay(null)} />}
      <div className={`caddi-sheet daysheet${sheetDay !== null ? " open" : ""}`}>
        <div className="caddi-grip" onClick={() => setSheetDay(null)} />
        {sheetDay !== null && (() => {
          const d = days[sheetDay];
          return (
            <div className="daysheet-body">
              <div className="daysheet-head">
                <b style={{ fontSize: 16 }}>Day {d.day_index + 1}</b>
                <span className="daysheet-sum">{summarize(d)}</span>
              </div>

              <div className="lab">Scoring</div>
              <div className="scorerow">
                {SCORING_ORDER.map((k) => (
                  <button key={k} className={`scoretile${d.scoring === k ? " on" : ""}`}
                    onClick={() => setDay(sheetDay, { scoring: k, pph: k === "match" ? defaultPph(d.format) : 1 })}>
                    <svg className="scoreico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={SCORING[k].icon} /></svg>
                    <b>{SCORING[k].label}</b>
                    <span>{SCORING[k].blurb}</span>
                  </button>
                ))}
              </div>

              <div className="lab" style={{ marginTop: 14 }}>Format</div>
              <div className="fmtrow">
                {FORMAT_ORDER.map((k) => {
                  const info = comboInfo(d.scoring, k);
                  return (
                    <button key={k} className={`fmtchip${d.format === k ? " on" : ""}${info.ok ? "" : " off"}`}
                      disabled={!info.ok} onClick={() => setDay(sheetDay, { format: k, pph: d.scoring === "match" ? defaultPph(k) : 1 })}>
                      <svg className="fmtico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={FORMATS[k].icon} /></svg>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{FORMATS[k].label}</div>
                        <small className="muted" style={{ fontSize: 11 }}>{info.ok ? FORMATS[k].blurb : info.reason}</small>
                      </div>
                    </button>
                  );
                })}
              </div>
              {fmtChanged(d) && <p className="help" style={{ marginTop: 8, color: "#B4530A" }}>Format change — this day's pairings will be cleared.</p>}

              <div className="lab" style={{ marginTop: 14 }}>{countLabel(d)} {!(+d.count >= 1) && <span className="daytile-req">· required</span>}</div>
              <input className="inp" type="number" inputMode="numeric" value={d.count}
                onChange={(e) => setDay(sheetDay, { count: e.target.value === "" ? "" : Math.min(30, Math.max(0, +e.target.value || 0)) })}
                onBlur={(e) => setDay(sheetDay, { count: e.target.value === "" ? "" : Math.min(30, Math.max(1, +e.target.value || 1)) })} />

              <div className={`optwrap${SCORING[d.scoring].opts.length ? " show" : ""}`}>
                {SCORING[d.scoring].opts.includes("pph") && (
                  <div style={{ marginTop: 12 }}>
                    <label className="lab">Points / hole</label>
                    <input className="inp" type="number" inputMode="numeric" value={d.pph}
                      onChange={(e) => setDay(sheetDay, { pph: e.target.value === "" ? "" : Math.min(10, Math.max(0, +e.target.value || 0)) })}
                      onBlur={(e) => setDay(sheetDay, { pph: Math.min(10, Math.max(1, +e.target.value || 1)) })} />
                  </div>
                )}
                {SCORING[d.scoring].opts.includes("playAll") && (
                  <div className="checkrow" onClick={() => setDay(sheetDay, { playAll: !d.playAll })}>
                    <div className={`checkbox${d.playAll ? " on" : ""}`}>✓</div>
                    <div><b style={{ fontSize: 13 }}>Play all 18 holes</b>
                      <div className="help" style={{ marginTop: 2 }}>{d.playAll ? "Every hole is played and counted." : "A match ends once the lead is bigger than the holes left."}</div></div>
                  </div>
                )}
              </div>

              <CoursePicker value={d.courseSel} onChange={(cs) => setDay(sheetDay, { courseSel: cs })} />

              <button className="btn grn" style={{ marginTop: 18 }} onClick={() => setSheetDay(null)}>Done</button>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
