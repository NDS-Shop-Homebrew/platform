// JWT HS256 minimal (signature et vérification).
//
// Historiquement porté par `jsonwebtoken` ; on l'implémente ici avec node:crypto
// pour éviter une dépendance côté API.

import { createHmac, timingSafeEqual } from "node:crypto";

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromB64url(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export function signJwt(
  payload: Record<string, unknown>,
  secret: string,
  expiresInSeconds: number,
): string {
  if (!secret) throw new Error("Secret JWT manquant");
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + expiresInSeconds }));
  const unsigned = `${header}.${body}`;
  const signature = b64url(createHmac("sha256", secret).update(unsigned).digest());
  return `${unsigned}.${signature}`;
}

export function verifyJwt<T = Record<string, unknown>>(token: string, secret: string): T | null {
  if (!secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const expected = b64url(
    createHmac("sha256", secret).update(`${parts[0]}.${parts[1]}`).digest(),
  );
  const given = Buffer.from(parts[2]);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;

  try {
    const payload = JSON.parse(fromB64url(parts[1]).toString("utf8"));
    if (typeof payload.exp === "number" && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload as T;
  } catch {
    return null;
  }
}
