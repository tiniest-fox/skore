# The skore site: the files in `site/`, served by nginx, with the commit the image was built
# from at `/health`. Build it from the repository root, so `.git` is in the context:
#
#   docker build -f site/Dockerfile .
#
# `Dockerfile.dockerignore` beside this file sends only `site/` and `.git`.

FROM alpine:3.22 AS commit
RUN apk add --no-cache git
WORKDIR /src
COPY .git .git
# `unknown` where `.git` is a worktree's pointer file, or HEAD is not a full sha: never a
# commit the build did not read.
RUN sha=$(git rev-parse --verify HEAD 2>/dev/null) || sha=unknown; \
    printf '%s' "$sha" | grep -Eqx '[0-9a-f]{40}' || sha=unknown; \
    printf '{"commit":"%s"}\n' "$sha" > /health

FROM nginx:1.29-alpine
COPY site/nginx.conf /etc/nginx/conf.d/default.conf
COPY site/index.html site/style.css site/llms.txt site/favicon.svg /usr/share/nginx/html/
COPY --from=commit /health /usr/share/nginx/html/health
