import { useEffect, useState } from "react";
import { useGroupsApi } from "../api.js";
import { useNav } from "../store.jsx";
import { Bar, Spinner } from "../components.jsx";

// Groups — the year-round crew. Create with members (name + phone, both
// mandatory); everyone sees shared rounds, challenges and standings.
export default function Groups() {
  const groupsApi = useGroupsApi();
  const { go, back } = useNav();
  const [list, setList] = useState(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [myName, setMyName] = useState("");
  const [bulk, setBulk] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const load = () => groupsApi.mine().then((d) => setList(d.groups || [])).catch(() => setList([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const create = async () => {
    setBusy(true); setErr(null);
    try {
      const members = bulk.split("\n").map((l) => {
        const m = l.split(/[,\t]/).map((x) => x.trim());
        return m[0] && m[1] ? { name: m[0], phone: m[1] } : null;
      }).filter(Boolean);
      const g = await groupsApi.create({ name: name.trim(), myName: myName.trim(), members });
      setCreating(false); setName(""); setBulk("");
      go("group", { params: { groupId: g.id } });
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  return (
    <div className="screen">
      <Bar title="Groups" onBack={back} />
      <div className="pad">
        <div className="h1">Groups</div>
        <p className="sub">Your regular crew — shared rounds, season matches, standings, bragging rights.</p>

        {!creating ? (
          <button className="btn grn" onClick={() => setCreating(true)}>Create a group ›</button>
        ) : (
          <div className="strokecard">
            {err && <div className="ban err">{err}</div>}
            <div className="lab">Group name</div>
            <input className="inp" placeholder="Saturday Regulars" value={name} onChange={(e) => setName(e.target.value)} />
            <div className="lab" style={{ marginTop: 10 }}>Your name in the group</div>
            <input className="inp" placeholder="Pranav" value={myName} onChange={(e) => setMyName(e.target.value)} />
            <div className="lab" style={{ marginTop: 10 }}>Members <span className="muted" style={{ textTransform: "none", letterSpacing: 0 }}>· one per line: Name, phone</span></div>
            <textarea className="inp" rows={4} placeholder={"Ram, +1 555 010 1234\nHetal, +61 400 000 000"}
              value={bulk} onChange={(e) => setBulk(e.target.value)} style={{ resize: "vertical", width: "100%" }} />
            <button className="btn grn" style={{ marginTop: 12 }} disabled={busy || !name.trim() || !myName.trim()} onClick={create}>
              {busy ? "…" : "Create group"}
            </button>
            <button className="linkbtn" style={{ marginTop: 6 }} onClick={() => setCreating(false)}>Cancel</button>
          </div>
        )}

        <div style={{ height: 14 }} />
        {list === null ? <Spinner /> :
          list.length === 0 ? <p className="muted" style={{ fontSize: 13 }}>No groups yet.</p> :
          list.map((g) => (
            <button key={g.id} className="act" onClick={() => go("group", { params: { groupId: g.id } })}>
              <b>{g.name}</b>
              <p>{g.member_count} member{g.member_count === 1 ? "" : "s"}</p>
            </button>
          ))}
      </div>
    </div>
  );
}
