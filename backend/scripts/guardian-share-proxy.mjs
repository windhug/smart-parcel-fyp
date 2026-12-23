import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, request as requestUpstream } from "node:http";

const shareCookie = "__Host-guardian-invite";
const residentCookie = "resident_session";
const practiceCookie = "__Host-guardian-practice";
const practiceEvents = "/api/courier/session/events";
const practiceQr = "/api/courier/verify-qr";
const practiceWrites = /^\/api\/(?:courier\/(?:verify|verify-qr|session\/events)|collection-sessions\/[a-z0-9_-]+\/events)$/;
const keyPattern = /^[A-Za-z0-9_-]{43}$/;
const reads = /^\/api\/(?:auth\/session|device-state|profile|notifications|parcels(?:\/[a-z0-9_-]+)?|courier\/(?:device-mode|live-display|delivery-qr\/[a-zA-Z0-9_-]{32}))$/;
const writes = /^\/api\/(?:profile\/telegram|auth\/(?:register|login|logout|forgot-password|reset-password)|parcels(?:\/[a-z0-9_-]+\/collection(?:\/confirm)?)?|notifications\/read-all|courier\/(?:delivery-qr(?:\/[a-zA-Z0-9_-]{32}\/cancel)?|read-tracking-photo))$/;
const updates = /^\/api\/(?:profile|notifications\/[a-z0-9_-]+\/read)$/;
const deletes = /^\/api\/parcels\/[a-z0-9_-]+$/;
const pages = new Set(["/", "/courier", "/parcel-guardian-mark.svg", "/robots.txt"]);
const invitePage = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Parcel Guardian</title><p id="status" role="status">Opening Parcel Guardian…</p>
<script src="/join.js" defer></script></html>`;
const inviteScript = `
  const key = location.hash.slice(1);
  history.replaceState(null, "", "/join");
  async function openGuardian() {
    if (!/^[A-Za-z0-9_-]{43}$/.test(key)) throw new Error();
    const response = await fetch("/join", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }) });
    if (!response.ok) throw new Error();
    location.replace("/");
  }
  openGuardian().catch(() => {
    document.querySelector("#status").textContent = "Open the invitation link sent by the box owner.";
  });`;

function allowed(method, path, practice) {
  if (practice) {
    if (method === "POST" && practiceWrites.test(path)) return true;
    if (path.startsWith("/api/courier/") && path !== "/api/courier/device-mode") return false;
    if (["/api/profile/telegram", "/api/auth/forgot-password", "/api/auth/reset-password"].includes(path)) return false;
  }
  if (method === "GET" || method === "HEAD") {
    return pages.has(path) || /^\/assets\/[a-z0-9._-]+$/i.test(path) ||
      path === "/assets/tracking-ocr-v6/eng.traineddata.gz" || reads.test(path);
  }
  return (method === "POST" && writes.test(path)) || (method === "PATCH" && updates.test(path)) ||
    (method === "DELETE" && deletes.test(path));
}

function readCookie(request, name) {
  return request.headers.cookie?.split(";").map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith(name + "="))?.slice(name.length + 1);
}

function matchesKey(value, expected) {
  return typeof value === "string" && keyPattern.test(value) &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

function reject(response, status, code, message) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify({ error: { code, message } }));
}

async function readBody(request, maximum) {
  const length = Number(request.headers["content-length"] ?? 0);
  if (request.headers["transfer-encoding"] || length > maximum) return null;
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

export function createGuardianShareProxy({ publicOrigin, inviteKey, ownerEmail, checkId, upstreamPort = 3000, rehearsalId }) {
  if (rehearsalId !== undefined && !/^[a-f0-9]{32}$/.test(rehearsalId)) {
    throw new Error("A valid practice session is required.");
  }
  const origin = new URL(publicOrigin);
  if (origin.protocol !== "https:" || origin.origin !== publicOrigin || !keyPattern.test(inviteKey)) {
    throw new Error("The share requires a fixed HTTPS origin and a valid invitation key.");
  }
  const localOrigin = `http://127.0.0.1:${upstreamPort}`;
  const scope = rehearsalId ? "practice:" + rehearsalId : "guardian-share-v1";
  const sessionKey = createHmac("sha256", inviteKey).update(scope).digest("base64url");
  const browserSession = rehearsalId ? practiceCookie : residentCookie;
  const localOwner = ownerEmail?.trim().toLowerCase();
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (incoming, outgoing) => {
    void handle(incoming, outgoing).catch(() => {
      if (outgoing.headersSent) outgoing.destroy();
      else reject(outgoing, 502, "SHARE_UNAVAILABLE", "The local Guardian app could not confirm the request.");
    });
  });

  async function handle(incoming, outgoing) {
    outgoing.setHeader("Cache-Control", "no-store");
    outgoing.setHeader("Referrer-Policy", "no-referrer");
    outgoing.setHeader("X-Content-Type-Options", "nosniff");
    outgoing.setHeader("X-Frame-Options", "DENY");
    if (incoming.headers.host !== origin.host || !incoming.url?.startsWith("/") || incoming.url.startsWith("//")) {
      return reject(outgoing, 400, "INVALID_SHARE_REQUEST", "Use the Guardian invitation URL.");
    }
    const { pathname, search, origin: requestOrigin } = new URL(incoming.url, publicOrigin);
    if (requestOrigin !== publicOrigin) {
      return reject(outgoing, 400, "INVALID_SHARE_REQUEST", "Use the Guardian invitation URL.");
    }
    const method = incoming.method;
    const sameOrigin = incoming.headers.origin === publicOrigin && incoming.headers["sec-fetch-site"] !== "cross-site";
    if (method === "GET" && (pathname === "/join" || pathname === "/join.js")) {
      outgoing.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'");
      if (pathname === "/join" && checkId) outgoing.setHeader("X-Guardian-Share-Check", checkId);
      outgoing.writeHead(200, { "Content-Type": pathname === "/join" ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8" });
      return outgoing.end(pathname === "/join" ? invitePage : inviteScript);
    }
    if (method === "POST" && pathname === "/join") {
      if (!sameOrigin) return reject(outgoing, 403, "INVITE_REQUIRED", "Open the Guardian invitation link.");
      const body = await readBody(incoming, 256);
      let key;
      try { key = body && JSON.parse(body).key; } catch { /* Invalid invitations receive the same response. */ }
      if (!matchesKey(key, inviteKey)) return reject(outgoing, 403, "INVITE_REQUIRED", "Open the Guardian invitation link.");
      outgoing.writeHead(204, { "Set-Cookie": `${shareCookie}=${sessionKey}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800` });
      return outgoing.end();
    }
    if (!matchesKey(readCookie(incoming, shareCookie), sessionKey)) {
      return reject(outgoing, 403, "INVITE_REQUIRED", "Open the invitation link sent by the box owner.");
    }
    // Reopening the invitation in a second tab changes cookies for the whole
    // browser. Bind API calls to the page that actually initiated them as well.
    if (pathname.startsWith("/api/") && incoming.headers["x-guardian-rehearsal"] !== rehearsalId) {
      return reject(outgoing, 409, "MODE_CHANGED", "This session ended. Open the invitation link again.");
    }
    if (!allowed(method, pathname, !!rehearsalId)) {
      return reject(outgoing, 404, "SHARE_ROUTE_UNAVAILABLE", "This action is unavailable through this link.");
    }
    const writing = method === "POST" || method === "PATCH" || method === "DELETE";
    if ((writing && !sameOrigin) || (pathname.startsWith("/api/") && incoming.headers["sec-fetch-site"] === "cross-site")) {
      return reject(outgoing, 403, "INVALID_SHARE_ORIGIN", "Open the Guardian sharing website before using the app.");
    }
    let body = writing ? await readBody(incoming, 256 * 1024) : null;
    if (writing && !body) return reject(outgoing, 413, "REQUEST_TOO_LARGE", "The request is too large.");
    let data;
    const card = rehearsalId && pathname === practiceQr;
    if (card) {
      if (incoming.headers["content-type"] !== "image/png" || incoming.headers["content-encoding"] ||
          !body?.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
        return reject(outgoing, 415, "INVALID_CARD", "Choose a practice QR card in PNG format.");
      }
    } else if (body?.length) {
      const json = /^application\/json(?:\s*;\s*charset\s*=\s*"?utf-8"?)?$/i.test(incoming.headers["content-type"] ?? "");
      if (!json || incoming.headers["content-encoding"]) {
        return reject(outgoing, 415, "UNSUPPORTED_CONTENT", "Submit changes using the Guardian app.");
      }
      try { data = JSON.parse(body.toString("utf8").replace(/^\uFEFF/, "")); }
      catch { return reject(outgoing, 400, "INVALID_JSON", "Submit changes using the Guardian app."); }
      body = Buffer.from(JSON.stringify(data), "utf8");
    }
    if (localOwner && method === "POST" && ["/api/auth/login", "/api/auth/register", "/api/auth/forgot-password"].includes(pathname)) {
      const email = data?.email;
      if (typeof email === "string" && email.trim().toLowerCase() === localOwner) {
        return reject(outgoing, 403, "LOCAL_OWNER_ONLY", "Use the computer connected to the box for the owner account.");
      }
    }
    const headers = { host: `127.0.0.1:${upstreamPort}` };
    for (const name of ["accept", "content-type", "if-none-match", "if-modified-since"]) {
      if (incoming.headers[name]) headers[name] = incoming.headers[name];
    }
    if (rehearsalId) {
      headers["x-guardian-rehearsal"] = rehearsalId;
      if (pathname === practiceEvents) {
        const access = incoming.headers["x-access-session-token"];
        if (typeof access === "string" && keyPattern.test(access)) headers["x-access-session-token"] = access;
      }
    }
    if (!rehearsalId) headers["x-guardian-live-share"] = "1";
    const session = readCookie(incoming, browserSession);
    if (session && keyPattern.test(session)) headers.cookie = `${residentCookie}=${session}`;
    if (writing) {
      headers.origin = localOrigin;
      headers["content-length"] = body.length;
      if (body.length) headers["content-type"] = card ? "image/png" : "application/json";
    }
    const upstream = requestUpstream({ hostname: "127.0.0.1", port: upstreamPort, method,
      path: pathname + search, headers, timeout: 12_000 }, response => {
      const forwarded = {};
      for (const name of ["content-type", "content-length", "content-encoding", "etag", "last-modified"]) {
        if (response.headers[name] !== undefined) forwarded[name] = response.headers[name];
      }
      if (response.headers["set-cookie"]) {
        forwarded["set-cookie"] = response.headers["set-cookie"]
          .filter(cookie => cookie.startsWith(residentCookie + "="))
          .map(cookie => browserSession + cookie.slice(residentCookie.length))
          .map(cookie => /(?:^|;)\s*Secure(?:;|$)/i.test(cookie) ? cookie : cookie + "; Secure");
      }
      outgoing.writeHead(response.statusCode ?? 502, forwarded);
      response.on("error", () => outgoing.destroy());
      response.pipe(outgoing);
    });
    upstream.on("timeout", () => upstream.destroy(new Error("Local application timeout.")));
    upstream.on("error", () => {
      if (outgoing.headersSent) outgoing.destroy();
      else reject(outgoing, 502, "SHARE_UNAVAILABLE", "The local Guardian app could not confirm the request.");
    });
    outgoing.on("close", () => upstream.destroy());
    upstream.end(body ?? undefined);
  }
  return server;
}
