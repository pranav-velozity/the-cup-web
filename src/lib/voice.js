// ============================================================
//  cAddi voice — one shared hook for mic (on-device speech
//  recognition) and spoken replies (server TTS). Used by the
//  on-course sheet and the Home concierge.
// ============================================================
import { useRef, useState, useEffect, useCallback } from "react";
import { useAuth } from "@clerk/clerk-react";
import { API_BASE } from "../api.js";

const VOICE_KEY = "toto-caddi-voice"; // storage keys keep the legacy prefix

// Tiny silent mp3, played inside a user gesture so iOS lets the real audio
// (which arrives async from the server) play afterwards.
const SILENCE = "data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQxAADB8AhSmxhIIEVCSiJrDCQBTcu3UrAIwUdkRgQbFAZC1CQEwTJ9mjRvBA4UOLD8nKVOWfh+UlK3z/177OXrfOdKl7pyn3Xf//WreyTRUoAWgBgkOAGbZHBgG1OF6zM82DWbZaUmMBptgQhGjsyYqc9ae9XFz280948NMBWInljyzsNRFLPWdnZGWrddDsjK1unuSrVN9jJsK8KuQtQCtMBjCEtImISdNKJOopIpBFpNSMbIHCSRpRR5iakjTiyzLhchUUBwCgyKiweBv/7UsQbg8isVNoMPMjAAAA0gAAABEVFGmgqK////9bP/6XCykxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";

// One status check per session, shared across every caller.
let statusMemo = null;
export function useCaddiStatus(api) {
  const [status, setStatus] = useState({ configured: false, voice: false, known: false });
  useEffect(() => {
    if (!statusMemo) statusMemo = api("/api/caddi/status").catch(() => { statusMemo = null; return {}; });
    statusMemo.then((s) => setStatus({ configured: !!s?.configured, voice: !!s?.voice, known: true }));
  }, [api]);
  return status;
}

export function useCaddiVoice() {
  const { getToken } = useAuth();
  const [listening, setListening] = useState(false);
  const [voiceOn, setVoiceOnState] = useState(() => {
    try { return (localStorage.getItem(VOICE_KEY) ?? "1") === "1"; } catch { return true; }
  });
  const audioRef = useRef(null);
  const recRef = useRef(null);
  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

  useEffect(() => () => { recRef.current?.abort?.(); audioRef.current?.pause?.(); }, []);

  const primeAudio = useCallback(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio(SILENCE);
      audioRef.current.play().catch(() => {});
    }
  }, []);
  const stopSpeaking = useCallback(() => { try { audioRef.current?.pause(); } catch { /* fine */ } }, []);
  const killMic = useCallback(() => {
    try { recRef.current?.abort?.(); } catch { /* fine */ }
    recRef.current = null;
    setListening(false);
  }, []);
  const setVoiceOn = useCallback((v) => {
    setVoiceOnState(v);
    if (!v) stopSpeaking();
    try { localStorage.setItem(VOICE_KEY, v ? "1" : "0"); } catch { /* fine */ }
  }, [stopSpeaking]);

  // Speak text through the server voice. Resolves after playback starts;
  // onEnded fires when the reply finishes (the conversation-window hook).
  const speak = useCallback(async (text, { enabled = true, onEnded } = {}) => {
    killMic();
    if (!enabled || !voiceOn || !audioRef.current || !text) { onEnded?.(false); return; }
    try {
      const token = await getToken();
      const r = await fetch(`${API_BASE}/api/caddi/speak`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text }),
      });
      if (!r.ok) { console.warn("[caddi voice] speak refused:", r.status, await r.text().catch(() => "")); onEnded?.(false); return; }
      const url = URL.createObjectURL(await r.blob());
      const a = audioRef.current;
      a.src = url;
      a.onended = () => {
        URL.revokeObjectURL(url);
        try { a.pause(); a.removeAttribute("src"); a.load(); } catch { /* fine */ }
        onEnded?.(true);
      };
      await a.play().catch(() => onEnded?.(false));
    } catch { onEnded?.(false); }
  }, [voiceOn, getToken]);

  // Listen once; live transcript via onInterim, the final text via onFinal.
  const startListening = useCallback(({ auto = false, onInterim, onFinal, _delayed = false } = {}) => {
    if (!SR || listening) return;
    // discipline: never auto-open the mic while the caddie is speaking
    const cur = audioRef.current;
    if (auto && cur && cur.src && !cur.paused && !cur.ended) return;
    primeAudio();
    if (!auto) stopSpeaking();
    // after TTS playback iOS needs a beat to release the audio session,
    // or the mic starts "listening" to nothing
    if (auto && !_delayed) {
      setTimeout(() => startListening({ auto, onInterim, onFinal, _delayed: true }), 600);
      return;
    }
    const rec = new SR();
    recRef.current = rec;
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = "", heard = false;
    const timer = setTimeout(() => { try { rec.stop(); } catch { /* fine */ } }, auto ? 12000 : 15000);
    // auto mode: if the mic hears NOTHING in 7s it's a dead iOS session —
    // stop cleanly so the mic button is tappable instead of fake-listening
    const deadTimer = auto ? setTimeout(() => { if (!heard) { try { rec.stop(); } catch { /* fine */ } } }, 7000) : null;
    rec.onresult = (e) => {
      heard = true;
      let t = "";
      for (const r of e.results) t += r[0].transcript;
      onInterim?.(t);
      if (e.results[e.results.length - 1].isFinal) finalText = t;
    };
    rec.onerror = () => { setListening(false); clearTimeout(timer); if (deadTimer) clearTimeout(deadTimer); };
    rec.onend = () => {
      setListening(false); clearTimeout(timer);
      if (deadTimer) clearTimeout(deadTimer);
      onFinal?.(finalText.trim());
    };
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  }, [SR, listening, primeAudio, stopSpeaking, killMic]);

  const stopListening = useCallback(() => { try { recRef.current?.stop(); } catch { /* fine */ } }, []);

  return { srSupported: !!SR, listening, startListening, stopListening,
           voiceOn, setVoiceOn, speak, primeAudio, stopSpeaking };
}
