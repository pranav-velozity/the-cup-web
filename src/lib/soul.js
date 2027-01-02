// ============================================================
//  The golf soul — turns raw round stats into benchmarked
//  neurons. The rule: no number without a comparison. Norms are
//  rough published amateur averages by handicap band, framed as
//  "typical for your handicap", never as gospel.
// ============================================================

const BANDS = [
  { max: 5,  label: "a 5-or-better", putts: 1.75, threePutts: 1.1, fw: 55, gir: 46, doubles: 0.9, pen: 0.7 },
  { max: 12, label: "a single-digit", putts: 1.84, threePutts: 1.8, fw: 47, gir: 32, doubles: 1.6, pen: 1.1 },
  { max: 20, label: "a mid-handicap", putts: 1.95, threePutts: 2.8, fw: 40, gir: 20, doubles: 2.9, pen: 1.8 },
  { max: 99, label: "a 20-plus", putts: 2.06, threePutts: 3.8, fw: 33, gir: 11, doubles: 4.2, pen: 2.5 },
];

export function bandFor(hcp) {
  const h = Number.isFinite(Number(hcp)) ? Number(hcp) : 18;
  return BANDS.find((b) => h <= b.max) || BANDS[2];
}

// mag: how loudly a neuron glows, 0.25..1, from how far off the norm it sits.
const mag = (delta, scale) => Math.max(0.25, Math.min(1, Math.abs(delta) / scale));

// buildSoul(stats, hcp, goals) -> { neurons, litDims, sentence }
// neuron: { key, dim, metric, value, pill, ask, valence: "leak"|"strength", mag, goal }
export function buildSoul(stats, hcp, goals = []) {
  const band = bandFor(hcp);
  const neurons = [];
  const g = stats || {};
  const rounds = g.rounds || 0;
  const goalMetrics = new Set((goals || []).map((x) => x.metric));

  if (g.putting && rounds) {
    const tp = Math.round((g.putting.threePutts / rounds) * 10) / 10;
    const d = tp - band.threePutts;
    neurons.push({
      key: "threePutts", dim: "SHORT GAME", metric: "three_putts",
      value: g.putting.avgPerHole,
      pill: d > 0.4
        ? `lag it inside three feet and you putt like ${band.label} — ${tp} a round waiting to be claimed`
        : `you're really good on the greens — ${tp} three-putts a round, better than ${band.label}`,
      ask: "Look at my putting — how do I cut the three-putts?",
      valence: d > 0.4 ? "leak" : "strength", mag: mag(d, 2),
      goal: goalMetrics.has("three_putts") || goalMetrics.has("putts"),
    });
  }
  if (g.fairways) {
    const d = g.fairways.hitPercent - band.fw;
    const bias = g.fairways.missRight > g.fairways.missLeft ? "right"
      : g.fairways.missLeft > g.fairways.missRight ? "left" : null;
    neurons.push({
      key: "fw", dim: "LONG GAME", metric: "fairways",
      value: `${g.fairways.hitPercent}%`,
      pill: d < -4
        ? `one smooth swing, favorite club off the tee — ${g.fairways.hitPercent}% today, ${band.fw}% is yours to take`
        : `you find fairways — ${g.fairways.hitPercent}%, ahead of ${band.label}'s ${band.fw}%`,
      ask: "How do I hit more fairways?",
      valence: d < -4 ? "leak" : "strength", mag: mag(d, 14),
      goal: goalMetrics.has("fairways"),
    });
    if (bias) neurons.push({
      key: "miss", dim: "MISSES", metric: "fairways",
      value: bias === "right" ? "R" : "L",
      pill: `aim the ${bias === "right" ? "left" : "right"} edge and let your shape work for you`,
      ask: `My miss is ${bias} off the tee — what should I work on?`,
      valence: "leak", mag: 0.5,
      goal: false,
    });
  }
  if (g.putting?.girPercent != null) {
    const d = g.putting.girPercent - band.gir;
    neurons.push({
      key: "gir", dim: "LONG GAME", metric: "custom",
      value: `${g.putting.girPercent}%`,
      pill: d >= 0
        ? `you're striking it pure — ${g.putting.girPercent}% greens, ahead of ${band.label}'s ${band.gir}%`
        : `commit to the middle of the green — one more a side takes ${g.putting.girPercent}% past ${band.gir}%`,
      ask: "How do I hit more greens?",
      valence: d >= 0 ? "strength" : "leak", mag: mag(d, 15),
      goal: false,
    });
  }
  if (g.doublesPerRound != null && rounds) {
    const d = g.doublesPerRound - band.doubles;
    neurons.push({
      key: "doubles", dim: "MISSES", metric: "doubles",
      value: g.doublesPerRound,
      pill: d > 0.3
        ? `take your par and walk — smart golf on the hard holes is worth ${Math.round((d) * 20) / 10} shots a round`
        : `you keep the card clean — ${g.doublesPerRound} a round, tidier than ${band.label}`,
      ask: "How do I stop making doubles?",
      valence: d > 0.3 ? "leak" : "strength", mag: mag(d, 2),
      goal: goalMetrics.has("doubles"),
    });
  }
  if (g.penaltiesPerRound != null && g.penaltiesPerRound > 0) {
    const d = g.penaltiesPerRound - band.pen;
    neurons.push({
      key: "pen", dim: "MISSES", metric: "penalties",
      value: g.penaltiesPerRound,
      pill: d > 0.3
        ? `the smart line keeps it in play — ${g.penaltiesPerRound} shots a round ready to come back to you`
        : `you keep it in play — ${g.penaltiesPerRound} a round, tighter than ${band.label}`,
      ask: "Where are my penalties coming from?",
      valence: d > 0.3 ? "leak" : "strength", mag: mag(d, 1.5),
      goal: goalMetrics.has("penalties"),
    });
  }
  const bp = g.vsParByParType;
  if (bp) {
    const worst = Object.entries({ "par 3s": bp.par3, "par 4s": bp.par4, "par 5s": bp.par5 })
      .filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]);
    if (worst.length) {
      const [wn, wv] = worst[0];
      neurons.push({
        key: "leakpar", dim: "LONG GAME", metric: "custom",
        value: `+${wv}`,
        pill: `${wn}: play to your favorite number and they become scoring holes`,
        ask: `I lose the most on ${wn} — how do I play them better?`,
        valence: "leak", mag: mag(wv, 0.8), goal: false,
      });
      const [bn, bv] = worst[worst.length - 1];
      if (bv != null && bv < 0.35 && bn !== wn) neurons.push({
        key: "bestpar", dim: "STROKES GAINED", metric: "custom",
        value: bv <= 0 ? `${bv}` : `+${bv}`,
        pill: `${bn} are your weapon — ${bv <= 0 ? bv : "+" + bv} a hole`,
        ask: `My ${bn} are strong — how do I use that?`,
        valence: "strength", mag: mag(0.5 - bv, 0.8), goal: false,
      });
    }
  }

  const mo = g.momentum;
  if (mo?.bounceBack && mo.bounceBack.opportunities >= 5) {
    const good = mo.bounceBack.rate >= 50;
    neurons.push({
      key: "bounce", dim: "MOMENTUM", metric: "custom",
      value: `${mo.bounceBack.rate}%`,
      pill: good
        ? `you're really good at bouncing back — ${mo.bounceBack.rate}% of tough holes get answered with a solid one`
        : `one calm swing after a tough hole — your reset is ${mo.bounceBack.rate}% and climbing`,
      ask: good ? "What makes my bounce-backs work?" : "Give me a reset routine for after a tough hole.",
      valence: good ? "strength" : "leak", mag: mag(mo.bounceBack.rate - 50, 30), goal: false,
    });
  }
  if (mo?.tilt && mo.tilt.opportunities >= 5) {
    const cool = mo.tilt.ratio <= 1.3;
    neurons.push({
      key: "tilt", dim: "MOMENTUM", metric: "custom",
      value: cool ? "❄" : "↺",
      pill: cool
        ? `ice in the veins — one tough hole stays one tough hole`
        : `the hole after a tough one is your reset hole — middle of the green wins it every time`,
      ask: cool ? "How do I keep my cool game going?" : "How do I reset after a tough hole?",
      valence: cool ? "strength" : "leak", mag: mag(mo.tilt.ratio - 1, 1.5), goal: false,
    });
  }
  if (mo?.finish) {
    const fade = mo.finish.last4PerHole - mo.finish.restPerHole;
    if (Math.abs(fade) > 0.2) neurons.push({
      key: "finish", dim: "MOMENTUM", metric: "custom",
      value: fade > 0 ? "15–18" : "💪",
      pill: fade > 0
        ? `holes 15–18: one extra club and full commitment — that's your next level`
        : `you finish strong — the last four holes belong to you`,
      ask: fade > 0 ? "Help me finish rounds stronger." : "Why do I finish so well?",
      valence: fade > 0 ? "leak" : "strength", mag: mag(fade, 1), goal: false,
    });
  }

  // one headline neuron per dimension on the orb; the rest live in the room
  const byDim = {};
  for (const n of neurons) if (!byDim[n.dim] || n.mag > byDim[n.dim].mag) byDim[n.dim] = n;
  const headliners = Object.values(byDim);
  const leak = [...neurons].filter((n) => n.valence === "leak").sort((a, b) => b.mag - a.mag)[0];
  const strength = [...neurons].filter((n) => n.valence === "strength").sort((a, b) => b.mag - a.mag)[0];
  const sentence = !neurons.length ? null
    : [leak && `${cap(leak.pill)}.`, strength && `${cap(strength.pill)}.`].filter(Boolean).join(" ");
  return { neurons, headliners, litDims: Object.keys(byDim), sentence, leak, strength, band: band.label };
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
