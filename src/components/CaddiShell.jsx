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
  // Caddie Mode: hands-free through the round — the mic reopens after every
  // spoken line, nudges included. Arming it is the one tap iOS needs to
  // unlock audio for the whole session.
  const [handsFree, setHandsFree] = useState(() => {
    try { return localStorage.getItem("toto-caddi-handsfree") === "1"; } catch { return false; }
  });
  const handsFreeRef = useRef(handsFree);
  handsFreeRef.current = handsFree;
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
      handsFree: () => handsFreeRef.current,
    };
    return () => { bus.current = null; };
  });

  const speak = (text) => {
    if (!status.voice) return;
    vSpeak(text, { onEnded: (played) => {
      if (played && (autoLoop.current || handsFreeRef.current) && srSupported) startListening(true);
    } });
  };

  const startListening = (auto = false) => {
    let heard = ""; // iOS often never marks a result final — keep the interim
    vStart({ auto,
      onInterim: (t) => { heard = t; setInput(t); },
      onFinal: (t) => {
        const q = (t || heard).trim();
        if (q) { autoLoop.current = true; send(q); }
        else autoLoop.current = handsFreeRef.current; // Caddie Mode stays armed through silence
      } });
  };

  const toggleHandsFree = () => {
    const v = !handsFree;
    setHandsFree(v);
    try { localStorage.setItem("toto-caddi-handsfree", v ? "1" : "0"); } catch { /* fine */ }
    if (v) { primeAudio(); setVoiceOn(true); autoLoop.current = true; startListening(); }
    else { autoLoop.current = false; stopListening(); }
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
              <button className="ctoggle" title="Tap to switch tone"
                onClick={() => setPersonaSafe(persona === "needle" ? "classic" : "needle")}>
                {persona === "needle" ? "Sarcastic" : "Serious"} <i>⇄</i>
              </button>
              <button className="ctoggle" title="Consult waits for you; Advise calls the shot"
                onClick={() => setProfileSafe(profile === "advise" ? "consult" : "advise")}>
                {profile === "advise" ? "Advise" : "Consult"} <i>⇄</i>
              </button>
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
        {srSupported && status.voice && (
          <button className={`cmic chf${handsFree ? " live" : ""}`} aria-label="Caddie Mode — hands-free"
            title="Caddie Mode: cAddi speaks and listens through the round" onClick={toggleHandsFree}>
            {"\uD83C\uDFA7"}
          </button>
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
            <button className={`ctoggle${voiceOn ? "" : " off"}`}
              onClick={() => { const v = !voiceOn; primeAudio(); setVoiceOn(v); if (!v) autoLoop.current = false; }}>
              {voiceOn ? "\uD83D\uDD0A voice" : "\uD83D\uDD07 voice"}
            </button>
          )}
          <button className="ctoggle" onClick={() => setPersonaSafe(persona === "needle" ? "classic" : "needle")}>
            {persona === "needle" ? "Sarcastic" : "Serious"} <i>⇄</i>
          </button>
          <button className="ctoggle" onClick={() => setProfileSafe(profile === "advise" ? "consult" : "advise")}>
            {profile === "advise" ? "Advise" : "Consult"} <i>⇄</i>
          </button>
        </div>
      )}
    </div>
  );
}
