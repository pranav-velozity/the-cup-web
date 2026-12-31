import { useEffect, useRef, useState } from "react";
import { Wordmark } from "../components.jsx";

// cAdd-i splash — the brand scene from the v15 mock: ink ground, the saffron
// orb rises and breathes, a gold bloom opens behind it, the wordmark lands
// (serifed I in gold), and a green heartbeat says READY. ~2.8s then fade.
export default function Splash({ onDone }) {
  const [out, setOut] = useState(false);
  const timer = useRef();

  useEffect(() => {
    timer.current = setTimeout(() => setOut(true), 2800);
    return () => clearTimeout(timer.current);
  }, []);

  return (
    <div className={`splash4${out ? " out" : ""}`} onTransitionEnd={() => out && onDone()}>
      <div className="sp4-bloom" />
      <div className="sp4-orb" />
      <div className="sp4-word"><Wordmark size={46} /></div>
      <div className="sp4-ready"><span className="sp4-dot" />READY</div>
    </div>
  );
}
