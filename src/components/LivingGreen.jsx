import { useEffect, useRef } from "react";
import * as THREE from "three";
import { contourSegments } from "../lib/green.js";
import { solvePutt } from "../lib/puttphys.js";

// The living green — the real surface as a lit relief model. Grains drift
// downhill like rainwater so the slopes explain themselves; the putt is a
// solved, rolling ball that dies into the cup. Drag orbits, pinch zooms,
// tap places the ball (or the pin, in pin mode).
const EX = 3.0;
function grainSprite() {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const x = c.getContext("2d");
  const g = x.createRadialGradient(16, 16, 2, 16, 16, 15);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.6, "rgba(255,255,255,.7)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.beginPath(); x.arc(16, 16, 15, 0, 7); x.fill();
  return new THREE.CanvasTexture(c);
}
 // vertical exaggeration

// bilinear sample of the green mask so the edge feathers instead of stair-stepping
function maskAtUV(grid, u, v) {
  const x = u * (grid.cols - 1), y = v * (grid.rows - 1);
  const c0 = Math.floor(x), r0 = Math.floor(y);
  const fx = x - c0, fy = y - r0;
  const m = (r, c) => (grid.onGreenCell(Math.min(grid.rows - 1, Math.max(0, r)), Math.min(grid.cols - 1, Math.max(0, c))) ? 1 : 0);
  return (m(r0, c0) * (1 - fx) + m(r0, c0 + 1) * fx) * (1 - fy)
       + (m(r0 + 1, c0) * (1 - fx) + m(r0 + 1, c0 + 1) * fx) * fy;
}

function bakeTexture(grid) {
  const W = 1024, H = Math.round((W * grid.rows) / grid.cols);
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  const img = ctx.createImageData(W, H);
  const L = { x: -0.5, y: -0.6, z: 0.62 }; // light from NW, above
  const Ln = Math.hypot(L.x, L.y, L.z);
  let hmin = Infinity, hmax = -Infinity;
  for (let r = 0; r < grid.rows; r++)
    for (let c = 0; c < grid.cols; c++) {
      const h = grid.heightAtCell(r, c);
      if (h != null && grid.onGreenCell(r, c)) { hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); }
    }
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const u = px / (W - 1), v = py / (H - 1);
      const i = (py * W + px) * 4;
      const mk = maskAtUV(grid, u, v);
      if (mk < 0.35) { img.data[i + 3] = 0; continue; }
      const e = 0.012;
      const hx = (grid.heightAtUV(Math.min(1, u + e), v) - grid.heightAtUV(Math.max(0, u - e), v)) / 100;
      const hy = (grid.heightAtUV(u, Math.min(1, v + e)) - grid.heightAtUV(u, Math.max(0, v - e)) ) / 100;
      // normal of the exaggerated surface
      const nx = -hx * EX * 9, ny = -hy * EX * 9, nz = 1;
      const nl = Math.hypot(nx, ny, nz);
      let lit = (nx * L.x + ny * L.y + nz * L.z) / (nl * Ln);
      lit = 0.42 + 0.62 * Math.max(0, lit);
      // living turf: deep green lows, sunlit crowns
      const hh = (grid.heightAtUV(u, v) - hmin) / Math.max(1, hmax - hmin);
      img.data[i] = Math.round((30 + 92 * hh) * lit);
      img.data[i + 1] = Math.round((102 + 74 * hh) * lit);
      img.data[i + 2] = Math.round((58 + 36 * hh) * lit);
      img.data[i + 3] = Math.round(255 * Math.min(1, (mk - 0.35) / 0.3));
    }
  }
  ctx.putImageData(img, 0, 0);
  // faint etched contours
  const interval = Math.max(3, Math.round((hmax - hmin) / 11));
  let li = 0;
  for (let Lv = hmin + interval; Lv < hmax; Lv += interval, li++) {
    const major = li % 3 === 2;
    ctx.strokeStyle = major ? "rgba(8,24,14,.45)" : "rgba(8,24,14,.3)";
    ctx.lineWidth = major ? 2.6 : 1.7;
    ctx.beginPath();
    for (const s of contourSegments(grid, Lv)) {
      ctx.moveTo(s.x1 * W, s.y1 * H);
      ctx.lineTo(s.x2 * W, s.y2 * H);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 4;
  return tex;
}

export default function LivingGreen({ grid, ball, pin, stimp, placing, onPlace, onSolve, fill, dims, pdims }) {
  const hostRef = useRef(null);
  const fillRef = useRef(fill);
  fillRef.current = fill;
  const world = useRef(null);   // three objects
  const stateRef = useRef({});  // mutable frame state

  // ---- build the world once per grid ----
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !grid) return;
    const spanX = grid.cellM.x * (grid.cols - 1);
    const spanY = grid.cellM.y * (grid.rows - 1);
    const hAt = (u, v) => ((grid.heightAtUV(Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v))) ?? 0) / 100) * EX;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 400);

    // surface
    const geo = new THREE.PlaneGeometry(spanX, spanY, grid.cols - 1, grid.rows - 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) + spanX / 2) / spanX;
      const v = 1 - (pos.getY(i) + spanY / 2) / spanY;
      pos.setZ(i, hAt(u, v));
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: bakeTexture(grid), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide,
    }));
    mesh.rotation.x = -Math.PI / 2; // y-up world; plane uv -> x,z
    scene.add(mesh);

    // soft ground shadow so the green floats like a model
    const shCv = document.createElement("canvas");
    shCv.width = shCv.height = 256;
    const shCtx = shCv.getContext("2d");
    const grd = shCtx.createRadialGradient(128, 128, 20, 128, 128, 128);
    grd.addColorStop(0, "rgba(20,30,22,0.38)");
    grd.addColorStop(1, "rgba(20,30,22,0)");
    shCtx.fillStyle = grd;
    shCtx.fillRect(0, 0, 256, 256);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(spanX * 1.15, spanY * 1.15),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shCv), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -1.1;
    scene.add(shadow);
    mesh.renderOrder = 1;

    const toWorld = (u, v, lift = 0) =>
      new THREE.Vector3((u - 0.5) * spanX, hAt(u, v) + lift, (v - 0.5) * spanY);

    // the rain: grains drifting downhill
    const N = 380;
    const pGeo = new THREE.BufferGeometry();
    const pArr = new Float32Array(N * 3);
    const puv = [];
    for (let i = 0; i < N; i++) puv.push({ u: Math.random(), v: Math.random(), life: Math.random() * 200 });
    pGeo.setAttribute("position", new THREE.BufferAttribute(pArr, 3));
    const grains = new THREE.Points(pGeo, new THREE.PointsMaterial({
      color: 0x2E5A68, size: 0.34, map: grainSprite(), transparent: true, opacity: 0.55, depthWrite: false, alphaTest: 0.08,
    }));
    grains.renderOrder = 3;
    scene.add(grains);

    // cup + flag
    const cupGroup = new THREE.Group();
    const cupDisc = new THREE.Mesh(new THREE.CircleGeometry(0.11, 24),
      new THREE.MeshBasicMaterial({ color: 0x14100b }));
    cupDisc.rotation.x = -Math.PI / 2;
    cupGroup.add(cupDisc);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.1, 8),
      new THREE.MeshBasicMaterial({ color: 0x221D13 }));
    stick.position.y = 1.05;
    cupGroup.add(stick);
    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4),
      new THREE.MeshBasicMaterial({ color: 0xF5BD25 }));
    flag.rotation.z = -Math.PI / 2;
    flag.position.set(0.22, 1.85, 0);
    cupGroup.add(flag);
    scene.add(cupGroup);

    // the ball + its solved path
    const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.075, 18, 14),
      new THREE.MeshBasicMaterial({ color: 0xffffff }));
    scene.add(ballMesh);
    const trail = new THREE.Line(new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xF5BD25, transparent: true, opacity: 0.9 }));
    trail.renderOrder = 2;
    scene.add(trail);

    const st = stateRef.current;
    Object.assign(st, { az: 0, pol: 0.14, dist: Math.max(spanX, spanY) * 1.18, target: new THREE.Vector3(0, 0, 0),
      solved: null, t0: performance.now(), grid, spanX, spanY, toWorld, hAt });
    world.current = { renderer, scene, cam, mesh, grains, puv, pArr, pGeo, cupGroup, ballMesh, trail, host };

    // controls: drag orbits, pinch zooms, tap places
    const ptrs = new Map();
    let moved = false, lastPinch = 0;
    const onDown = (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = false; host.setPointerCapture?.(e.pointerId); };
    const onMove = (e) => {
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      if (ptrs.size === 1) {
        st.az -= dx * 0.006;
        st.pol = Math.min(1.25, Math.max(0.1, st.pol + dy * 0.005));
      } else if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (lastPinch) st.dist = Math.min(st.dist * (lastPinch / d), Math.max(spanX, spanY) * 2.2);
        st.dist = Math.max(st.dist, 6);
        lastPinch = d;
      }
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const onUp = (e) => {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) lastPinch = 0;
      if (!moved) {
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1);
        const ray = new THREE.Raycaster();
        ray.setFromCamera(ndc, cam);
        const hit = ray.intersectObject(mesh)[0];
        if (hit?.uv) onPlace?.({ u: hit.uv.x, v: 1 - hit.uv.y });
      }
    };
    host.addEventListener("pointerdown", onDown);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerup", onUp);
    host.addEventListener("pointercancel", onUp);

    const size = () => {
      const w = host.clientWidth || 340;
      const h = fillRef.current ? (host.clientHeight || Math.round(w * 0.82)) : Math.round(w * 0.82);
      renderer.setSize(w, h);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(host);

    let stop = false;
    const frame = (now) => {
      if (stop) return;
      // camera
      cam.position.set(
        st.target.x + st.dist * Math.sin(st.pol) * Math.sin(st.az),
        st.target.y + st.dist * Math.cos(st.pol),
        st.target.z + st.dist * Math.sin(st.pol) * Math.cos(st.az));
      cam.lookAt(st.target);
      // grains drift downhill
      for (let i = 0; i < N; i++) {
        const g = puv[i];
        const e = 0.008;
        const gx = (grid.heightAtUV(Math.min(1, g.u + e), g.v) - grid.heightAtUV(Math.max(0, g.u - e), g.v));
        const gy = (grid.heightAtUV(g.u, Math.min(1, g.v + e)) - grid.heightAtUV(g.u, Math.max(0, g.v - e)));
        const mag = Math.hypot(gx, gy);
        const drift = 0.0011 * ((st.stimp || 10) / 10);
        if (mag > 0.06) { g.u -= (gx / mag) * drift; g.v -= (gy / mag) * drift; }
        g.life--;
        const r = Math.round(g.v * (grid.rows - 1)), c = Math.round(g.u * (grid.cols - 1));
        if (g.life < 0 || g.u < 0 || g.u > 1 || g.v < 0 || g.v > 1 || !grid.onGreenCell(r, c)) {
          // most rain falls along your putt, so the flow you see is the read
          const bu = st.ballUV, pu = st.pinUV;
          if (bu && pu && Math.random() < 0.65) {
            const t2 = Math.random(), du = pu.u - bu.u, dv = pu.v - bu.v;
            const Lx = Math.hypot(du, dv) || 1;
            const off = (Math.random() - 0.5) * 0.16;
            g.u = bu.u + du * t2 + (-dv / Lx) * off;
            g.v = bu.v + dv * t2 + (du / Lx) * off;
          } else { g.u = Math.random(); g.v = Math.random(); }
          g.life = 120 + Math.random() * 180;
        }
        const w = toWorld(g.u, g.v, 0.045);
        pArr[i * 3] = w.x; pArr[i * 3 + 1] = w.y; pArr[i * 3 + 2] = w.z;
      }
      pGeo.attributes.position.needsUpdate = true;
      // the rolling putt, on loop
      const s = st.solved;
      if (s && s.points.length > 1) {
        const loop = s.duration + 1.6;
        const t = ((now - st.t0) / 1000) % loop;
        let w;
        if (t >= s.duration) {
          w = s.holed ? null : toWorld(s.points[s.points.length - 1].u, s.points[s.points.length - 1].v, 0.075);
        } else {
          let i = s.points.findIndex((p) => p.t >= t);
          if (i < 1) i = 1;
          const a = s.points[i - 1], b = s.points[i];
          const f = (t - a.t) / Math.max(0.001, b.t - a.t);
          const u = a.u + (b.u - a.u) * f, v = a.v + (b.v - a.v) * f;
          w = toWorld(u, v, 0.075);
        }
        if (w) { ballMesh.visible = true; ballMesh.position.copy(w); }
        else ballMesh.visible = false; // in the cup
      }
      renderer.render(scene, cam);
      st.raf = requestAnimationFrame(frame);
    };
    st.raf = requestAnimationFrame(frame);

    return () => {
      stop = true;
      cancelAnimationFrame(st.raf);
      ro.disconnect();
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointercancel", onUp);
      renderer.dispose();
      geo.dispose();
      mesh.material.map?.dispose();
      host.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid]);

  // ---- the green's shape: fairway-entry arrow + widest cross-section ----
  useEffect(() => {
    const w = world.current, st = stateRef.current;
    if (!w || !dims) return;
    const g = new THREE.Group();
    // a measurement, not just a line: draped rule + end ticks + a number chip
    const mkChip = (text) => {
      const c = document.createElement("canvas");
      c.width = 256; c.height = 112;
      const x = c.getContext("2d");
      x.fillStyle = "rgba(255,253,246,.96)";
      x.strokeStyle = "#E7CD86"; x.lineWidth = 5;
      x.beginPath(); x.roundRect(10, 14, 236, 84, 26); x.fill(); x.stroke();
      x.fillStyle = "#221D13"; x.font = "700 48px system-ui, sans-serif";
      x.textAlign = "center"; x.textBaseline = "middle";
      x.fillText(text, 128, 58);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
      sp.scale.set(2.5, 1.1, 1);
      sp.renderOrder = 6;
      return sp;
    };
    const mkDim = (uvA, uvB, label) => {
      const pts = [];
      for (let i = 0; i <= 24; i++) {
        const u = uvA.u + (uvB.u - uvA.u) * (i / 24);
        const v = uvA.v + (uvB.v - uvA.v) * (i / 24);
        pts.push(st.toWorld(u, v, 0.06));
      }
      const mat = new THREE.LineBasicMaterial({ color: 0x221D13, transparent: true, opacity: 0.6 });
      g.add(Object.assign(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat), { renderOrder: 3 }));
      const A = pts[0], B = pts[pts.length - 1];
      const dir = B.clone().sub(A).setY(0).normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.6);
      for (const E of [A, B]) {
        const t1 = E.clone().add(perp), t2 = E.clone().sub(perp);
        g.add(Object.assign(new THREE.Line(new THREE.BufferGeometry().setFromPoints([t1, t2]), mat.clone()), { renderOrder: 3 }));
      }
      const chip = mkChip(label);
      chip.position.copy(A.clone().lerp(B, 0.16).add(new THREE.Vector3(0, 1.1, 0)));
      g.add(chip);
    };
    mkDim(dims.lineA, dims.lineB, `${dims.widthYds} yd`);   // widest cross-section
    mkDim(dims.depthA, dims.depthB, `${dims.depthYds} yd`); // depth through the widest point
    // the flag's own line: gold, front edge -> back edge through the pin
    if (pdims) {
      const gp = [];
      for (let i = 0; i <= 24; i++) {
        const u = pdims.frontUV.u + (pdims.backUV.u - pdims.frontUV.u) * (i / 24);
        const v = pdims.frontUV.v + (pdims.backUV.v - pdims.frontUV.v) * (i / 24);
        gp.push(st.toWorld(u, v, 0.07));
      }
      const gl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(gp),
        new THREE.LineBasicMaterial({ color: 0xF5BD25, transparent: true, opacity: 0.85 }));
      gl.renderOrder = 4;
      g.add(gl);
      const cOn = mkChip(`${pdims.onYds} on`);
      cOn.position.copy(gp[0].clone().lerp(gp[gp.length - 1], 0.18).add(new THREE.Vector3(0, 1.1, 0)));
      g.add(cOn);
      const cBk = mkChip(`${pdims.behindYds} back`);
      cBk.position.copy(gp[0].clone().lerp(gp[gp.length - 1], 0.85).add(new THREE.Vector3(0, 1.1, 0)));
      g.add(cBk);
    }
    // the walk-in: a gold arrow just off the front edge, pointing into the green
    const dirW = new THREE.Vector3(Math.sin(dims.approachRad), 0, -Math.cos(dims.approachRad));
    const arrow = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.75, 10), new THREE.MeshBasicMaterial({ color: 0xF5BD25 }));
    cone.position.y = 0.55;
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.0, 8), new THREE.MeshBasicMaterial({ color: 0xF5BD25 }));
    tail.position.y = -0.35;
    arrow.add(cone); arrow.add(tail);
    arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirW);
    arrow.position.copy(st.toWorld(
      Math.min(1.08, Math.max(-0.08, dims.entryUV.u)),
      Math.min(1.08, Math.max(-0.08, dims.entryUV.v)), 0.35));
    g.add(arrow);
    w.scene.add(g);
    return () => {
      w.scene.remove(g);
      g.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    };
  }, [dims, pdims, grid]);

  // ---- react to ball / pin / stimp: re-solve the putt ----
  useEffect(() => {
    const w = world.current, st = stateRef.current;
    if (!w || !grid || !pin) return;
    const pinW = st.toWorld(pin.u, pin.v, 0.005);
    w.cupGroup.position.copy(pinW);
    if (!ball) return;
    st.ballUV = ball; st.pinUV = pin; st.stimp = stimp;
    const solved = solvePutt(grid, ball, pin, stimp);
    st.solved = solved;
    st.t0 = performance.now();
    onSolve?.(solved);
    if (solved) {
      const pts = solved.points.map((p) => st.toWorld(p.u, p.v, 0.05));
      w.trail.geometry.dispose();
      w.trail.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    }
  }, [grid, ball, pin, stimp, onSolve]);

  return <div ref={hostRef} className="lg-host" style={{ touchAction: "none" }} />;
}
