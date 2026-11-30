# One image recipe for all four applications: pass the workspace name as a build argument.
#
# Cloudflare Pages is where these normally go, and Pages needs no image at all — it serves the
# built files. This exists for the two cases Pages does not cover:
#
#   * running the whole system on one box, where the applications sit beside the services and
#     nothing depends on Cloudflare being reachable;
#   * the end-to-end suite, which wants the built bundle rather than the dev server, because a
#     dev server and a deployed site fail in different ways.
#
# The applications ask for /api on their own origin. The dev server proxies that and Pages has
# edge/api-forwarder.js; here it is nginx, configured below. All three do the same job, so the
# application needs no knowledge of which one is in front of it.

# ---------------------------------------------------------------- build
FROM node:20-alpine AS build
RUN corepack enable
WORKDIR /build

# The manifests first, so the install layer survives a change to the source.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/ui/package.json packages/ui/
COPY apps/customer-web/package.json apps/customer-web/
COPY apps/banker-web/package.json apps/banker-web/
COPY apps/loan-ops-web/package.json apps/loan-ops-web/
COPY e2e/package.json e2e/
RUN pnpm install --frozen-lockfile

COPY . .

# Vite writes these into the bundle, so they are decided here and not at run time. The API's
# address is deliberately absent: the application asks its own origin and nginx forwards it.
ARG APP
ARG VITE_KEYCLOAK_URL=http://localhost:8080
ARG VITE_KEYCLOAK_REALM=lendflow
ARG VITE_MAILPIT_URL=http://localhost:8025
ARG VITE_BANKER_URL=http://localhost:5102
ENV VITE_API_MOCK=off \
    VITE_AUTH_MODE=keycloak \
    VITE_KEYCLOAK_URL=${VITE_KEYCLOAK_URL} \
    VITE_KEYCLOAK_REALM=${VITE_KEYCLOAK_REALM} \
    VITE_KEYCLOAK_CLIENT_ID=lendflow-${APP} \
    VITE_MAILPIT_URL=${VITE_MAILPIT_URL} \
    VITE_BANKER_URL=${VITE_BANKER_URL}
RUN pnpm --filter "@lendflow/${APP}" build \
 && cp -r "apps/${APP}/dist" /dist

# ---------------------------------------------------------------- the image itself
FROM nginx:1.27-alpine
ARG APP
ARG GIT_SHA=unknown
ARG BUILD_TIME=unknown
LABEL org.opencontainers.image.title="lendflow-${APP}" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.created="${BUILD_TIME}"

COPY --from=build /dist /usr/share/nginx/html

# API_ORIGIN is substituted into the configuration when the container starts, by the entrypoint
# nginx's own image already runs over /etc/nginx/templates. That keeps one image usable against a
# stack on this machine, on a box, or behind a tunnel, without rebuilding it.
ENV API_ORIGIN=http://customer-api:8101

# Asks nginx's own entrypoint to read the machine's nameservers out of /etc/resolv.conf into
# NGINX_LOCAL_RESOLVERS, which the resolver directive below then uses. It is off by default in
# that image, so without this the directive would be filled in with nothing and nginx would
# refuse the configuration. Reading resolv.conf is what makes the image work unchanged on a
# Docker network, on a plain host and on ECS.
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
COPY <<'CONF' /etc/nginx/templates/default.conf.template
server {
    listen 8080;
    server_name _;
    root /usr/share/nginx/html;

    # The application is a single page: a deep link such as /app/loans/apply is not a file on
    # disk, so anything that is not a file falls back to index.html for the router to read.
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Built assets carry a content hash in their names, so they can be cached forever. index.html
    # must not be, or a deploy would not reach anyone still holding the old one.
    #
    # One header, written out in full. `expires 1y` would emit a second Cache-Control of its own
    # and the client would be handed two of them.
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
    }
    location = /index.html {
        add_header Cache-Control "no-store";
    }

    # Names are looked up per request, not once at startup. Written as a literal host,
    # proxy_pass resolves at startup and nginx refuses to start at all if the name does not
    # resolve yet — so a frontend container started before the services, or pointed at a tunnel
    # that is down, would exit instead of coming up and answering 502. The services are started
    # and destroyed independently of this container, so that ordering cannot be relied on.
    resolver ${NGINX_LOCAL_RESOLVERS} valid=10s ipv6=off;

    # Same job as the dev server's proxy and as edge/api-forwarder.js on Pages: the service is
    # reached on the same origin the browser already trusts, so there is no CORS to configure and
    # the bearer token travels unchanged.
    #
    # The applications call /api on their own origin; forward it to the services. See each app's
    # vite.config.ts, whose dev proxy forwards the same prefix.
    location /api/ {
        # A variable here is what defers the lookup to request time. It also stops proxy_pass
        # appending the matched location, hence $request_uri, which carries the path and the
        # query string exactly as the browser sent them.
        set $api_origin "${API_ORIGIN}";
        proxy_pass $api_origin$request_uri;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # An eKYC photo or a bank statement is larger than nginx allows by default, and the
        # services accept up to 25 MB.
        client_max_body_size 25m;
        proxy_read_timeout 60s;
    }

    location = /healthz {
        access_log off;
        return 200 "ok\n";
    }
}
CONF

EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
