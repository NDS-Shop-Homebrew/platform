// Session web (cookie signé) et helpers de requête associés.

import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { verifyJwt } from "./jwt.js";

export const SESSION_COOKIE = "nds_session";
export const OAUTH_STATE_COOKIE = "oauth_state";

export interface SessionUser {
  id: string;
  username: string;
}

export function sessionSecret(): string {
  return process.env.SESSION_SECRET || "";
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function siteUrl(c: Context): string {
  return (process.env.SITE_URL || `http://${c.req.header("host") || "localhost"}`).replace(/\/+$/, "");
}

export function frontendUrl(c: Context): string {
  const host = c.req.header("host") || "";
  if (host.includes("localhost")) return process.env.FRONTEND_URL || "http://localhost:5173";
  return (process.env.SITE_URL || "https://db-nds-shop.fr").replace(/\/+$/, "");
}

export function setSessionCookie(c: Context, value: string, maxAge: number): void {
  setCookie(c, SESSION_COOKIE, value, {
    path: "/",
    httpOnly: true,
    secure: isProduction(),
    sameSite: "Lax",
    maxAge,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

export function getSessionUser(c: Context): SessionUser | null {
  const token = getCookie(c, SESSION_COOKIE);
  const secret = sessionSecret();
  if (!token || !secret) return null;
  const payload = verifyJwt<{ id?: string; username?: string }>(token, secret);
  if (!payload?.id) return null;
  return { id: payload.id, username: payload.username || "" };
}

/** IP cliente, en tenant compte du proxy inverse. */
export function clientIp(c: Context): string {
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return c.req.header("x-real-ip") || "unknown";
}
