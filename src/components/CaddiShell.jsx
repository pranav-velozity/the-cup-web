import { useEffect, useRef, useState } from "react";
import { useApi } from "../api.js";
import { useCaddiVoice, useCaddiStatus } from "../lib/voice.js";

const PERSONA_KEY = "toto-caddi-persona"; // storage keys keep legacy prefix

// cAddi as the room, not a drawer. A permanent dock at the bottom of the
// screen; the conversation floats in above it and collapses away, so the
// stage (card / course / green) is never covered. `context()` grounds every
// message in what the screen knows; `onLocal` lets the host screen answer
// navigation ("show me the green") instantly without a round trip.
export default function CaddiShell({ context, onLocal, placeholder = "Ask your caddie…", bus, opener, inline }) {
  const api = useApi();
  const [persona, setPersona] = useState(() => {
    try { return localStorage.getItem(PERSONA_KEY) || "needle"; } catch { return "needle"; }
  });
  const [profile, setProfile] = useState(() => {
    try { return localStorage.getItem("toto-caddi-profile") || "advise"; } catch { return "advise"; }
  });
  const setProfileSafe = (v) => {
    setProfile(v);
    try { localStorage.setItem("toto-caddi-profile", v); } catch { /* fine */ }
  };
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [openFeed, setOpenFeed] = useState(true);
  const logRef = useRef(null);
  const autoLoop = useRef(false);
  const status = useCaddiStatus(api);
  const { srSupported, listening, startListening: vStart, stopListening, voiceOn, setVoiceOn,
          speak: vSpeak, primeAudio } = useCaddiVoice();

  useEffect(() => {
    if (inline) logRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    else logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, openFeed, inline]);

  // The nudge bus: the screen pushes proactive lines in here. Two ignored
  // nudges in a row and cAddi goes quiet until the player speaks again.
  const pendingNudge = useRef(null);
  const ignored = useRef(0);
  useEffect(() => {
    if (!bus) return;
    bus.current = {
      say: (text, eventId) => {
        if (pendingNudge.current) ignored.current += 1;
        pendingNudge.current = eventId ? { id: eventId, ts: Date.now() } : null;
        setMsgs((m) => [...m, { role: "assistant", content: text }]);
        setOpenFeed(true);
        speak(text);
      },
      muted: () => ignored.current >= 2,
      ask: (q) => { autoLoop.current = false; send(q); },
    };
    return () => { bus.current = null; };
  });

  const speak = (text) => {
    if (!status.voice) return;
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
    setOpenFeed(true);
    stopListening();
    // the player engaged: close the learning loop, lift any mute
    if (pendingNudge.current && Date.now() - pendingNudge.current.ts < 90000)
      api(`/api/caddi/event/${pendingNudge.current.id}/responded`, { method: "POST" }).catch(() => {});
    pendingNudge.current = null;
    ignored.current = 0;
    // screen-level intents (switch the stage) answer instantly, on the house
    const local = onLocal?.(t);
    if (local) {
      setMsgs((m) => [...m, { role: "user", content: t }, { role: "assistant", content: local }]);
      speak(local);
      return;
    }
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

  // a seeded opener starts the room's conversation once
  const opened = useRef(false);
  useEffect(() => {
    if (opener && !opened.current && status.configured && msgs.length === 0) {
      opened.current = true;
      send(opener);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opener, status.configured]);

  if (!status.known || !status.configured) return null;

  return (
    <div className={`cshell${inline ? " inline" : ""}`}>
      {inline ? (
        msgs.length > 0 && (
          <div className="clog inlinelog">
            {msgs.map((m, i) => (
              <div key={i} className={`bub ${m.role === "user" ? "me" : "c"}`}>{m.content}</div>
            ))}
            {busy && <div className="bub c thinking">…</div>}
            <div ref={logRef} />
          </div>
        )
      ) : (msgs.length > 0 && openFeed && (
        <div className="cfeed">
          <div className="cfeed-bar">
            <span className="cfeed-name">cAddi<i>✦</i></span>
            {status.voice && (
              <button className={`cvoice${voiceOn ? " on" : ""}`} title={voiceOn ? "cAddi speaks — tap to mute" : "Voice off"}
                onClick={() => { const v = !voiceOn; primeAudio(); setVoiceOn(v); if (!v) autoLoop.current = false; }}>
                {voiceOn ? "\uD83D\uDD0A" : "\uD83D\uDD07"}
              </button>
            )}
            <div className="cpersona">
              <button className={`cpill${persona === "classic" ? " on" : ""}`} onClick={() => setPersonaSafe("classic")}>Serious</button>
              <button className={`cpill${persona === "needle" ? " on" : ""}`} onClick={() => setPersonaSafe("needle")}>Sarcastic</button>
            </div>
            <div className="cpersona">
              <button className={`cpill${profile === "consult" ? " on" : ""}`} title="cAddi waits for your question" onClick={() => setProfileSafe("consult")}>Consult</button>
              <button className={`cpill${profile === "advise" ? " on" : ""}`} title="cAddi calls the shot unprompted" onClick={() => setProfileSafe("advise")}>Advise</button>
            </div>
            <button className="csheet-x" onClick={() => { setOpenFeed(false); autoLoop.current = false; }}>⌄</button>
          </div>
          <div className="clog" ref={logRef}>
            {msgs.map((m, i) => (
              <div key={i} className={`bub ${m.role === "user" ? "me" : "c"}`}>{m.content}</div>
            ))}
            {busy && <div className="bub c thinking">…</div>}
          </div>
        </div>
      ))}
      <div className="cdock">
        {msgs.length > 0 && !openFeed && (
          <button className="cfeed-peek" onClick={() => setOpenFeed(true)}>✦</button>
        )}
        {srSupported && (
          <button className={`cmic${listening ? " live" : ""}`} aria-label="Talk to cAddi"
            onClick={() => (listening ? stopListening() : startListening())}>
            {listening ? "●" : "\uD83C\uDF99"}
          </button>
        )}
        <input placeholder={listening ? "Listening…" : placeholder} value={input} enterKeyHint="send"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { autoLoop.current = false; primeAudio(); send(); } }} />
        <button className="csend" onClick={() => { autoLoop.current = false; primeAudio(); send(); }} disabled={busy || !input.trim()}>↑</button>
      </div>
      {inline && (
        <div className="cmeta">
          {status.voice && (
            <button className={`cpill${voiceOn ? " on" : ""}`}
              onClick={() => { const v = !voiceOn; primeAudio(); setVoiceOn(v); if (!v) autoLoop.current = false; }}>
              {voiceOn ? "\uD83D\uDD0A voice" : "\uD83D\uDD07 voice"}
            </button>
          )}
          <button className={`cpill${persona === "classic" ? " on" : ""}`} onClick={() => setPersonaSafe("classic")}>Serious</button>
          <button className={`cpill${persona === "needle" ? " on" : ""}`} onClick={() => setPersonaSafe("needle")}>Sarcastic</button>
          <span className="cmeta-sep" />
          <button className={`cpill${profile === "consult" ? " on" : ""}`} onClick={() => setProfileSafe("consult")}>Consult</button>
          <button className={`cpill${profile === "advise" ? " on" : ""}`} onClick={() => setProfileSafe("advise")}>Advise</button>
        </div>
      )}
    </div>
  );
}
