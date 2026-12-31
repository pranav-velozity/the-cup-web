import { useEffect, useState } from "react";
import { useRoundsApi } from "../api.js";
import { useNav } from "../store.jsx";
import { Bar, Spinner } from "../components.jsx";

const fmtDate = (d) => { try { return new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" }); } catch { return ""; } };
const vsParLabel = (v) => (v == null ? "" : v === 0 ? "E" : v > 0 ? `+${v}` : `${v}`);

export default function Rounds() {
  const rounds = useRoundsApi();
  const { go, back } = useNav();
  const [list, setList] = useState(null);

  useEffect(() => {
    rounds.mine().then((d) => setList(d.rounds || [])).catch(() => setList([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="screen">
      <Bar title="My rounds" onBack={back} />
      <div className="pad">
        <div className="h1">My rounds</div>
        <p className="sub">Every card you've played — in-progress rounds pick up where you left off.</p>
        <button className="btn grn" onClick={() => go("round")}>Quick round ›</button>
        <div style={{ height: 14 }} />
        {list === null ? <Spinner /> :
          list.length === 0 ? <p className="muted" style={{ fontSize: 13 }}>No rounds yet — your first card awaits.</p> :
          list.map((r) => (
            <button key={r.id} className="act" onClick={() => go("round", { params: { roundId: r.id } })}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <b style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {r.course_name || "Casual round"}{r.tee_name ? ` · ${r.tee_name}` : ""}
                </b>
                <span className="muted" style={{ fontSize: 11.5, fontWeight: 600, flex: "0 0 auto" }}>{fmtDate(r.started_at)}</span>
              </div>
              <p>
                {r.posted_at ? "" : "In progress · "}
                {r.holes_played}/18 · {r.gross_total ?? "—"} gross
                {r.vs_par != null ? ` · ${vsParLabel(r.vs_par)}` : ""}
                {r.stableford != null ? ` · ${r.stableford} pts` : ""}
              </p>
            </button>
          ))}
      </div>
    </div>
  );
}
