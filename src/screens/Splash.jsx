import { useEffect, useRef, useState } from "react";
import { Wordmark } from "../components.jsx";

// ============================================================
//  The load screen IS the idea: a white field where the orb
//  assembles itself — neurons pop in, synapses draw between
//  them, gold signals start to fire — then cAddi signs it.
//  First-ever open gets the full ceremony; returns are brisk.
// ============================================================
const N = 110;

export default function Splash({ onDone }) {
  const hostRef = useRef(null);
  const [out, setOut] = useState(false);
  const [word, setWord] = useState(false);

  useEffect(() => {
    let first = false;
    try {
      first = !localStorage.getItem("caddi-seen");
      localStorage.setItem("caddi-seen", "1");
    } catch { /* fine */ }
    const DUR = first ? 9000 : 4200;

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
      const linkT = Math.max(0, Math.min(1, (t - 0.15) / 0.6));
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
      <div className={`sp5-word${word ? " in" : ""}`}><Wordmark size={40} /></div>
    </div>
  );
}
