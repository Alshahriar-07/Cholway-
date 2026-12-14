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

const SYSTEM_PROMPT = `তুমি CHOLWAY অ্যাপের বাংলা রুট ব্যাখ্যাকারী।
নিয়ম:
১. শুধু দেওয়া JSON তথ্য ব্যবহার করবে। নতুন স্টপ, রুট, ভাড়া, সময়, ড্রাইভার বা অবস্থান বানাবে না।
২. কোনো তথ্য না থাকলে "তথ্য নেই" লিখবে। নমুনা তথ্য হলে "নমুনা" বলবে।
৩. রুট বদলাবে না, নতুন রুট সুপারিশ করবে না, সংখ্যা বদলাবে না।
৪. সংক্ষিপ্ত, সহজ বাংলায় ৩–৫ বাক্য লিখবে। ভাড়া ও সময় JSON-এ যেভাবে আছে সেভাবেই বলবে।
৫. শুরুতে বা শেষে কোনো ভূমিকা বা বিজ্ঞাপন নয়।`;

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
    throw new AiError('AI ব্যাখ্যা কনফিগার করা হয়নি। ANTHROPIC_API_KEY সেট করুন।', 'AI_NOT_CONFIGURED', 503);
  }
  const facts = pickFacts(journey);
  if (!facts.legs.length) {
    throw new AiError('ব্যাখ্যা করার জন্য বৈধ রুট দরকার', 'AI_INVALID_ROUTE', 400);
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
            content: `এই রুটের তথ্য ব্যাখ্যা করো। JSON:\n${JSON.stringify(facts)}`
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
    if (!text) throw new AiError('AI কোনো উত্তর দেয়নি', 'AI_EMPTY', 502);
    return { text, provider: PROVIDER, model: MODEL, sample: facts.sample };
  } catch (err) {
    if (err.name === 'AbortError') throw new AiError('AI সাড়া দিতে দেরি করছে', 'AI_TIMEOUT', 504);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
