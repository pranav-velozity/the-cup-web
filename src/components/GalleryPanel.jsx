import { useEffect, useState, useRef, useCallback } from "react";
import { Spinner } from "../components.jsx";
import { useApi } from "../api.js";
import { downscale } from "../lib/images.js";

// The gallery itself — grid, uploader, full-screen viewer, delete — shared
// verbatim by the standalone Gallery screen and the board's slide-in drawer,
// so the two can never drift apart.
export default function GalleryPanel({ code, onChanged }) {
  const api = useApi();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(0);
  const [view, setView] = useState(null);
  const fileRef = useRef(null);
  const stripRef = useRef(null);

  const load = useCallback(async () => {
    if (!code) return;
    try { setData(await api(`/api/score/${code}/photos`)); }
    catch (e) { setErr(e.message); }
  }, [api, code]);
  useEffect(() => { load(); }, [load]);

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
    onChanged?.();
  };

  const del = async (p) => {
    try {
      await api(`/api/photos/${p.id}`, { method: "DELETE" });
      setView(null);
      load();
      onChanged?.();
    } catch (e) { setErr(e.message); }
  };

  if (!data && !err) return <Spinner />;

  const photos = data?.photos || [];
  const cur = view != null ? photos[view] : null;

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <p className="sub" style={{ margin: 0, flex: 1, minWidth: 0 }}>
          {photos.length ? `${photos.length} photo${photos.length > 1 ? "s" : ""} from the round` : "Photos from the round"}
        </p>
        {data?.canUpload && (
          <button className="btn grn" style={{ width: "auto", marginTop: 0, padding: "9px 14px", fontSize: 13, flex: "0 0 auto" }}
            onClick={() => fileRef.current?.click()} disabled={busy > 0}>
            {busy > 0 ? `Uploading ${busy}…` : "＋ Add photos"}
          </button>
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple hidden
        onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />

      {err && <div className="ban err" style={{ marginTop: 12 }}>{err}</div>}

      {photos.length === 0 && !err ? (
        <div style={{ marginTop: 30, textAlign: "center", color: "var(--mut)" }}>
          <div style={{ fontSize: 42 }}>📸</div>
          <p style={{ fontSize: 13.5, marginTop: 8, maxWidth: 250, marginInline: "auto" }}>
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
    </>
  );
}
