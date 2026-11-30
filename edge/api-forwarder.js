/**
 * Forwards the API prefix to the backend, and serves everything else from the bundle.
 *
 * The applications ask on their own origin — `fetch('/api/auth/register')`. In local dev the
 * Vite server proxies that to the backend; deployed, a Workers project has no dev server, so
 * without something in front of the bundle those requests would hit the static assets and come
 * back 404. This is that something.
 *
 * The applications call /api on their own origin. Each app's vite.config.ts proxies the same
 * prefix, and so does the nginx configuration in the Dockerfile; all three have to agree.
 *
 * It is deliberately not a backend for frontends. It aggregates nothing, decides nothing and
 * holds no session: it rewrites the host and passes the request through, headers and body
 * untouched, so the bearer token the browser already sends keeps working exactly as it does
 * against the dev proxy. If a BFF is wanted later, this file is where it would start.
 *
 * Because the browser and the API share an origin, there is no CORS here and none needed on the
 * backend for /api — the Worker calls API_ORIGIN server-side, not the browser.
 *
 * API_ORIGIN is the backend base URL, set per Worker environment (see each app's wrangler.jsonc:
 * the top-level value is production, the env.dev override is dev). The backend is a single
 * monolith on AWS, so every app's forwarder points at the same URL within an environment.
 */

/** Kept beside the nginx configuration in the Dockerfile and each app's vite.config.ts. */
const FORWARDED = ['/api/'];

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
      // API_ORIGIN is set but did not answer — the backend is down, still starting, or the URL
      // is wrong. Say so plainly instead of letting it look like an application fault.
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
