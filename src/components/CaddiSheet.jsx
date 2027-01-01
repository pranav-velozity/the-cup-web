import { useEffect, useRef, useState } from "react";
import { useApi } from "../api.js";
import { useCaddiVoice, useCaddiStatus } from "../lib/voice.js";
import { Wordmark } from "../components.jsx";

const PERSONA_KEY = "toto-caddi-persona"; // storage keys keep legacy prefix


// cAddi — the conversational caddie. Floating orb opens a frosted sheet;
// `context()` supplies live numbers (hole, distances, wind, score state)
// with every message, so the advice is grounded, not generic.
export default function CaddiSheet({ context, header }) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(null);
  const [persona, setPersona] = useState(() => {
    try { return localStorage.getItem(PERSONA_KEY) || "needle"; } catch { return "needle"; }
  });
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const logRef = useRef(null);
  const autoLoop = useRef(false);
  const status = useCaddiStatus(api);
  const voiceReady = status.voice;
  const { srSupported, listening, startListening: vStart, stopListening, voiceOn, setVoiceOn,
          speak: vSpeak, primeAudio, stopSpeaking } = useCaddiVoice();

  useEffect(() => { if (status.known) setAvailable(status.configured); }, [status]);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, open]);

  const speak = (text) => {
    if (!voiceReady) return;
    vSpeak(text, { onEnded: (played) => {
      if (played && autoLoop.current && srSupported) startListening(true);
    } });
  };

  const startListening = (auto = false) => {
    vStart({ auto,
      onInterim: (t) => setInput(t),
      onFinal: (t) => {
        if (t) { autoLoop.current = true; send(t); }
        else autoLoop.current = false;
      } });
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
                onClick={() => { const v = !voiceOn; primeAudio(); setVoiceOn(v); if (!v) autoLoop.current = false; }}>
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
            {srSupported && (
              <button className={`cmic${listening ? " live" : ""}`} aria-label="Talk to cAddi"
                onClick={() => (listening ? stopListening() : startListening())}>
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
