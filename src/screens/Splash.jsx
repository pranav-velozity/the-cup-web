import { useEffect, useRef, useState } from "react";
import { Wordmark } from "../components.jsx";

// ============================================================
//  The load screen IS the idea: a white field where the orb
//  assembles itself — neurons pop in, synapses draw between
//  them, gold signals start to fire — then cAddi signs it.
//  First-ever open gets the full ceremony; returns are brisk.
// ============================================================
const N = 110;
const DIMS = [
  { l: "LONG GAME", a: -90 }, { l: "MISSES", a: -18 }, { l: "STROKES GAINED", a: 54 },
  { l: "SHORT GAME", a: 126 }, { l: "MOMENTUM", a: 198 },
];
// example neurons so the orb previews its finished self
const SAMPLES = [
  { a: -90, v: "+1", leak: true, at: 0.55, r: 16 },
  { a: 126, v: "2.1", leak: true, at: 0.62, r: 14 },
  { a: 54, v: "+0.2", leak: false, at: 0.69, r: 11 },
];

export default function Splash({ onDone }) {
  const hostRef = useRef(null);
  const [out, setOut] = useState(false);
  const [word, setWord] = useState(false);

  useEffect(() => {
    const DUR = 15000; // the full ceremony, every open
    try { localStorage.setItem("caddi-seen", "1"); } catch { /* fine */ }

    const host = hostRef.current;
    const cv = document.createElement("canvas");
    host.appendChild(cv);
    const x = cv.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = host.clientWidth, H = host.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    cv.style.width = `${W}px`; cv.style.height = `${H}px`;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const CX = W / 2, CY = H * 0.44, R = Math.min(W, H) * 0.3;

    const pts = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), t = i * 2.39996;
      pts.push({ x: Math.cos(t) * r, y, z: Math.sin(t) * r, born: Math.random() });
    }
    const edges = [], seen = new Set();
    for (let i = 0; i < N; i++) {
      const near = [...Array(N).keys()].filter((j) => j !== i)
        .map((j) => [j, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y, pts[i].z - pts[j].z)])
        .sort((a, b) => a[1] - b[1]).slice(0, 3);
      for (const [j] of near) {
        const k = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (!seen.has(k)) { seen.add(k); edges.push({ i, j, born: Math.random() }); }
      }
    }
    const signals = [];
    let stop = false, raf, t0 = performance.now(), wordShown = false, doneCalled = false;

    const frame = (now) => {
      if (stop) return;
      const t = (now - t0) / DUR;               // 0..1 of the ceremony
      const rot = 0.4 + (now - t0) / 9000;
      x.clearRect(0, 0, W, H);
      const P = pts.map((p) => {
        const X = p.x * Math.cos(rot) + p.z * Math.sin(rot);
        const Z = -p.x * Math.sin(rot) + p.z * Math.cos(rot);
        const s = 1 / (1 + Z * 0.18);
        return { sx: CX + X * R * s, sy: CY + p.y * R * s * 0.98, z: Z, s };
      });
      // neurons pop in over the first 45%
      const popT = Math.min(1, t / 0.45);
      for (let i = 0; i < N; i++) {
        const p = pts[i];
        if (p.born > popT) continue;
        const age = Math.min(1, (popT - p.born) * 8);
        const q = P[i];
        x.fillStyle = `rgba(63,66,72,${Math.max(0.05, 0.30 - q.z * 0.22) * age})`;
        x.beginPath(); x.arc(q.sx, q.sy, 1.2 * q.s * (1.6 - 0.6 * age), 0, 7); x.fill();
      }
      // synapses draw themselves between 15% and 75%
      // the order of becoming: neurons and dimensions first, then the
      // connections knit them together — which is how things happen
      const linkT = Math.max(0, Math.min(1, (t - 0.32) / 0.55));
      x.lineWidth = 0.6;
      for (const e of edges) {
        if (e.born > linkT) continue;
        const grow = Math.min(1, (linkT - e.born) * 6);
        const a = P[e.i], b = P[e.j], dep = (a.z + b.z) / 2;
        x.strokeStyle = `rgba(63,66,72,${Math.max(0.015, 0.14 - dep * 0.10) * Math.min(1, grow + 0.2)})`;
        x.beginPath(); x.moveTo(a.sx, a.sy);
        x.lineTo(a.sx + (b.sx - a.sx) * grow, a.sy + (b.sy - a.sy) * grow);
        x.stroke();
      }
      // once half-connected, thought begins
      if (t > 0.5 && Math.random() < 0.1 && signals.length < 7) {
        const e = edges[Math.floor(Math.random() * edges.length)];
        if (e.born <= linkT) signals.push({ e, t: 0 });
      }
      for (let k = signals.length - 1; k >= 0; k--) {
        const sg = signals[k]; sg.t += 0.03;
        if (sg.t > 1) { signals.splice(k, 1); continue; }
        const a = P[sg.e.i], b = P[sg.e.j];
        for (let q = 0; q < 4; q++) {
          const tt = sg.t - q * 0.07; if (tt < 0) continue;
          x.fillStyle = `rgba(245,189,37,${0.9 - q * 0.24})`;
          x.beginPath();
          x.arc(a.sx + (b.sx - a.sx) * tt, a.sy + (b.sy - a.sy) * tt, 1.9 - q * 0.3, 0, 7);
          x.fill();
        }
      }
      // the frame of the soul fades in once the web is mostly built
      const ringA = Math.max(0, Math.min(1, (t - 0.05) / 0.12));
      if (ringA > 0) {
        x.textBaseline = "middle";
        const RING = R + 28;
        for (const d of DIMS) {
          const th = (d.a * Math.PI) / 180;
          let lx = CX + Math.cos(th) * RING;
          const ly = CY + Math.sin(th) * RING * 0.92;
          x.font = "800 11px system-ui";
          const tw = x.measureText(d.l).width;
          if (Math.cos(th) > 0.35) lx = Math.min(lx, W - tw - 10);
          else if (Math.cos(th) < -0.35) lx = Math.max(lx, tw + 10);
          else lx = Math.max(tw / 2 + 10, Math.min(W - tw / 2 - 10, lx));
          x.fillStyle = `rgba(17,18,20,${0.9 * ringA})`;
          x.textAlign = Math.abs(Math.cos(th)) < 0.35 ? "center" : Math.cos(th) > 0 ? "left" : "right";
          x.fillText(d.l, lx, ly);
        }
        // example neurons pop in with a spring
        for (const sm of SAMPLES) {
          if (t < sm.at) continue;
          const age = Math.min(1, (t - sm.at) * 14);
          const spring = age < 1 ? 1 + Math.sin(age * Math.PI) * 0.25 : 1;
          const th = (sm.a * Math.PI) / 180;
          const px = CX + Math.cos(th) * R * 0.64, py = CY + Math.sin(th) * R * 0.6;
          const r = sm.r * spring;
          const glow = x.createRadialGradient(px, py, r * 0.4, px, py, r * 2);
          glow.addColorStop(0, sm.leak ? `rgba(245,189,37,${0.3 * age})` : `rgba(46,125,91,${0.26 * age})`);
          glow.addColorStop(1, "rgba(245,189,37,0)");
          x.fillStyle = glow; x.beginPath(); x.arc(px, py, r * 2, 0, 7); x.fill();
          x.fillStyle = sm.leak ? "#F2BC32" : "#3B8A66";
          x.globalAlpha = age; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); x.globalAlpha = 1;
          x.fillStyle = "#FFFFFF"; x.textAlign = "center";
          x.font = `800 ${Math.max(8, r * 0.6)}px system-ui`;
          x.fillText(sm.v, px, py + 0.5);
        }
      }
      if (t > 0.5 && !wordShown) { wordShown = true; setWord(true); }
      if (t >= 1 && !doneCalled) { doneCalled = true; setOut(true); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { stop = true; cancelAnimationFrame(raf); host.removeChild(cv); };
  }, []);

  return (
    <div className={`splash5${out ? " out" : ""}`} onTransitionEnd={() => out && onDone()}>
      <div ref={hostRef} className="sp5-orb" />
      <div className={`sp5-word${word ? " in" : ""}`}>
        <Wordmark size={56} />
        <div className="sp5-tag">with neuron<b>+</b> · for connected game improvement</div>
      </div>
    </div>
  );
}
