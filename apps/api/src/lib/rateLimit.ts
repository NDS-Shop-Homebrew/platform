// Limitation de débit en mémoire, par IP.
//
// Suffisant pour une instance unique ; à remplacer par un stockage partagé si
// l'API est répliquée.

import type { Context, Next } from "hono";
import { clientIp } from "./session.js";

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
}

export function createRateLimiter({ windowMs, max, message }: RateLimitOptions) {
  const hits = new Map<string, number[]>();

  return async (c: Context, next: Next) => {
    const key = clientIp(c);
    const now = Date.now();

    // Garde-fou mémoire : purge complète si la table devient trop grande.
    if (hits.size > 10_000) hits.clear();

    const recent = (hits.get(key) || []).filter((time) => now - time < windowMs);
    if (recent.length >= max) {
      return c.json({ error: message || "Trop de requêtes. Réessaie plus tard." }, 429);
    }

    recent.push(now);
    hits.set(key, recent);
    return next();
  };
}
