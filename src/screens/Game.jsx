import { useEffect, useMemo, useRef, useState } from "react";
import { useRoundsApi, useGoalsApi } from "../api.js";
import { useNav } from "../store.jsx";
import { Bar, Spinner } from "../components.jsx";
import SoulOrb from "../components/SoulOrb.jsx";
import CaddiShell from "../components/CaddiShell.jsx";
import { buildSoul } from "../lib/soul.js";

// ============================================================
//  The room — where a pill or a neuron becomes a conversation.
//  The soul keeps turning at the top; cAddi talks underneath
//  with the numbers, benchmarks and goals already in its head.
// ============================================================
export default function Game() {
  const { go, params } = useNav();
  const rounds = useRoundsApi();
  const goalsApi = useGoalsApi();
  const [stats, setStats] = useState(null);
  const [hcp, setHcp] = useState(null);
  const [goals, setGoals] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const nudgeBus = useRef(null);

  useEffect(() => {
    Promise.allSettled([rounds.stats(), goalsApi.list()]).then(([s, g]) => {
      if (s.status === "fulfilled") { setStats(s.value?.stats || null); setHcp(s.value?.handicap?.index ?? null); }
      if (g.status === "fulfilled" && Array.isArray(g.value)) setGoals(g.value);
      setLoaded(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const soul = useMemo(() => buildSoul(stats, hcp, goals), [stats, hcp, goals]);
  const pills = useMemo(() => {
    const ns = [...(soul?.neurons || [])].sort((a, b) => b.mag - a.mag);
    return [...ns.filter((n) => n.valence === "leak"), ...ns.filter((n) => n.valence === "strength")];
  }, [soul]);

  const context = () => ({
    mode: "game_room",
    stats, handicapIndex: hcp, goals,
    benchmarksBand: soul?.band || null,
    read: soul?.sentence || null,
  });

  const openAsk = (q) => nudgeBus.current?.ask?.(q);

  return (
    <div className="screen">
      <Bar title="neuron+" onBack={() => go("home")} />
      <div className="pad" style={{ paddingBottom: 8 }}>
        {!loaded ? <Spinner /> : (
          <>
            <div className="gamehead">
              <div className="hcpchip"><b>{hcp != null ? hcp : "—"}</b><span>cAddi HCP</span></div>
              <div className="goalhead">
                {goals.length ? goals.map((g) => (
                  <button key={g.id} className="goalrow" onClick={() => nudgeBus.current?.ask?.(`How am I tracking on my goal: ${g.title}?`)}>
                    🎯 <span>{g.title}</span>
                    <i onClick={async (e) => { e.stopPropagation(); try { await goalsApi.archive(g.id); setGoals(await goalsApi.list()); } catch { /* fine */ } }}>✕</i>
                  </button>
                )) : (
                  <button className="goalrow goalnew" onClick={() => nudgeBus.current?.ask?.("I want to set a goal for my golf — help me pick the right one from my numbers.")}>
                    🎯 <span>New goal</span>
                  </button>
                )}
              </div>
            </div>
            <SoulOrb headliners={soul?.headliners || []} litDims={soul?.litDims || []} height={280}
              onNeuron={(n) => openAsk(n.ask)}
              onDim={(d) => openAsk(`Tell me about my ${d.toLowerCase()} — what do you see?`)} />
            {pills.length === 0 && (
              <p className="muted" style={{ textAlign: "center", fontSize: 12.5 }}>
                One round with putts and fairways and your neuron+ starts to light up.
              </p>
            )}
            <div className="soulpills row">
              {pills.map((n) => (
                <button key={n.key} className={`soulpill ${n.valence}`} onClick={() => openAsk(n.ask)}>
                  {n.pill} ›
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <CaddiShell inline context={context} bus={nudgeBus} opener={params?.seed || null}
        placeholder="Ask about your game…" />
    </div>
  );
}
