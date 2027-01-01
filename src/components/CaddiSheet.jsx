import { useEffect, useRef, useState } from "react";
import { useApi, API_BASE } from "../api.js";
import { useAuth } from "@clerk/clerk-react";
import { Wordmark } from "../components.jsx";

const PERSONA_KEY = "toto-caddi-persona"; // storage keys keep legacy prefix
const VOICE_KEY = "toto-caddi-voice";     // "1" = cAddi speaks replies

// Tiny silent mp3 — played once inside a user gesture so iOS lets us play
// the real audio that arrives async from the server afterwards.
const SILENCE = "data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQxAADB8AhSmxhIIEVCSiJrDCQBTcu3UrAIwUdkRgQbFAZC1CQEwTJ9mjRvBA4UOLD8nKVOWfh+UlK3z/177OXrfOdKl7pyn3Xf//WreyTRUoAWgBgkOAGbZHBgG1OF6zM82DWbZaUmMBptgQhGjsyYqc9ae9XFz280948NMBWInljyzsNRFLPWdnZGWrddDsjK1unuSrVN9jJsK8KuQtQCtMBjCEtImISdNKJOopIpBFpNSMbIHCSRpRR5iakjTiyzLhchUUBwCgyKiweBv/7UsQbg8isVNoMPMjAAAA0gAAABEVFGmgqK////9bP/6XCykxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";

// cAddi — the conversational caddie. Floating orb opens a frosted sheet;
// `context()` supplies live numbers (hole, distances, wind, score state)
// with every message, so the advice is grounded, not generic.
let statusMemo = null; // one status check per session, not per screen

export default function CaddiSheet({ context, header }) {
  const api = useApi();
  const { getToken } = useAuth();
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(null);
  const [persona, setPersona] = useState(() => {
    try { return localStorage.getItem(PERSONA_KEY) || "needle"; } catch { return "needle"; }
  });
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [voiceReady, setVoiceReady] = useState(false); // server has a TTS key
  const [voiceOn, setVoiceOn] = useState(() => {
    try { return (localStorage.getItem(VOICE_KEY) ?? "1") === "1"; } catch { return true; }
  });
  const [listening, setListening] = useState(false);
  const logRef = useRef(null);
  const audioRef = useRef(null);
  const recRef = useRef(null);
  const autoLoop = useRef(false);

  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

  useEffect(() => {
    if (!statusMemo) statusMemo = api("/api/caddi/status").catch(() => { statusMemo = null; return {}; });
    statusMemo.then((s) => { setAvailable(!!s.configured); setVoiceReady(!!s.voice); });
  }, [api]);
  useEffect(() => () => { recRef.current?.abort?.(); audioRef.current?.pause?.(); }, []);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, open]);

  // One primed audio element per sheet — created inside a tap so iOS
  // allows the async replies to play through it later.
  const primeAudio = () => {
    if (!audioRef.current) {
      audioRef.current = new Audio(SILENCE);
      audioRef.current.play().catch(() => {});
    }
  };
  const stopSpeaking = () => { try { audioRef.current?.pause(); } catch { /* fine */ } };

  const speak = async (text) => {
    if (!voiceOn || !voiceReady || !audioRef.current) return;
    try {
      const token = await getToken();
      const r = await fetch(`${API_BASE}/api/caddi/speak`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text }),
      });
      if (!r.ok) return;
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = audioRef.current;
      a.src = url;
      a.onended = () => {
        URL.revokeObjectURL(url);
        // the conversation window: cAddi finished talking — listen again.
        if (autoLoop.current && SR) startListening(true);
      };
      await a.play().catch(() => {});
    } catch { /* voice is best-effort */ }
  };

  const startListening = (auto = false) => {
    if (!SR || listening) return;
    primeAudio(); stopSpeaking();
    const rec = new SR();
    recRef.current = rec;
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = "";
    let timer = setTimeout(() => rec.stop(), auto ? 30000 : 15000); // the 30s window
    rec.onresult = (e) => {
      let t = "";
      for (const r of e.results) t += r[0].transcript;
      setInput(t);
      if (e.results[e.results.length - 1].isFinal) finalText = t;
    };
    rec.onerror = () => { setListening(false); clearTimeout(timer); };
    rec.onend = () => {
      setListening(false); clearTimeout(timer);
      const t = finalText.trim();
      if (t) { autoLoop.current = true; send(t); }
      else autoLoop.current = false;  // silence ends the window
    };
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };

  const setPersonaSafe = (p) => {
    setPersona(p);
    try { localStorage.setItem(PERSONA_KEY, p); } catch { /* private mode */ }
  };

  const send = async (text) => {
    const t = (text ?? input).trim();
    if (!t || busy) return;
    setInput("");
    const next = [...msgs, { role: "user", content: t }];
    setMsgs(next); setBusy(true);
    try {
      const r = await api("/api/caddi/chat", {
        method: "POST",
        body: JSON.stringify({ messages: next, persona, context: context?.() || {} }),
      });
      setMsgs((m) => [...m, { role: "assistant", content: r.reply || "…" }]);
      if (r.reply) speak(r.reply);
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", content: e.message?.includes("configured")
        ? "My brain isn't plugged in yet — ask the organizer to set the cAddi key."
        : "Lost signal for a second there. Ask me again." }]);
    }
    setBusy(false);
  };

  if (available === false || available === null) return null;

  const starters = ["What's the play here?", "How far is it really?", "Read me the hole"];

  return (
    <>
      {!open && (
        <button className="corb" onClick={() => setOpen(true)} aria-label="Talk to cAddi">✦</button>
      )}
      {open && (
        <div className="csheet">
          <div className="csheet-bar">
            <Wordmark size={16} />
            {voiceReady && (
              <button className={`cvoice${voiceOn ? " on" : ""}`} title={voiceOn ? "cAddi speaks — tap to mute" : "Voice off"}
                onClick={() => { const v = !voiceOn; setVoiceOn(v); primeAudio(); if (!v) { stopSpeaking(); autoLoop.current = false; }
                  try { localStorage.setItem(VOICE_KEY, v ? "1" : "0"); } catch { /* fine */ } }}>
                {voiceOn ? "\uD83D\uDD0A" : "\uD83D\uDD07"}
              </button>
            )}
            <div className="cpersona">
              <button className={`cpill${persona === "classic" ? " on" : ""}`} onClick={() => setPersonaSafe("classic")}>Serious</button>
              <button className={`cpill${persona === "needle" ? " on" : ""}`} onClick={() => setPersonaSafe("needle")}>Sarcastic</button>
            </div>
            <button className="csheet-x" onClick={() => setOpen(false)}>✕</button>
          </div>
          {header && <div className="csheet-map">{header}</div>}
          <div className="clog" ref={logRef}>
            {msgs.length === 0 && (
              <div className="cstart">
                <p className="muted" style={{ fontSize: 12.5, fontWeight: 600, textAlign: "center" }}>
                  {persona === "needle" ? "Ask away. I'll be honest. Maybe too honest." : "Your caddie's listening — numbers, clubs, strategy."}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 7, justifyContent: "center", marginTop: 8 }}>
                  {starters.map((s) => (
                    <button key={s} className="honorbtn" onClick={() => send(s)}>{s}</button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`bub ${m.role === "user" ? "me" : "c"}`}>{m.content}</div>
            ))}
            {busy && <div className="bub c thinking">…</div>}
          </div>
          <div className="cinput">
            {SR && (
              <button className={`cmic${listening ? " live" : ""}`} aria-label="Talk to cAddi"
                onClick={() => (listening ? recRef.current?.stop() : startListening())}>
                {listening ? "●" : "\uD83C\uDF99"}
              </button>
            )}
            <input placeholder={listening ? "Listening…" : "Ask your caddie…"} value={input} enterKeyHint="send"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { autoLoop.current = false; primeAudio(); send(); } }} />
            <button className="csend" onClick={() => { autoLoop.current = false; primeAudio(); send(); }} disabled={busy || !input.trim()}>↑</button>
          </div>
        </div>
      )}
    </>
  );
}
