import { useEffect, useState } from "react";

const DISMISS = "toto-install-dismissed";

function isStandalone() {
  return window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
}
function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
}

// Chrome fires beforeinstallprompt once, early — capture it at module scope so
// both the banner and the persistent button can use it whenever they mount.
let deferredEvt = null;
const subs = new Set();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredEvt = e;
    subs.forEach((fn) => fn());
  });
}

async function promptInstall() {
  if (!deferredEvt) return false;
  deferredEvt.prompt();
  try { await deferredEvt.userChoice; } catch { /* dismissed */ }
  deferredEvt = null;
  subs.forEach((fn) => fn());
  return true;
}

// First-visit banner (dismissible).
export default function InstallPrompt() {
  const [, force] = useState(0);
  const [show, setShow] = useState(() => !isStandalone() && localStorage.getItem(DISMISS) !== "1");
  const ios = isIOS();

  useEffect(() => {
    const fn = () => force((n) => n + 1);
    subs.add(fn);
    return () => subs.delete(fn);
  }, []);

  if (!show || isStandalone()) return null;

  const dismiss = () => { localStorage.setItem(DISMISS, "1"); setShow(false); };
  const install = async () => { if (await promptInstall()) setShow(false); };

  return (
    <div style={{ background: "#FBF1D8", border: "1px solid #EBD9A6", borderRadius: 14, padding: "12px 14px", marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <img src="/icons/icon-192.png" alt="" width="34" height="34" style={{ borderRadius: 9 }} />
        <div style={{ flex: 1 }}>
          <b style={{ fontSize: 13.5 }}>Add cAdd-I to your home screen</b>
          <div style={{ fontSize: 12, color: "#7a5b18", marginTop: 1 }}>
            {ios ? "Tap the Share icon, then \u201CAdd to Home Screen.\u201D" : "Launch it like an app, full-screen."}
          </div>
        </div>
        {!ios && deferredEvt && <button className="btn grn" style={{ width: "auto", marginTop: 0, padding: "8px 14px", fontSize: 13 }} onClick={install}>Add</button>}
        <button onClick={dismiss} aria-label="Dismiss" style={{ background: "none", border: "none", fontSize: 18, color: "#9a8a5a", cursor: "pointer", lineHeight: 1 }}>×</button>
      </div>
    </div>
  );
}

// Persistent quiet button — lives on Home even after the banner is dismissed,
// hidden once the app is actually installed. Android: real install prompt.
// iOS (no API): opens a how-to sheet.
export function InstallButton() {
  const [, force] = useState(0);
  const [howto, setHowto] = useState(false);

  useEffect(() => {
    const fn = () => force((n) => n + 1);
    subs.add(fn);
    return () => subs.delete(fn);
  }, []);

  if (isStandalone()) return null;

  const onClick = async () => {
    if (await promptInstall()) return;
    setHowto(true); // iOS, or Chrome without a captured prompt
  };

  return (
    <>
      <button className="linkbtn" style={{ display: "flex", alignItems: "center", gap: 7, margin: "16px auto 0" }} onClick={onClick}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></svg>
        Add cAdd-I to your home screen
      </button>
      {howto && (
        <>
          <div className="caddi-scrim" onClick={() => setHowto(false)} />
          <div className="caddi-sheet open" style={{ zIndex: 21 }}>
            <div className="caddi-grip" onClick={() => setHowto(false)} />
            <div style={{ padding: "6px 20px 26px" }}>
              <b style={{ fontSize: 16 }}>Add cAdd-I to your home screen</b>
              {isIOS() ? (
                <ol style={{ margin: "12px 0 0", paddingLeft: 20, fontSize: 13.5, lineHeight: 1.9 }}>
                  <li>Tap the <b>Share</b> button <span style={{ opacity: .7 }}>(square with an up arrow)</span> in Safari's toolbar</li>
                  <li>Scroll and tap <b>Add to Home Screen</b></li>
                  <li>Tap <b>Add</b> — cAdd-I opens full-screen like an app</li>
                </ol>
              ) : (
                <ol style={{ margin: "12px 0 0", paddingLeft: 20, fontSize: 13.5, lineHeight: 1.9 }}>
                  <li>Open your browser's <b>menu</b> (three dots)</li>
                  <li>Tap <b>Add to Home screen</b> (or <b>Install app</b>)</li>
                </ol>
              )}
              <button className="btn grn" style={{ marginTop: 16 }} onClick={() => setHowto(false)}>Got it</button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
