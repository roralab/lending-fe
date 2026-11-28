/**
 * Forwards the API prefixes to the services, and serves everything else from the bundle.
 *
 * The applications ask on their own origin — `fetch('/api/auth/register')` — and the Vite dev
 * server proxies that to the Java service. Cloudflare Pages has no dev server, so without
 * something in front of the bundle those requests would hit Pages and come back 404. This is
 * that something.
 *
 * Two prefixes, because the applications use two: the three customer-facing applications call
 * /api, and lab-web calls /lab and nothing else. Each app's vite.config.ts proxies the same
 * prefixes, and so does the nginx configuration in the Dockerfile; all three have to agree.
 *
 * It is deliberately not a backend for frontends. It aggregates nothing, decides nothing and
 * holds no session: it rewrites the host and passes the request through, headers and body
 * untouched, so the bearer token the browser already sends keeps working exactly as it does
 * against the dev proxy. If a BFF is wanted later, this file is where it would start.
 *
 * Because the browser and the API share an origin, there is no CORS here and none needed on the
 * services.
 *
 * API_ORIGIN is set per Pages project and points at the Cloudflare Tunnel hostname, not at the
 * box: the EC2 instance is created and destroyed every session and its address changes with it,
 * while the tunnel hostname does not.
 */

/** Kept beside the nginx configuration in the Dockerfile and each app's vite.config.ts. */
const FORWARDED = ['/api/', '/lab/'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const forApi = FORWARDED.some((prefix) => url.pathname.startsWith(prefix));
    if (!forApi) {
      // Everything else is the built application. ASSETS already understands single-page
      // routing, so a deep link such as /app/loans/apply resolves to index.html.
      return env.ASSETS.fetch(request);
    }

    if (!env.API_ORIGIN) {
      return new Response(
        `API_ORIGIN is not set on this project, so ${url.pathname} goes nowhere.`,
        { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } },
      );
    }

    const target = new URL(url.pathname + url.search, env.API_ORIGIN);
    // Rebuilding the Request rather than editing the URL keeps the method, the headers and the
    // body as they were, which matters for the multipart uploads.
    const forwarded = new Request(target, request);
    forwarded.headers.set('X-Forwarded-Host', url.host);

    try {
      return await fetch(forwarded);
    } catch (e) {
      // The box is destroyed between sessions, so an unreachable origin is the ordinary case,
      // not an incident. Say so plainly instead of letting it look like an application fault.
      return new Response(
        JSON.stringify({
          code: 'API_UNREACHABLE',
          message: 'The bank services are not running. Start the stack and try again.',
          detail: String(e),
        }),
        { status: 502, headers: { 'content-type': 'application/json' } },
      );
    }
  },
};
