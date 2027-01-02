import { T } from "./theme.js";

export function Avatar({ team, size = 44 }) {
  const bg = team?.color || T.teamA;
  const kind = team?.kind || "crest";
  const logo = team?.logoUrl || team?.logo_url;
  const initials = (team?.name || "T")
    .split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="crest" style={{ width: size, height: size, background: bg, fontSize: size * 0.34, overflow: "hidden" }}>
      {kind === "logo" && logo
        ? <img src={logo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        : kind === "emoji" && team?.emoji
        ? <span style={{ fontSize: size * 0.5 }}>{team.emoji}</span>
        : initials}
    </div>
  );
}

export function Bar({ title, onBack }) {
  return (
    <div className="bar">
      {onBack ? (
        // Always "Back": the label used to name a destination ("Home") while
        // the action popped the nav stack — which could land elsewhere.
        <button className="back" onClick={onBack}>‹ Back</button>
      ) : (
        <span style={{ fontWeight: 700 }}>{title}</span>
      )}
      <img src="/icons/logo.png" alt="cAddi" className="barlogo" />
    </div>
  );
}

const IC = {
  orb: (<>
    <circle cx="12" cy="12" r="9" />
    <ellipse cx="12" cy="12" rx="9" ry="3.6" />
    <path d="M12 3a9 9 0 0 1 0 18" strokeDasharray="1.5 2.5" />
    <circle cx="8.5" cy="9.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="14" r="1" fill="currentColor" stroke="none" />
  </>),
  home: <path d="M3 11l9-8 9 8M5 10v10h14V10" />,
  create: <path d="M12 5v14M5 12h14" />,
  play: <path d="M8 5v14l11-7z" />,
  admin: <path d="M12 3l7 3v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6z" />,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></>,
  gallery: <><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="1.6" /><path d="M21 15l-5-5L5 21" /></>,
  rounds: <><path d="M5 20V4" /><path d="M5 4l9 3-9 3" /><circle cx="17.5" cy="17.5" r="3" /></>,
  groups: <><circle cx="9" cy="8" r="3" /><path d="M3 19c.8-2.8 3.2-4.3 6-4.3s5.2 1.5 6 4.3" /><circle cx="17.2" cy="9.3" r="2.4" /><path d="M16.4 14.3c2.4.3 4.1 1.6 4.8 3.7" /></>,
};

export function BottomNav({ active, go, isAdmin, unread }) {
  const item = (key, label, path, dot) => (
    <button className={`navbtn${active === key ? " on" : ""}`} onClick={() => go(key)}>
      <span style={{ position: "relative", display: "flex" }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round">{path}</svg>
        {dot && <span style={{ position: "absolute", top: -2, right: -3, width: 8, height: 8, borderRadius: "50%", background: "#D9534F", border: "1.5px solid #fff" }} />}
      </span>
      <span>{label}</span>
    </button>
  );
  return (
    <div className="bottomnav">
      {item("home", "Home", IC.home)}
      {item("game", "neuron+", IC.orb)}
      {item("rounds", "Rounds", IC.rounds)}
      {item("groups", "Groups", IC.groups)}
      {item("notifs", "Alerts", IC.bell, unread)}
      {isAdmin && item("admin", "Admin", IC.admin)}
    </div>
  );
}

export function Splash({ onDone }) {
  return (
    <div className="splash" onAnimationEnd={onDone}>
      <div className="sp-word"><Wordmark size={56} /></div>
    </div>
  );
}

export function Spinner() {
  return <div className="center" style={{ padding: 50 }}><div className="spin" /></div>;
}

// One-line broadcast ticker: recent events flow right-to-left in a loop.
// Static (latest first, no motion) until there are 3+ items; touch pauses it.
// A brand-new headline briefly flashes the strip green.
import { useEffect as _useEffect, useRef as _useRef, useState as _useState } from "react";

// The brand wordmark: cAddi, where the dot of the i is the gold spark —
// the same mark as the app icon. Use anywhere the name is rendered.
export function Wordmark({ size = 18, color }) {
  return (
    <span style={{ fontWeight: 800, letterSpacing: "-.02em", fontSize: size, color, whiteSpace: "nowrap" }}>
      cAdd<span className="brandi">ı<span className="tittle">✦</span></span>
    </span>
  );
}

export function Ticker({ items, colorA, colorB, style }) {
  const [paused, setPaused] = _useState(false);
  const [fresh, setFresh] = _useState(false);
  const topRef = _useRef(null);

  const list = (items || []).slice(0, 8);
  _useEffect(() => {
    const top = list[0]?.id;
    if (top && topRef.current && top !== topRef.current) {
      setFresh(true);
      const t = setTimeout(() => setFresh(false), 1200);
      return () => clearTimeout(t);
    }
    topRef.current = top;
  }, [list[0]?.id]);
  _useEffect(() => { topRef.current = list[0]?.id; }, []);

  const dotFor = (e) => (e.side === "A" ? colorA : e.side === "B" ? colorB : "#C4CABD");
  const loop = list.length >= 3;

  if (!list.length) {
    return (
      <div className={`tstrip${fresh ? " fresh" : ""}`} style={style}>
        <div className="tstrip-track still"><span className="tstrip-item" style={{ color: "var(--mut)" }}>Live updates appear here as play begins</span></div>
      </div>
    );
  }

  const run = (k) => (
    <div className="tstrip-run" key={k} aria-hidden={k === "b"}>
      {list.map((e, i) => (
        <span key={`${k}-${e.id || i}`} className="tstrip-item">
          <span className="tickdot" style={{ background: dotFor(e) }} />
          {e.text}{e.hole != null ? ` · H${e.hole}` : ""}
        </span>
      ))}
    </div>
  );

  return (
    <div className={`tstrip${fresh ? " fresh" : ""}${paused ? " paused" : ""}`} style={style}
      onTouchStart={() => setPaused(true)} onTouchEnd={() => setPaused(false)} onTouchCancel={() => setPaused(false)}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className={`tstrip-track${loop ? " loop" : " still"}`} style={loop ? { "--tdur": `${Math.max(16, list.length * 7)}s` } : undefined}>
        {run("a")}{loop && run("b")}
      </div>
    </div>
  );
}
