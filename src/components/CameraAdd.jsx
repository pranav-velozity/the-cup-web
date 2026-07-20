import { useRef, useState } from "react";
import { useApi } from "../api.js";
import { useNav } from "../store.jsx";
import { downscale } from "../lib/images.js";

// Two side-by-side tiles for mid-round screens: snap a photo (uploads in the
// background, never leaves scoring) and open the gallery. Add-photo shows
// only for people who can contribute; Gallery shows for everyone.
export default function PhotoTiles({ code, canAdd = true }) {
  const api = useApi();
  const { go } = useNav();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(0);
  const [flash, setFlash] = useState(null); // "ok" | "err"

  const upload = async (files) => {
    const list = [...files].slice(0, 8);
    if (!list.length) return;
    setBusy(list.length);
    let failed = false;
    for (const f of list) {
      try {
        const [main, thumb] = await Promise.all([downscale(f, 1900, 0.82), downscale(f, 420, 0.72)]);
        const s = await api(`/api/score/${code}/photos/sign`, { method: "POST" });
        const put = (url, blob) =>
          fetch(url, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob })
            .then((r) => { if (!r.ok) throw new Error("upload"); });
        await Promise.all([put(s.uploadUrl, main), put(s.thumbUploadUrl, thumb)]);
        await api(`/api/score/${code}/photos`, { method: "POST", body: JSON.stringify({ url: s.url, thumbUrl: s.thumbUrl }) });
      } catch {
        failed = true;
      } finally {
        setBusy((n) => Math.max(0, n - 1));
      }
    }
    setFlash(failed ? "err" : "ok");
    setTimeout(() => setFlash(null), 2000);
  };

  return (
    <div className="phototiles">
      {canAdd && (
        <button className="phototile" onClick={() => fileRef.current?.click()} disabled={busy > 0}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" />
          </svg>
          <span>{busy > 0 ? `Uploading ${busy}…` : flash === "ok" ? "Added ✓" : flash === "err" ? "Failed — retry" : "Add photo"}</span>
        </button>
      )}
      <button className="phototile" onClick={() => go("gallery", { code })}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="1.6" /><path d="M21 15l-5-5L5 21" />
        </svg>
        <span>Gallery</span>
      </button>
      <input ref={fileRef} type="file" accept="image/*" multiple hidden
        onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
    </div>
  );
}
