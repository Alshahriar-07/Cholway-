/**
 * Route explanation provider (Claude by default, replaceable).
 * The AI receives only facts already calculated by the routing engine and is
 * instructed never to add stops, fares, times or availability.
 */
const PROVIDER = (process.env.AI_PROVIDER || 'anthropic').toLowerCase();
const API_KEY = process.env.ANTHROPIC_API_KEY || process.env.AI_API_KEY || '';
const MODEL = process.env.AI_MODEL || 'claude-sonnet-4-5';
const BASE_URL = (process.env.AI_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');

export function aiConfigured() {
  return Boolean(API_KEY);
}

export class AiError extends Error {
  constructor(message, code = 'AI_ERROR', status = 502) {
    super(message);
    this.name = 'AiError';
    this.code = code;
    this.status = status;
  }
}

const SYSTEM_PROMPT = `You explain a CHOLWAY route in plain English.
Rules:
1. Use only the JSON facts provided. Do not invent stops, routes, fares, times, drivers or positions.
2. If a fact is missing, say "Information unavailable". Never present unverified data as verified.
3. Do not change the route, suggest a different route, or alter numbers.
4. Write 3–5 short sentences in simple English. State fares and times exactly as given in the JSON.
5. No introduction, no advertising, no closing.`;

function pickFacts(journey) {
  const legs = Array.isArray(journey?.legs) ? journey.legs.slice(0, 12) : [];
  return {
    totalMinutes: journey?.totalMinutes ?? null,
    totalFare: journey?.totalFare ?? null,
    fareComplete: journey?.fareComplete ?? false,
    walkMeters: journey?.walkMeters ?? null,
    transfers: journey?.transfers ?? null,
    verified: journey?.verified ?? false,
    sample: journey?.sample ?? false,
    lastVerifiedAt: journey?.lastVerifiedAt ?? null,
    legs: legs.map((leg) => ({
      mode: leg.mode,
      routeName: leg.routeName || null,
      board: leg.boardName || null,
      exit: leg.exitName || null,
      fareBdt: leg.fareBdt ?? null,
      minutes: leg.minutes ?? null,
      distanceM: leg.distanceM ?? null,
      verified: leg.verified ?? false,
      source: leg.source || null
    }))
  };
}

export async function explainJourney(journey) {
  if (!aiConfigured()) {
    throw new AiError('Route explanation is not configured. Set ANTHROPIC_API_KEY on the server.', 'AI_NOT_CONFIGURED', 503);
  }
  const facts = pickFacts(journey);
  if (!facts.legs.length) {
    throw new AiError('A valid journey is required for an explanation', 'AI_INVALID_ROUTE', 400);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${BASE_URL}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': API_KEY,
        'anthropic-version': '2023-06-01'
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 500,
        temperature: 0.2,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: `Explain the facts for this route. JSON:\n${JSON.stringify(facts)}`
          }
        ]
      })
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      const message = payload?.error?.message || `AI provider error ${res.status}`;
      throw new AiError(message, 'AI_PROVIDER_ERROR', 502);
    }
    const text = (payload?.content || [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n')
      .trim();
    if (!text) throw new AiError('The explanation service returned no answer', 'AI_EMPTY', 502);
    return { text, provider: PROVIDER, model: MODEL, sample: facts.sample };
  } catch (err) {
    if (err.name === 'AbortError') throw new AiError('The explanation service took too long', 'AI_TIMEOUT', 504);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
