import { useEffect, useRef } from "react";

// ============================================================
//  The soul orb — a revolving neural globe. The dimension ring
//  is fixed (the frame of a golfer's game); the lattice turns
//  inside it; stat neurons hold their sector, gold for leaks,
//  green for strengths, a thin contract ring where a goal pins.
//  2D canvas, zero libraries.
// ============================================================

const DIMS = [
  { l: "LONG GAME", a: -90 }, { l: "MISSES", a: -18 }, { l: "STROKES GAINED", a: 54 },
  { l: "SHORT GAME", a: 126 }, { l: "MOMENTUM", a: 198 },
];
const N = 110;

export default function SoulOrb({ headliners = [], litDims = [], height = 300, thinking = false, onDim, onNeuron }) {
  const hostRef = useRef(null);
  const state = useRef({});

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const cv = document.createElement("canvas");
    cv.style.display = "block";
    cv.style.width = "100%";
    host.appendChild(cv);
    const x = cv.getContext("2d");
    const st = state.current;

    // fibonacci lattice + k-nearest edges, fixed in model space
    const pts = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), t = i * 2.39996;
      pts.push({ x: Math.cos(t) * r, y, z: Math.sin(t) * r });
    }
    const edges = [], seen = new Set();
    for (let i = 0; i < N; i++) {
      const near = [...Array(N).keys()].filter((j) => j !== i)
        .map((j) => [j, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y, pts[i].z - pts[j].z)])
        .sort((a, b) => a[1] - b[1]).slice(0, 3);
      for (const [j] of near) {
        const k = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (!seen.has(k)) { seen.add(k); edges.push([i, j]); }
      }
    }
    let W = 0, H = height, R = 0, CX = 0, CY = 0;
    const size = () => {
      W = host.clientWidth || 340;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = W * dpr; cv.height = H * dpr;
      cv.style.height = `${H}px`;
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      CX = W / 2; CY = H / 2; R = Math.min(W / 2 - 58, H / 2 - 26);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(host);

    const signals = []; // { i, j, t, v }
    st.anchors = [];
    let stop = false, rot = 0.6, last = performance.now();

    const frame = (now) => {
      if (stop) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      rot += dt * 0.105; // one turn a minute
      x.clearRect(0, 0, W, H);

      const P = pts.map((p) => {
        const X = p.x * Math.cos(rot) + p.z * Math.sin(rot);
        const Z = -p.x * Math.sin(rot) + p.z * Math.cos(rot);
        const s = 1 / (1 + Z * 0.18);
        return { sx: CX + X * R * s, sy: CY + p.y * R * s * 0.98, z: Z, s };
      });

      // whisper sphere
      const vg = x.createRadialGradient(CX, CY, R * 0.2, CX, CY, R * 1.05);
      vg.addColorStop(0, "rgba(244,241,234,.5)"); vg.addColorStop(1, "rgba(244,241,234,0)");
      x.fillStyle = vg; x.beginPath(); x.arc(CX, CY, R * 1.05, 0, 7); x.fill();
      // synapses
      x.lineWidth = 0.6;
      for (const [i, j] of edges) {
        const a = P[i], b = P[j], dep = (a.z + b.z) / 2;
        x.strokeStyle = `rgba(63,66,72,${Math.max(0.015, 0.14 - dep * 0.10)})`;
        x.beginPath(); x.moveTo(a.sx, a.sy); x.lineTo(b.sx, b.sy); x.stroke();
      }
      for (const p of P) {
        x.fillStyle = `rgba(63,66,72,${Math.max(0.05, 0.30 - p.z * 0.22)})`;
        x.beginPath(); x.arc(p.sx, p.sy, 1.1 * p.s, 0, 7); x.fill();
      }
      // signals fire along edges; harder while cAddi thinks
      if (Math.random() < (thinking ? 0.12 : 0.02) && signals.length < 6) {
        const [i, j] = edges[Math.floor(Math.random() * edges.length)];
        signals.push({ i, j, t: 0, v: 0.5 + Math.random() * 0.6 });
      }
      for (let k = signals.length - 1; k >= 0; k--) {
        const sg = signals[k]; sg.t += dt * sg.v;
        if (sg.t > 1) { signals.splice(k, 1); continue; }
        const a = P[sg.i], b = P[sg.j];
        for (let q = 0; q < 4; q++) {
          const tt = sg.t - q * 0.07; if (tt < 0) continue;
          x.fillStyle = `rgba(245,189,37,${0.9 - q * 0.24})`;
          x.beginPath();
          x.arc(a.sx + (b.sx - a.sx) * tt, a.sy + (b.sy - a.sy) * tt, 1.8 - q * 0.3, 0, 7);
          x.fill();
        }
      }
      // dimension ring, fixed
      x.textBaseline = "middle";
      const RING = R + 30;
      for (const d of DIMS) {
        const lit = litDims.includes(d.l);
        const th = (d.a * Math.PI) / 180;
        let lx = CX + Math.cos(th) * RING;
        const ly = CY + Math.sin(th) * RING * 0.92;
        x.font = "800 7.5px system-ui";
        const tw = x.measureText(d.l).width;
        if (Math.cos(th) > 0.35) lx = Math.min(lx, W - tw - 8);
        else if (Math.cos(th) < -0.35) lx = Math.max(lx, tw + 8);
        else lx = Math.max(tw / 2 + 8, Math.min(W - tw / 2 - 8, lx));
        x.fillStyle = lit ? "rgba(17,18,20,.95)" : "rgba(17,18,20,.38)";
        x.font = "800 7.5px system-ui";
        x.textAlign = Math.abs(Math.cos(th)) < 0.35 ? "center" : Math.cos(th) > 0 ? "left" : "right";
        x.fillText(d.l, lx, ly);
        if (lit) {
          x.strokeStyle = "rgba(245,189,37,.5)"; x.lineWidth = 1;
          x.beginPath();
          x.moveTo(CX + Math.cos(th) * (RING - 8), CY + Math.sin(th) * (RING - 8) * 0.92);
          x.lineTo(CX + Math.cos(th) * (RING - 16), CY + Math.sin(th) * (RING - 16) * 0.92);
          x.stroke();
        }
      }
      // stat neurons hold their sector (interface layer, doesn't ride the spin)
      st.anchors = [];
      for (const n of headliners) {
        const dim = DIMS.find((d) => d.l === n.dim); if (!dim) continue;
        const th = (dim.a * Math.PI) / 180;
        const bob = Math.sin(now / 1400 + dim.a) * 2.5;
        const px = CX + Math.cos(th) * R * 0.66, py = CY + Math.sin(th) * R * 0.62 + bob;
        const r = 8 + n.mag * 9;
        const leak = n.valence === "leak";
        const glow = x.createRadialGradient(px, py, r * 0.4, px, py, r * 2);
        glow.addColorStop(0, leak ? "rgba(245,189,37,.30)" : "rgba(46,125,91,.26)");
        glow.addColorStop(1, leak ? "rgba(245,189,37,0)" : "rgba(46,125,91,0)");
        x.fillStyle = glow; x.beginPath(); x.arc(px, py, r * 2, 0, 7); x.fill();
        const core = x.createLinearGradient(px, py - r, px, py + r);
        if (leak) { core.addColorStop(0, "#FBD96B"); core.addColorStop(1, "#EFB622"); }
        else { core.addColorStop(0, "#4E9E78"); core.addColorStop(1, "#2E7D5B"); }
        x.fillStyle = core; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
        x.fillStyle = "#FFFFFF"; x.textAlign = "center";
        x.font = `800 ${Math.max(8.5, r * 0.66)}px system-ui`;
        x.fillText(String(n.value), px, py + 0.5);
        if (n.goal) { // the contract ring
          x.strokeStyle = "rgba(143,107,0,.65)"; x.lineWidth = 1.2;
          x.beginPath(); x.arc(px, py, r + 4.5, 0, 7); x.stroke();
        }
        st.anchors.push({ n, px, py, r });
      }
      st.raf = requestAnimationFrame(frame);
    };
    st.raf = requestAnimationFrame(frame);

    const tap = (e) => {
      const rect = cv.getBoundingClientRect();
      const tx = e.clientX - rect.left, ty = e.clientY - rect.top;
      for (const a of st.anchors || [])
        if (Math.hypot(tx - a.px, ty - a.py) < a.r + 10) { onNeuron?.(a.n); return; }
      const RING = R + 30;
      for (const d of DIMS) {
        const th = (d.a * Math.PI) / 180;
        const lx = CX + Math.cos(th) * RING, ly = CY + Math.sin(th) * RING * 0.92;
        if (Math.hypot(tx - lx, ty - ly) < 26) { onDim?.(d.l); return; }
      }
    };
    cv.addEventListener("pointerdown", tap);

    return () => {
      stop = true;
      cancelAnimationFrame(st.raf);
      ro.disconnect();
      cv.removeEventListener("pointerdown", tap);
      host.removeChild(cv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(headliners), JSON.stringify(litDims), height, thinking]);

  return <div ref={hostRef} />;
}
