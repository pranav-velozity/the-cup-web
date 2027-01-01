import { useMemo, useRef, useState } from "react";
import { yardsBetween, bearingBetween, fitPixelToGeo, playsLike, windForHole, riseToGreen } from "../lib/geo.js";

const PIN_POSITIONS = [
  ["back-left", "back-center", "back-right"],
  ["middle-left", "middle-center", "middle-right"],
  ["front-left", "front-center", "front-right"],
];
const posLabel = (p) => (p || "").replace("-", " ");

// The on-course viewport — a hole's real satellite (overlays baked in by the
// pack) in a gently tilted scene, numbers on a left rail, every tap answered
// with a distance. All math is local; GPS optional (falls back to the tee).
export default function CourseView({ hole, wind, pin, onMarkPin, position, markerName, gpsState, compact, onHazTap }) {
  const [tag, setTag] = useState(null);         // { x, y, yds } tap answer
  const [fs, setFs] = useState(false);
  const [gridOpen, setGridOpen] = useState(false);
  const imgRef = useRef(null);
  const tagTimer = useRef(null);

  const map = hole?.map;
  const img = map?.image;
  const green = map?.points?.green || hole?.geometry?.green || null;
  const teePt = map?.points?.tee || hole?.geometry?.tee || null;

  const fit = useMemo(() => {
    if (!map?.points) return null;
    const anchors = [map.points.tee, map.points.green?.front, map.points.green?.center, map.points.green?.back].filter(Boolean);
    return fitPixelToGeo(anchors);
  }, [map]);

  const me = position || teePt || null;   // GPS, else the tee
  const usingTee = !position;

  // Follow-me: with a live fix, zoom the scene to your ball -> the green.
  const zoom = useMemo(() => {
    if (!position || !fit || !img || !green?.center) return null;
    const ball = fit.toPixel(position.latitude, position.longitude);
    if (!ball) return null;
    const W = img.width || 640, H = img.height || 640;
    if (ball.x < -W * 0.2 || ball.x > W * 1.2 || ball.y < -H * 0.2 || ball.y > H * 1.2) return null; // not on this hole
    const pts = [ball, map?.points?.green?.front, map?.points?.green?.center, map?.points?.green?.back].filter(Boolean);
    const pad = 70;
    const x0 = Math.max(0, Math.min(...pts.map((p) => p.x)) - pad);
    const y0 = Math.max(0, Math.min(...pts.map((p) => p.y)) - pad);
    const x1 = Math.min(W, Math.max(...pts.map((p) => p.x)) + pad);
    const y1 = Math.min(H, Math.max(...pts.map((p) => p.y)) + pad);
    const s = Math.min(W / (x1 - x0), H / (y1 - y0), 2.0);
    if (s <= 1.08) return null; // barely zoomed — keep the whole hole
    return { s, x0pct: (x0 / W) * 100, y0pct: (y0 / H) * 100,
      ball: { left: (ball.x / W) * 100, top: (ball.y / H) * 100 } };
  }, [position, fit, img, green, map]);
  const w = windForHole(wind, hole?.number);

  const dist = (target) => {
    const y = yardsBetween(me, target);
    return y == null ? null : Math.round(y);
  };
  const dC = green?.center ? dist(green.center) : null;
  const dF = green?.front ? dist(green.front) : null;
  const dB = green?.back ? dist(green.back) : null;
  const shotBearing = me && green?.center ? bearingBetween(me, green.center) : null;
  const riseFt = riseToGreen(hole, me);
  const plays = dC != null && (w || riseFt != null)
    ? playsLike(dC, w?.speedMph, w?.fromDeg, shotBearing, riseFt) : null;

  const tap = (e) => {
    if (!fit || !imgRef.current || !me) return;
    const r = imgRef.current.getBoundingClientRect();
    const relX = (e.clientX - r.left) / r.width;
    const relY = (e.clientY - r.top) / r.height;
    const px = relX * (img?.width || 640);
    const py = relY * (img?.height || 640);
    const geo = fit.toGeo(px, py);
    const y = Math.round(yardsBetween(me, geo) || 0);
    setTag({ left: relX * 100, top: relY * 100, yds: y });
    const remaining = green?.center ? Math.round(yardsBetween(geo, green.center) || 0) : null;
    onHazTap?.({ carryYds: y, remainingYds: remaining });
    clearTimeout(tagTimer.current);
    tagTimer.current = setTimeout(() => setTag(null), 2600);
  };

  // Pin dot: anchor on the green's F/C/B pixel points, nudged left/right.
  const pinDot = useMemo(() => {
    if (!pin || !map?.points?.green || !img) return null;
    const g = map.points.green;
    const [depth, side] = pin.split("-");
    const base = depth === "front" ? g.front : depth === "back" ? g.back : g.center;
    if (!base) return null;
    const shift = side === "left" ? -14 : side === "right" ? 14 : 0;
    return { left: ((base.x + shift) / (img.width || 640)) * 100, top: (base.y / (img.height || 640)) * 100 };
  }, [pin, map, img]);

  if (!img) return (
    <div className="viewport vp-empty">
      <p className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>No satellite for this hole — numbers still work from the card.</p>
    </div>
  );

  return (
    <div className={fs ? "greenfs coursefs" : "vp-wrap"}>
      {fs && <button className="gfs-x" onClick={() => setFs(false)}>✕</button>}
      {!fs && !compact && (
        <button className="gfs-x vp-expand" aria-label="Full screen" onClick={() => setFs(true)}>⤢</button>
      )}
      <div className={`viewport${compact ? " compact" : ""}`}>
        <div className="vp-scene">
          <div className="vp-zoom" style={zoom ? { transform: `scale(${zoom.s}) translate(-${zoom.x0pct}%, -${zoom.y0pct}%)` } : undefined}>
            <img ref={imgRef} className="vp-sat" alt={`Hole ${hole.number} satellite`}
              src={`data:${img.mimeType};base64,${img.data}`} onClick={tap} />
            {zoom && <span className="vp-ball" style={{ left: `${zoom.ball.left}%`, top: `${zoom.ball.top}%` }} />}
            {pinDot && <span className="vp-pin" style={{ left: `${pinDot.left}%`, top: `${pinDot.top}%` }} title={`Pin ${posLabel(pin)}`} />}
            {tag && (
              <span className="haztag" style={{ left: `${tag.left}%`, top: `${tag.top}%` }}>
                {tag.yds} yds{usingTee ? " from tee" : ""}
              </span>
            )}
          </div>
        </div>

        {gpsState !== "off" && (
          <div className={`gpschip ${gpsState || (position ? "live" : "waiting")}`}>
            {position ? <><i />GPS</> : gpsState === "blocked" ? "location off"
              : gpsState === "far" ? "off course" : "finding you…"}
          </div>
        )}

        <div className="vp-rail">
          <div className="bigyd">{dC ?? hole.yards}<span>{dC != null ? (usingTee ? " FROM TEE" : " CENTER") : " BOOK"}</span></div>
          {dB != null && <div className="railrow"><b>{dB}</b><span>BACK</span></div>}
          {dF != null && <div className="railrow"><b>{dF}</b><span>FRONT</span></div>}
          {plays && plays.yards !== dC && (
            <div className="railrow plays"><b>{plays.yards}{plays.head > 0 ? "▲" : plays.head < 0 ? "▼" : ""}</b><span>PLAYS{plays.slopeYds ? (plays.slopeYds > 0 ? ` · ↗ +${plays.slopeYds}` : ` · ↘ ${plays.slopeYds}`) : ""}</span></div>
          )}
          {w && (
            <div className="windchip">
              <span className="windarr" style={w.fromDeg != null ? { transform: `rotate(${(w.fromDeg + 180) % 360}deg)` } : {}}>↑</span>
              {w.speedMph} mph
            </div>
          )}
        </div>

        <button className="vp-pinbtn" onClick={() => setGridOpen((v) => !v)}>
          {pin ? `Pin · ${posLabel(pin)}` : "Mark pin"}
        </button>
        <div className="vphint">{gpsState === "off" ? "Distances from the tee"
          : gpsState === "far" ? "You're not at the course — distances from the tee"
          : gpsState === "blocked"
          ? "Location is blocked — allow it for cAddi in your phone Settings for live numbers"
          : usingTee ? "Distances from the tee — finding your position…" : "Touch the course — everything answers"}</div>
      </div>
      <div className="attr">© Mapbox © OpenStreetMap · Weather data by Open-Meteo.com</div>

      {gridOpen && (
        <div className="pingrid">
          {PIN_POSITIONS.map((row) => (
            <div key={row[0]} className="pingrid-row">
              {row.map((p) => (
                <button key={p} className={`pincell${pin === p ? " on" : ""}`}
                  onClick={() => { onMarkPin?.(p); setGridOpen(false); }}>
                  {posLabel(p)}
                </button>
              ))}
            </div>
          ))}
          {markerName && <div className="help" style={{ textAlign: "center", marginTop: 4 }}>Shared with everyone on this course today.</div>}
        </div>
      )}
    </div>
  );
}
