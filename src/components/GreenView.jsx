import { useEffect, useMemo, useRef, useState } from "react";
import { greenGrid, readPutt } from "../lib/green.js";

// The green, read. Canvas heatmap from the lidar grid — red rises, blue
// falls, calm green is flat (relative to the cup) — and an animated line
// flowing ball -> hole, bent by the cross-slope. All local math.
export default function GreenView({ data, position, pinPos, holeNumber }) {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);
  const [ball, setBall] = useState(null);   // {u,v} grid fractions
  const [pin, setPin] = useState(null);
  const [placing, setPlacing] = useState("ball"); // next tap sets…
  const grid = useMemo(() => greenGrid(data), [data]);

  // Defaults: pin from the shared 3x3 call (or center), ball from GPS.
  useEffect(() => {
    if (!grid || pin) return;
    let u = 0.5, v = 0.5;
    if (pinPos) {
      const [depth, side] = String(pinPos).split("-");
      // rows run nw->sw (top of grid = back of green on most holes; depth is
      // relative to the fairway, so front = nearer row max v)
      v = depth === "front" ? 0.72 : depth === "back" ? 0.28 : 0.5;
      u = side === "left" ? 0.3 : side === "right" ? 0.7 : 0.5;
    }
    setPin({ u, v });
  }, [grid, pinPos, pin]);
  useEffect(() => {
    if (!grid || !position) return;
    const uv = grid.toUV(position.latitude, position.longitude);
    if (uv && uv.u >= -0.1 && uv.u <= 1.1 && uv.v >= -0.1 && uv.v <= 1.1)
      setBall((b) => b || { u: Math.min(1, Math.max(0, uv.u)), v: Math.min(1, Math.max(0, uv.v)) });
  }, [grid, position]);

  const read = useMemo(() => {
    if (!grid || !ball || !pin) return null;
    return readPutt(grid, grid.toLngLat(ball.u, ball.v), grid.toLngLat(pin.u, pin.v));
  }, [grid, ball, pin]);

  // ---- draw ----
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !grid) return;
    const W = 680, H = Math.round((W * grid.rows) / grid.cols);
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");

    // heat layer: relative to the cup's height
    const pinH = pin ? grid.heightAtUV(pin.u, pin.v) : null;
    const cellW = W / grid.cols, cellH = H / grid.rows;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        if (!grid.onGreenCell(r, c)) continue;
        const h = grid.heightAtCell(r, c);
        if (h == null) continue;
        const d = pinH != null ? (h - pinH) / 100 : 0; // metres above cup
        let fill;
        if (d > 0.055) fill = `rgba(194,45,59,${Math.min(0.55, 0.16 + d * 0.9)})`;        // rises
        else if (d < -0.055) fill = `rgba(58,112,210,${Math.min(0.55, 0.16 + -d * 0.9)})`; // falls
        else fill = "rgba(98,160,110,0.34)";                                                // flat
        ctx.fillStyle = "#DFEDE2";
        ctx.fillRect(c * cellW, r * cellH, cellW + 0.5, cellH + 0.5);
        ctx.fillStyle = fill;
        ctx.fillRect(c * cellW, r * cellH, cellW + 0.5, cellH + 0.5);
      }
    }

    let stop = false;
    const drawLine = (phase) => {
      if (stop) return;
      ctx.clearRect(0, 0, W, H);
      // repaint heat (cheap at this size)
      for (let r = 0; r < grid.rows; r++) {
        for (let c = 0; c < grid.cols; c++) {
          if (!grid.onGreenCell(r, c)) continue;
          const h = grid.heightAtCell(r, c);
          if (h == null) continue;
          const d = pinH != null ? (h - pinH) / 100 : 0;
          let fill;
          if (d > 0.055) fill = `rgba(194,45,59,${Math.min(0.55, 0.16 + d * 0.9)})`;
          else if (d < -0.055) fill = `rgba(58,112,210,${Math.min(0.55, 0.16 + -d * 0.9)})`;
          else fill = "rgba(98,160,110,0.34)";
          ctx.fillStyle = "#DFEDE2";
          ctx.fillRect(c * cellW, r * cellH, cellW + 0.5, cellH + 0.5);
          ctx.fillStyle = fill;
          ctx.fillRect(c * cellW, r * cellH, cellW + 0.5, cellH + 0.5);
        }
      }
      if (read && ball && pin) {
        // the flowing read line
        ctx.save();
        ctx.lineWidth = 3.4;
        ctx.lineCap = "round";
        ctx.setLineDash([9, 8]);
        ctx.lineDashOffset = -phase * 0.045;
        ctx.strokeStyle = "rgba(255,255,255,.95)";
        ctx.shadowColor = "rgba(0,0,0,.35)";
        ctx.shadowBlur = 4;
        ctx.beginPath();
        read.points.forEach((p, i) => {
          const x = p.u * W, y = p.v * H;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }
      if (ball) {
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = "rgba(34,29,19,.5)";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(ball.u * W, ball.v * H, 8, 0, 7); ctx.fill(); ctx.stroke();
      }
      if (pin) {
        ctx.strokeStyle = "#221D13"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(pin.u * W, pin.v * H); ctx.lineTo(pin.u * W, pin.v * H - 26); ctx.stroke();
        ctx.fillStyle = "#F5BD25";
        ctx.beginPath(); ctx.moveTo(pin.u * W, pin.v * H - 26); ctx.lineTo(pin.u * W + 15, pin.v * H - 20); ctx.lineTo(pin.u * W, pin.v * H - 14); ctx.fill();
        ctx.fillStyle = "#221D13";
        ctx.beginPath(); ctx.arc(pin.u * W, pin.v * H, 4.4, 0, 7); ctx.fill();
      }
      rafRef.current = requestAnimationFrame(drawLine);
    };
    rafRef.current = requestAnimationFrame(drawLine);
    return () => { stop = true; cancelAnimationFrame(rafRef.current); };
  }, [grid, ball, pin, read]);

  const tap = (e) => {
    const cv = canvasRef.current;
    if (!cv || !grid) return;
    const rect = cv.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    if (placing === "pin") { setPin({ u, v }); setPlacing("ball"); }
    else setBall({ u, v });
  };

  if (!grid) return <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>No lidar for this green yet.</p></div>;

  return (
    <div className="greenwrap">
      {read && (
        <div className="greenread">
          <b>{read.distanceFt} ft</b>
          <span>{read.slope === "flat" ? "level" : `${read.slope} ${Math.abs(read.elevationChangeFt)} ft`}</span>
          <span>{read.breaks === "straight" ? "dead straight" : `breaks ${read.breaks}`}</span>
          {grid.slopeSummary?.tierLikely && <span>tiered green</span>}
        </div>
      )}
      <canvas ref={canvasRef} className="greencanvas" onClick={tap} />
      <div className="greenlegend">
        <span><i style={{ background: "rgba(194,45,59,.6)" }} /> rises</span>
        <span><i style={{ background: "rgba(98,160,110,.5)" }} /> flat</span>
        <span><i style={{ background: "rgba(58,112,210,.6)" }} /> falls</span>
        <button className={`honorbtn${placing === "pin" ? "" : ""}`} style={{ marginLeft: "auto", padding: "4px 10px", fontSize: 11 }}
          onClick={() => setPlacing(placing === "pin" ? "ball" : "pin")}>
          {placing === "pin" ? "Tap the green to set the pin" : "Move pin"}
        </button>
      </div>
      <div className="attr">Hole {holeNumber} green · tap to place your ball · Data by GolfKit · lidar: USGS 3DEP</div>
    </div>
  );
}
