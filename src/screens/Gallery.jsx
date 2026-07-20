import { useEffect, useState, useRef, useCallback } from "react";
import { Bar, Spinner } from "../components.jsx";
import { useNav } from "../store.jsx";
import { useApi } from "../api.js";
import { getRecent } from "../lib/recent.js";
import { downscale } from "../lib/images.js";

// Per-tournament photo wall. Photos upload straight to object storage via
// presigned URLs (downscaled + EXIF-stripped on-device first); rows in our DB
// are the source of truth.
export default function Gallery() {
  const api = useApi();
  const { back, code: navCode } = useNav();
  const code = navCode || getRecent()[0]?.code || null;

  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(0);       // photos left in the current upload run
  const [view, setView] = useState(null);    // index open in the full-screen viewer
  const fileRef = useRef(null);
  const stripRef = useRef(null);

  const load = useCallback(async () => {
    if (!code) return;
    try { setData(await api(`/api/score/${code}/photos`)); }
    catch (e) { setErr(e.message); }
  }, [api, code]);
  useEffect(() => { load(); }, [load]);

  // Snap the viewer to the tapped photo when it opens.
  useEffect(() => {
    if (view == null) return;
    const el = stripRef.current?.children[view];
    el?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [view]);

  const upload = async (files) => {
    const list = [...files].slice(0, 12);
    if (!list.length) return;
    setErr(null);
    setBusy(list.length);
    for (const f of list) {
      try {
        const [main, thumb] = await Promise.all([downscale(f, 1900, 0.82), downscale(f, 420, 0.72)]);
        const s = await api(`/api/score/${code}/photos/sign`, { method: "POST" });
        const put = (url, blob) =>
          fetch(url, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob })
            .then((r) => { if (!r.ok) throw new Error(`Upload failed (${r.status})`); });
        await Promise.all([put(s.uploadUrl, main), put(s.thumbUploadUrl, thumb)]);
        await api(`/api/score/${code}/photos`, { method: "POST", body: JSON.stringify({ url: s.url, thumbUrl: s.thumbUrl }) });
      } catch (e) {
        setErr(e.message);
        break;
      } finally {
        setBusy((n) => Math.max(0, n - 1));
      }
    }
    load();
  };

  const del = async (p) => {
    try {
      await api(`/api/photos/${p.id}`, { method: "DELETE" });
      setView(null);
      load();
    } catch (e) { setErr(e.message); }
  };

  if (!code) {
    return (
      <div className="screen"><Bar title="Home" onBack={back} />
        <div className="pad"><div className="h1">Gallery</div>
          <p className="sub">Open a tournament first — each tournament has its own gallery.</p></div></div>
    );
  }
  if (!data && !err) return (<div className="screen"><Bar title="Home" onBack={back} /><Spinner /></div>);

  const photos = data?.photos || [];
  const cur = view != null ? photos[view] : null;

  return (
    <div className="screen">
      <Bar title="Home" onBack={back} />
      <div className="pad">
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="h1">Gallery</div>
            <p className="sub" style={{ margin: 0 }}>{photos.length ? `${photos.length} photo${photos.length > 1 ? "s" : ""} from the round` : "Photos from the round"}</p>
          </div>
          {data?.canUpload && (
            <button className="btn grn" style={{ width: "auto", marginTop: 0, padding: "10px 15px", fontSize: 13.5, flex: "0 0 auto" }}
              onClick={() => fileRef.current?.click()} disabled={busy > 0}>
              {busy > 0 ? `Uploading ${busy}…` : "＋ Add photos"}
            </button>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden
          onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />

        {err && <div className="ban err" style={{ marginTop: 12 }}>{err}</div>}

        {photos.length === 0 && !err ? (
          <div style={{ marginTop: 34, textAlign: "center", color: "var(--mut)" }}>
            <div style={{ fontSize: 44 }}>📸</div>
            <p style={{ fontSize: 13.5, marginTop: 8, maxWidth: 260, marginInline: "auto" }}>
              {data?.canUpload ? "No photos yet — be the first to capture the day." : "No photos yet. Players can add them as the round unfolds."}
            </p>
          </div>
        ) : (
          <div className="pgrid">
            {photos.map((p, i) => (
              <button key={p.id} className="pcell" onClick={() => setView(i)}>
                <img src={p.thumb_url || p.url} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}
      </div>

      {cur && (
        <div className="pviewer">
          <div className="pviewer-top">
            <button className="pviewer-x" onClick={() => setView(null)}>✕</button>
            <div style={{ flex: 1, minWidth: 0, textAlign: "center" }}>
              <b style={{ fontSize: 13 }}>{cur.uploader_name || "A player"}</b>
              <div style={{ fontSize: 11, opacity: .65 }}>{new Date(cur.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</div>
            </div>
            {(cur.mine || data?.canModerate)
              ? <button className="pviewer-del" onClick={() => del(cur)}>Delete</button>
              : <span style={{ width: 52 }} />}
          </div>
          <div className="pviewer-strip" ref={stripRef}
            onScroll={(e) => {
              const w = e.currentTarget.clientWidth;
              const i = Math.round(e.currentTarget.scrollLeft / w);
              if (i !== view && photos[i]) setView(i);
            }}>
            {photos.map((p) => (
              <div key={p.id} className="pviewer-slide"><img src={p.url} alt="" /></div>
            ))}
          </div>
          <div className="pviewer-count">{view + 1} / {photos.length}</div>
        </div>
      )}
    </div>
  );
}
