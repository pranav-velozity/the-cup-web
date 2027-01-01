import { useAuth } from "@clerk/clerk-react";
import { useCallback } from "react";

const BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
export const API_BASE = BASE;

// Low-level authed fetch. Throws Error(server message) on non-2xx.
export function useApi() {
  const { getToken } = useAuth();
  return useCallback(
    async function api(path, options = {}) {
      const token = await getToken();
      const res = await fetch(`${BASE}${path}`, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(options.headers || {}),
        },
      });
      if (res.status === 204) return null;
      let body = null;
      try { body = await res.json(); } catch { /* non-JSON */ }
      if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
      return body;
    },
    [getToken]
  );
}

// Convenience helpers built on top of the raw client.
export function useScoreApi() {
  const api = useApi();
  return {
    board: (code) => api(`/api/score/${code}/board`),
    scoreHole: (matchId, hole, result, clientTs) =>
      api(`/api/score/matches/${matchId}/holes/${hole}`, {
        method: "PUT",
        body: JSON.stringify({ result, clientTs }),
      }),
    batch: (writes) =>
      api(`/api/score/batch`, { method: "PUT", body: JSON.stringify({ writes }) }),
    gross: (matchId) => api(`/api/score/matches/${matchId}/gross`),
    scoreGross: (matchId, hole, entries, clientTs) =>
      api(`/api/score/matches/${matchId}/holes/${hole}/gross`, {
        method: "PUT", body: JSON.stringify({ entries, clientTs }),
      }),
    honorMoment: (matchId, hole, kind, rosterEntryId, extra = {}) =>
      api(`/api/score/matches/${matchId}/holes/${hole}/moments`, {
        method: "POST", body: JSON.stringify({ kind, rosterEntryId, ...extra }),
      }),
    moments: (code) => api(`/api/score/${code}/moments`),
  };
}

// Solo rounds + groups (Drop 2).
export function useGoalsApi() {
  const api = useApi();
  return {
    list: () => api(`/api/goals`),
    create: (g) => api(`/api/goals`, { method: "POST", body: JSON.stringify(g) }),
    archive: (id) => api(`/api/goals/${id}`, { method: "DELETE" }),
  };
}

export function useRoundsApi() {
  const api = useApi();
  return {
    // player-side course lookup (same proxied GolfKit reads)
    search: (q) => api(`/api/rounds/courses/search?q=${encodeURIComponent(q)}`),
    tees: (courseId) => api(`/api/rounds/courses/${courseId}/tees`),
    start: (body) => api(`/api/rounds`, { method: "POST", body: JSON.stringify(body) }),
    mine: () => api(`/api/rounds`),
    get: (id) => api(`/api/rounds/${id}`),
    hole: (id, hole, body) =>
      api(`/api/rounds/${id}/holes/${hole}`, { method: "PUT", body: JSON.stringify(body) }),
    post: (id, groupIds) =>
      api(`/api/rounds/${id}/post`, { method: "POST", body: JSON.stringify({ groupIds }) }),
    remove: (id) => api(`/api/rounds/${id}`, { method: "DELETE" }),
    debrief: (id, persona) => api(`/api/caddi/debrief`, { method: "POST", body: JSON.stringify({ roundId: id, persona }) }),
    moment: (id, body) => api(`/api/rounds/${id}/moments`, { method: "POST", body: JSON.stringify(body) }),
    handicap: () => api(`/api/rounds/handicap`),
    stats: () => api(`/api/rounds/stats`),
  };
}

export function useGroupsApi() {
  const api = useApi();
  return {
    mine: () => api(`/api/groups`),
    create: (body) => api(`/api/groups`, { method: "POST", body: JSON.stringify(body) }),
    get: (id) => api(`/api/groups/${id}`),
    addMember: (id, body) => api(`/api/groups/${id}/members`, { method: "POST", body: JSON.stringify(body) }),
    post: (id, body) => api(`/api/groups/${id}/posts`, { method: "POST", body: JSON.stringify({ body }) }),
    comps: (id) => api(`/api/groups/${id}/comps`),
    createComp: (id, body) => api(`/api/groups/${id}/comps`, { method: "POST", body: JSON.stringify(body) }),
    endComp: (id, compId) => api(`/api/groups/${id}/comps/${compId}`, { method: "DELETE" }),
    season: (id, opponentMemberId, windowEnd) =>
      api(`/api/groups/${id}/season`, { method: "POST", body: JSON.stringify({ opponentMemberId, windowEnd }) }),
  };
}

// On-course packs, wind and pins (Drop 3).
export function usePacksApi() {
  const api = useApi();
  return {
    pack: (courseId, tee, gender) =>
      api(`/api/packs/${courseId}/pack?tee=${encodeURIComponent(tee)}${gender ? `&gender=${gender}` : ""}`),
    wind: (courseId) => api(`/api/packs/${courseId}/wind`),
    pins: (courseId) => api(`/api/packs/${courseId}/pins`),
    green: (courseId, hole) => api(`/api/packs/${courseId}/green/${hole}`),
    markPin: (courseId, hole, pos, name) =>
      api(`/api/packs/${courseId}/pins`, { method: "POST", body: JSON.stringify({ hole, pos, name }) }),
  };
}

// Organizer-side course + handicap helpers (GolfKit rides the server).
export function useCourseApi() {
  const api = useApi();
  return {
    search: (q) => api(`/api/organizer/courses/search?q=${encodeURIComponent(q)}`),
    tees: (courseId) => api(`/api/organizer/courses/${courseId}/tees`),
    attach: (tid, dayIndex, body) =>
      api(`/api/organizer/tournaments/${tid}/days/${dayIndex}/course`, {
        method: "PUT", body: JSON.stringify(body),
      }),
    setHandicap: (tid, entryId, handicapIndex) =>
      api(`/api/organizer/tournaments/${tid}/roster/${entryId}`, {
        method: "PATCH", body: JSON.stringify({ handicapIndex }),
      }),
  };
}
