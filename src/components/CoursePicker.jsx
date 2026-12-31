import { useEffect, useRef, useState } from "react";
import { useCourseApi } from "../api.js";

// Course + tee picker for a day editor sheet. Pure selection UI — the parent
// decides when to persist (Create attaches after redeem; Edit attaches on save).
// value = { course: {courseId, name, city, region} | null, tee: {name, gender} | null, net: bool }
export default function CoursePicker({ value, onChange, endpoints, initialQuery }) {
  const org = useCourseApi();
  const courses = endpoints || org;
  const [q, setQ] = useState(initialQuery || "");
  const [results, setResults] = useState(null);
  const [tees, setTees] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const seq = useRef(0);
  const booted = useRef(false);

  const v = value || { course: null, tee: null, net: true };
  const set = (patch) => onChange({ ...v, ...patch });

  // Concierge handoff: "round at Twin Creeks" arrives with the query — run it.
  useEffect(() => {
    if (booted.current || !initialQuery || initialQuery.trim().length < 3) return;
    booted.current = true;
    search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const search = async () => {
    const my = ++seq.current;
    setBusy(true); setErr(null); setResults(null);
    try {
      const r = await courses.search(q.trim());
      if (seq.current === my) setResults(r.courses || []);
    } catch (e) { if (seq.current === my) setErr(e.message); }
    if (seq.current === my) setBusy(false);
  };

  const pick = async (c) => {
    set({ course: c, tee: null });
    setResults(null); setTees(null); setErr(null); setBusy(true);
    try {
      const r = await courses.tees(c.courseId);
      // Tee items may be strings or {name, gender} objects; normalize.
      const list = (r.tees || []).map((t) =>
        typeof t === "string" ? { name: t, gender: null } : { name: t.name || String(t.tee || t), gender: t.gender || null });
      setTees(list);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  return (
    <div style={{ marginTop: 14 }}>
      <div className="lab">Course <span className="muted" style={{ textTransform: "none", letterSpacing: 0 }}>· optional — unlocks pars, handicaps &amp; net scoring</span></div>

      {v.course ? (
        <>
          <div className="crsattached">
            <span style={{ fontSize: 16 }}>⛳</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: 13.5 }}>{v.course.name}</b>
              <div className="muted" style={{ fontSize: 11 }}>
                {[v.course.city, v.course.region].filter(Boolean).join(", ")}
                {v.tee ? ` · ${v.tee.name}${v.tee.gender ? ` (${v.tee.gender})` : ""} tees` : ""}
              </div>
            </div>
            <button className="linkbtn" style={{ width: "auto", padding: "2px 4px" }}
              onClick={() => { set({ course: null, tee: null }); setTees(null); }}>Change</button>
          </div>

          {!v.tee && (
            <>
              <div className="lab" style={{ marginTop: 10 }}>Tees</div>
              {busy && <p className="muted" style={{ fontSize: 12 }}>Loading tees…</p>}
              {err && <div className="ban err">{err}</div>}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                {(tees || []).map((t, i) => (
                  <button key={i} className="teechip" onClick={() => set({ tee: t })}>
                    {t.name}{t.gender ? ` (${t.gender})` : ""}
                  </button>
                ))}
              </div>
            </>
          )}

          {v.tee && (
            <div className="checkrow" onClick={() => set({ net: !v.net })}>
              <div className={`checkbox${v.net ? " on" : ""}`}>✓</div>
              <div>
                <b style={{ fontSize: 13 }}>Net scoring (use handicaps)</b>
                <div className="help" style={{ marginTop: 2 }}>
                  {v.net ? "Holes go to the lower net score — add each player's handicap index on the Roster screen." : "Holes go to the lower gross score."}
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="watchrow" style={{ marginTop: 6 }}>
            <input placeholder="Search course name…" value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && q.trim().length >= 3) search(); }} />
            <button onClick={search} disabled={busy || q.trim().length < 3}>{busy ? "…" : "Search"}</button>
          </div>
          {err && <div className="ban err" style={{ marginTop: 8 }}>{err}</div>}
          {results && !results.length && <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>No courses found — try the full name.</p>}
          {(results || []).map((c) => (
            <button key={c.courseId} className="crsresult" onClick={() => pick(c)}>
              <span style={{ fontSize: 15 }}>⛳</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{c.name}</b>
                <div><small>{[c.city, c.region, c.country].filter(Boolean).join(", ")}</small></div>
              </div>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
