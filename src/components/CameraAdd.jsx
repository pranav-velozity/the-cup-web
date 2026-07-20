import { useRef, useState } from "react";
import { useApi } from "../api.js";
import { downscale } from "../lib/images.js";

// One-tap photo capture for mid-round screens: opens the camera/library,
// uploads in the background, never navigates away from scoring.
export default function CameraAdd({ code, visible = true }) {
  const api = useApi();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(0);
  const [flash, setFlash] = useState(null); // "ok" | "err"

  if (!visible || !code) return null;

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
    setTimeout(() => setFlash(null), 1800);
  };

  return (
    <>
      <button className="cambtn" title="Add a photo to the gallery"
        onClick={() => fileRef.current?.click()} disabled={busy > 0}>
        {busy > 0 ? <span className="cambtn-n">{busy}</span>
          : flash === "ok" ? "✓"
          : flash === "err" ? "!"
          : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" />
            </svg>
          )}
      </button>
      <input ref={fileRef} type="file" accept="image/*" multiple hidden
        onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
    </>
  );
}
