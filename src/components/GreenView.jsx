import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { greenGrid, greenDims, pinDims, pinZoneUV } from "../lib/green.js";
import { yardsBetween } from "../lib/geo.js";
import BookGreen from "./BookGreen.jsx";

// The living green (3D, lazy-loaded) with the flat book view as fallback
// for devices without WebGL.
const LivingGreen = lazy(() => import("./LivingGreen.jsx"));

const hasWebGL = (() => {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
})();

export default function GreenView({ data, position, pinPos, holeNumber, approachDeg, onRead, voicePin }) {
  const grid = useMemo(() => greenGrid(data), [data]);
  const [ball, setBall] = useState(null);
  const [pin, setPin] = useState(null);
  const [placing, setPlacing] = useState("ball");
  const [solved, setSolved] = useState(null);
  const [fs, setFs] = useState(false);

  const dims = useMemo(() => greenDims(grid, approachDeg), [grid, approachDeg]);
  const pd = useMemo(() => (pin ? pinDims(grid, approachDeg, pin) : null), [grid, approachDeg, pin]);
  // live distance from where you stand to the middle pulse — the same
  // middle the beacons show, pulled through to a number
  const midYds = useMemo(() => {
    if (!position || !dims?.centerUV || !grid?.toLngLat) return null;
    const ll = grid.toLngLat(dims.centerUV.u, dims.centerUV.v);
    if (!ll) return null;
    const y = yardsBetween(position, ll);
    return y != null && y < 300 ? Math.round(y) : null;
  }, [position, dims, grid]);

  useEffect(() => {
    if (!grid || pin) return;
    let u = 0.5, v = 0.5;
    if (pinPos) {
      const [depth, side] = String(pinPos).split("-");
      v = depth === "front" ? 0.72 : depth === "back" ? 0.28 : 0.5;
      u = side === "left" ? 0.3 : side === "right" ? 0.7 : 0.5;
    }
    setPin({ u, v });
  }, [grid, pinPos, pin]);

  // a spoken "pin is back left" overrides whatever the flag was doing
  useEffect(() => {
    if (!voicePin || !grid) return;
    const uv = pinZoneUV(grid, approachDeg, voicePin);
    if (uv) setPin(uv);
  }, [voicePin, grid, approachDeg]);
  useEffect(() => {
    if (!grid || !position || ball) return;
    const uv = grid.toUV(position.latitude, position.longitude);
    if (uv && uv.u >= -0.1 && uv.u <= 1.1 && uv.v >= -0.1 && uv.v <= 1.1)
      setBall({ u: Math.min(1, Math.max(0, uv.u)), v: Math.min(1, Math.max(0, uv.v)) });
  }, [grid, position, ball]);

  const onPlace = useCallback((uv) => {
    if (placing === "pin") { setPin(uv); setPlacing("ball"); }
    else setBall(uv);
  }, [placing]);
  const onSolve = useCallback((s) => {
    setSolved(s);
    if (s && grid && ball && pin)
      onRead?.({ holed: s.holed, breakFt: s.breakFt, aimOffDeg: Math.round(s.aimOffDeg || 0),
                 distFt: Math.round(ftBetween(grid, ball, pin)) });
  }, [grid, ball, pin, onRead]);

  if (!grid) return <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>No lidar for this green yet.</p></div>;
  if (!hasWebGL) return <BookGreen data={data} position={position} pinPos={pinPos} holeNumber={holeNumber} />;

  const distFt = solved ? Math.round(ftBetween(grid, ball, pin) * 10) / 10 : null;

  return (
    <div className={fs ? "greenfs" : "greenwrap"}>
      {fs && <button className="gfs-x gfs-close" onClick={() => setFs(false)}>✕ Close</button>}
      {fs && (
        <button className="gfs-x gfs-pin" onClick={() => setPlacing(placing === "pin" ? "ball" : "pin")}>
          {placing === "pin" ? "Tap the green to set the pin" : "Move pin"}
        </button>
      )}
      <div className="greenread">
        {solved ? (
          <>
            <b>{distFt} ft</b>
            <span>{solved.breakFt >= 0.3 ? `${solved.breakFt} ft of break` : "dead straight"}</span>
            <span>{solved.aimOffDeg > 1 ? "aim left edge+" : solved.aimOffDeg < -1 ? "aim right edge+" : "aim at it"}</span>
            {!solved.holed && <span>brutal one — lag it</span>}
            {pd && <span>{pd.onYds} on · {pd.behindYds} behind the flag</span>}
            {midYds != null && <span><b>{midYds}</b> to middle</span>}
          </>
        ) : (
          <span>
            {midYds != null ? `${midYds} yds to the middle · ` : ""}
            {dims ? `${dims.depthYds} yd deep · ${dims.widthYds} yd at the widest` : ""}
            {pd ? ` · flag: ${pd.onYds} on, ${pd.behindYds} behind, ${pd.acrossYds} across` : ""}
            {dims || pd ? " — tap to drop your ball" : "Tap the green to drop your ball."}
          </span>
        )}
      </div>
      <div className="lg-wrap">
        {!fs && <button className="gfs-x lg-expand" aria-label="Full screen" onClick={() => setFs(true)}>⤢</button>}
      <Suspense fallback={<div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 700 }}>Building the green…</p></div>}>
        <LivingGreen grid={grid} ball={ball} pin={pin} stimp={10} placing={placing} onPlace={onPlace} onSolve={onSolve} fill={fs} dims={dims} pdims={pd} />
      </Suspense>
      </div>
      <div className="greenlegend">
        <button className="honorbtn" style={{ marginLeft: "auto", padding: "4px 10px", fontSize: 11 }}
          onClick={() => setPlacing(placing === "pin" ? "ball" : "pin")}>
          {placing === "pin" ? "Tap to set the pin" : "Move pin"}
        </button>
      </div>
      <div className="attr">Hole {holeNumber} green · drag to orbit · pinch to zoom · Data by GolfKit · lidar: USGS 3DEP</div>
    </div>
  );
}

function ftBetween(grid, a, b) {
  if (!a || !b) return 0;
  const sx = grid.cellM.x * (grid.cols - 1), sy = grid.cellM.y * (grid.rows - 1);
  return Math.hypot((a.u - b.u) * sx, (a.v - b.v) * sy) * 3.28084;
}
