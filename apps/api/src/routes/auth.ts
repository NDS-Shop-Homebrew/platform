// Authentification Discord (OAuth2) pour le web.
//
// GET  /discord           démarre le flux (redirection)
// GET  /discord/callback  échange le code, pose la session
// GET  /me                utilisateur courant
// POST /logout            efface la session

import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { signJwt, verifyJwt } from "../lib/jwt.js";
import {
  OAUTH_STATE_COOKIE,
  clearSessionCookie,
  frontendUrl,
  getSessionUser,
  isProduction,
  sessionSecret,
  setSessionCookie,
  siteUrl,
} from "../lib/session.js";

const DISCORD_AUTHORIZE = "https://discord.com/oauth2/authorize";
const DISCORD_TOKEN = "https://discord.com/api/oauth2/token";
const DISCORD_ME = "https://discord.com/api/v10/users/@me";

const clientId = () => process.env.DISCORD_OAUTH_CLIENT_ID || "";
const clientSecret = () => process.env.DISCORD_OAUTH_CLIENT_SECRET || "";

const redirectUri = (c: any) =>
  process.env.DISCORD_REDIRECT_URI || `${siteUrl(c)}/api/v1/auth/discord/callback`;

export function createAuthRoutes() {
  const router = new Hono();

  router.get("/discord", (c) => {
    if (!clientId() || !clientSecret() || !sessionSecret()) {
      return c.json({ error: "OAuth Discord non configuré." }, 503);
    }

    const state = signJwt({ csrf: Math.random().toString(36).slice(2) }, sessionSecret(), 300);
    setCookie(c, OAUTH_STATE_COOKIE, state, {
      path: "/api/v1/auth/discord/callback",
      httpOnly: true,
      sameSite: "Lax",
      secure: isProduction(),
      maxAge: 300,
    });

    const url =
      `${DISCORD_AUTHORIZE}?client_id=${clientId()}&response_type=code` +
      `&redirect_uri=${encodeURIComponent(redirectUri(c))}` +
      `&scope=identify&state=${encodeURIComponent(state)}`;
    return c.redirect(url);
  });

  router.get("/discord/callback", async (c) => {
    const code = c.req.query("code");
    const state = c.req.query("state");
    const expected = getCookie(c, OAUTH_STATE_COOKIE);

    try {
      if (!state || state !== expected) return c.json({ error: "État invalide (CSRF)." }, 403);
      if (!code) return c.json({ error: "Code manquant." }, 400);

      const form = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri(c),
        client_id: clientId(),
        client_secret: clientSecret(),
      });
      const tokenResp = await fetch(DISCORD_TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      });
      if (!tokenResp.ok) return c.json({ error: `Échange token Discord: ${tokenResp.status}` }, 502);
      const { access_token } = (await tokenResp.json()) as any;

      const meResp = await fetch(DISCORD_ME, { headers: { Authorization: `Bearer ${access_token}` } });
      if (!meResp.ok) return c.json({ error: `Profil Discord: ${meResp.status}` }, 502);
      const me = (await meResp.json()) as any;

      const session = signJwt(
        { id: me.id, username: me.username || me.global_name || "Discord" },
        sessionSecret(),
        7 * 24 * 3600,
      );
      setSessionCookie(c, session, 7 * 24 * 3600);
      return c.redirect(`${frontendUrl(c)}/request`);
    } catch (err) {
      console.error("OAuth callback:", err);
      return c.json({ error: "Erreur de connexion." }, 500);
    }
  });

  router.get("/me", (c) => {
    const user = getSessionUser(c);
    if (!user) return c.json({ loggedIn: false, user: null });
    return c.json({ loggedIn: true, user: { id: user.id, username: user.username } });
  });

  router.post("/logout", (c) => {
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  return router;
}
