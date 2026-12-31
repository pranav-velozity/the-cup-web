import { useMemo, useRef, useState } from "react";
import { yardsBetween, bearingBetween, fitPixelToGeo, playsLike, windForHole } from "../lib/geo.js";

const PIN_POSITIONS = [
  ["back-left", "back-center", "back-right"],
  ["middle-left", "middle-center", "middle-right"],
  ["front-left", "front-center", "front-right"],
];
const posLabel = (p) => (p || "").replace("-", " ");

// The on-course viewport — a hole's real satellite (overlays baked in by the
// pack) in a gently tilted scene, numbers on a left rail, every tap answered
// with a distance. All math is local; GPS optional (falls back to the tee).
export default function CourseView({ hole, wind, pin, onMarkPin, position, markerName }) {
  const [tag, setTag] = useState(null);         // { x, y, yds } tap answer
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
  const w = windForHole(wind, hole?.number);

  const dist = (target) => {
    const y = yardsBetween(me, target);
    return y == null ? null : Math.round(y);
  };
  const dC = green?.center ? dist(green.center) : null;
  const dF = green?.front ? dist(green.front) : null;
  const dB = green?.back ? dist(green.back) : null;
  const shotBearing = me && green?.center ? bearingBetween(me, green.center) : null;
  const plays = dC != null && w ? playsLike(dC, w.speedMph, w.fromDeg, shotBearing) : null;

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
    <>
      <div className="viewport">
        <div className="vp-scene">
          <img ref={imgRef} className="vp-sat" alt={`Hole ${hole.number} satellite`}
            src={`data:${img.mimeType};base64,${img.data}`} onClick={tap} />
          {pinDot && <span className="vp-pin" style={{ left: `${pinDot.left}%`, top: `${pinDot.top}%` }} title={`Pin ${posLabel(pin)}`} />}
          {tag && (
            <span className="haztag" style={{ left: `${tag.left}%`, top: `${tag.top}%` }}>
              {tag.yds} yds{usingTee ? " from tee" : ""}
            </span>
          )}
        </div>

        <div className="vp-rail">
          <div className="bigyd">{dC ?? hole.yards}<span>{dC != null ? (usingTee ? " FROM TEE" : " CENTER") : " BOOK"}</span></div>
          {dB != null && <div className="railrow"><b>{dB}</b><span>BACK</span></div>}
          {dF != null && <div className="railrow"><b>{dF}</b><span>FRONT</span></div>}
          {plays && plays.yards !== dC && (
            <div className="railrow plays"><b>{plays.yards}{plays.head > 0 ? "▲" : "▼"}</b><span>PLAYS</span></div>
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
        <div className="vphint">{usingTee ? "Distances from the tee — allow location for live numbers" : "Touch the course — everything answers"}</div>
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
    </>
  );
}
