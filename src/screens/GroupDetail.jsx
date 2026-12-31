import { useEffect, useState, useCallback } from "react";
import { useGroupsApi } from "../api.js";
import { useNav } from "../store.jsx";
import { Bar, Spinner } from "../components.jsx";

const timeAgo = (ts) => {
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 90) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
};
const vsParLabel = (v) => (v == null ? "" : v === 0 ? "E" : v > 0 ? `+${v}` : `${v}`);

export default function GroupDetail() {
  const groupsApi = useGroupsApi();
  const { go, back, params } = useNav();
  const gid = params?.groupId;
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [chat, setChat] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [mName, setMName] = useState("");
  const [mPhone, setMPhone] = useState("");
  const [chOpen, setChOpen] = useState(false);
  const [chOpp, setChOpp] = useState("");
  const [chDue, setChDue] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!gid) return;
    groupsApi.get(gid).then(setData).catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gid]);
  useEffect(() => { load(); }, [load]);

  if (err) return (<div className="screen"><Bar title="Group" onBack={back} /><div className="pad"><div className="ban err">{err}</div></div></div>);
  if (!data) return (<div className="screen"><Bar title="Group" onBack={back} /><Spinner /></div>);

  const { group, me, members, posts, seasons, standings } = data;
  const openSeasons = seasons.filter((s) => s.status === "open");

  const say = async () => {
    const t = chat.trim();
    if (!t) return;
    setChat("");
    try { await groupsApi.post(gid, t); load(); } catch (e) { setErr(e.message); }
  };
  const addMember = async () => {
    setBusy(true);
    try { await groupsApi.addMember(gid, { name: mName, phone: mPhone }); setMName(""); setMPhone(""); setAddOpen(false); load(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const challenge = async () => {
    setBusy(true);
    try { await groupsApi.season(gid, chOpp, chDue || undefined); setChOpen(false); setChOpp(""); setChDue(""); load(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const postLine = (p) => {
    if (p.kind === "round" && p.round_id) return (
      <div className="act" key={p.id} style={{ cursor: "default" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <b style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            ⛳ {p.author_name || p.round_player} posted {p.course_name || "a round"}
          </b>
          <span className="muted" style={{ fontSize: 11, fontWeight: 700, flex: "0 0 auto" }}>{timeAgo(p.created_at)}</span>
        </div>
        <p>
          {p.holes_played}/18 · {p.gross_total ?? "—"} gross
          {p.vs_par != null ? ` · ${vsParLabel(p.vs_par)}` : ""}
          {p.stableford != null ? ` · ${p.stableford} pts` : ""}
        </p>
      </div>
    );
    if (p.kind === "season_result") {
      const s = seasons.find((x) => x.id === p.season_match_id);
      const r = s?.result;
      return (
        <div className="act" key={p.id} style={{ cursor: "default" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <b style={{ flex: 1 }}>🏁 Season match settled</b>
            <span className="muted" style={{ fontSize: 11, fontWeight: 700 }}>{timeAgo(p.created_at)}</span>
          </div>
          {s && r && (
            <p>
              {s.challenger_name} {r.stablefordChallenger} – {r.stablefordOpponent} {s.opponent_name} (Stableford)
              {" · holes "}{r.holesWonChallenger}-{r.holesWonOpponent}
              {" · "}{r.winner === "T" ? "all square" : `${r.winner === "C" ? s.challenger_name : s.opponent_name} takes it`}
            </p>
          )}
        </div>
      );
    }
    return (
      <div className="act" key={p.id} style={{ cursor: "default" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <b style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.author_name || "Someone"}</b>
          <span className="muted" style={{ fontSize: 11, fontWeight: 700, flex: "0 0 auto" }}>{timeAgo(p.created_at)}</span>
        </div>
        <p style={{ whiteSpace: "pre-wrap" }}>{p.body}</p>
      </div>
    );
  };

  return (
    <div className="screen">
      <Bar title={group.name} onBack={back} />
      <div className="pad">
        <div className="h1" style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{group.name}</span>
          <span className="muted" style={{ fontSize: 12, fontWeight: 700, flex: "0 0 auto" }}>{members.length} members</span>
        </div>

        {standings.length > 0 && (
          <div className="strokecard">
            <div className="lab">Season standings</div>
            {standings.map((s, i) => (
              <div key={s.memberId} style={{ display: "flex", gap: 8, padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: 13, fontWeight: 600, alignItems: "baseline" }}>
                <span className="muted" style={{ width: 16, fontWeight: 800 }}>{i + 1}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</span>
                <span>{s.w}-{s.l}{s.t ? `-${s.t}` : ""}</span>
                <span className="muted" style={{ fontSize: 11.5 }}>{s.pts} pts</span>
              </div>
            ))}
          </div>
        )}

        {openSeasons.length > 0 && (
          <div className="ban" style={{ background: "#FBF3DC", color: "var(--gold2)", marginBottom: 11 }}>
            {openSeasons.length} open challenge{openSeasons.length > 1 ? "s" : ""} — post a course round to this group to play your leg.
          </div>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn grn" style={{ flex: 1 }} onClick={() => setChOpen(true)}>Challenge ›</button>
          <button className="btn ghost" style={{ flex: 1 }} onClick={() => setAddOpen(true)}>Add member</button>
        </div>

        {chOpen && (
          <div className="strokecard" style={{ marginTop: 11 }}>
            <div className="lab">Season challenge</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 4 }}>
              {members.filter((m) => m.id !== me.memberId).map((m) => (
                <button key={m.id} className={`teechip${chOpp === m.id ? " on" : ""}`} onClick={() => setChOpp(m.id)}>{m.name}</button>
              ))}
            </div>
            <div className="lab" style={{ marginTop: 10 }}>Rounds due <span className="muted" style={{ textTransform: "none", letterSpacing: 0 }}>· optional</span></div>
            <input className="inp" type="date" value={chDue} onChange={(e) => setChDue(e.target.value)} style={{ width: 170 }} />
            <button className="btn grn" style={{ marginTop: 12 }} disabled={!chOpp || busy} onClick={challenge}>{busy ? "…" : "Throw it down"}</button>
            <button className="linkbtn" style={{ marginTop: 6 }} onClick={() => setChOpen(false)}>Cancel</button>
          </div>
        )}
        {addOpen && (
          <div className="strokecard" style={{ marginTop: 11 }}>
            <div className="lab">New member <span className="muted" style={{ textTransform: "none", letterSpacing: 0 }}>· name and phone required</span></div>
            <input className="inp" placeholder="Name" value={mName} onChange={(e) => setMName(e.target.value)} />
            <input className="inp" style={{ marginTop: 8 }} placeholder="+1 555 010 1234" inputMode="tel" value={mPhone} onChange={(e) => setMPhone(e.target.value)} />
            <button className="btn grn" style={{ marginTop: 12 }} disabled={!mName.trim() || !mPhone.trim() || busy} onClick={addMember}>{busy ? "…" : "Add"}</button>
            <button className="linkbtn" style={{ marginTop: 6 }} onClick={() => setAddOpen(false)}>Cancel</button>
          </div>
        )}

        <div className="lab" style={{ marginTop: 16 }}>Board</div>
        <div className="watchrow" style={{ marginBottom: 11 }}>
          <input placeholder="Say something…" value={chat} onChange={(e) => setChat(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && say()} />
          <button onClick={say} disabled={!chat.trim()}>Post</button>
        </div>
        {posts.length === 0 ? <p className="muted" style={{ fontSize: 13 }}>Quiet so far — share a round or start a challenge.</p> : posts.map(postLine)}
      </div>
    </div>
  );
}
