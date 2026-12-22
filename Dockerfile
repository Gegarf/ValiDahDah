# Build the embedded web interface, then the standalone Go executable.
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.web.json vite.config.ts ./
COPY web/ web/
COPY public/ public/
RUN npm run build:web

FROM --platform=$BUILDPLATFORM golang:1.26.12-bookworm AS build
ARG TARGETOS
ARG TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go schema.sql ./
COPY --from=web /src/dist/web dist/web
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -buildvcs=false -trimpath -ldflags="-s -w" -o /out/validahdah .

FROM debian:bookworm-slim
LABEL org.opencontainers.image.source="https://github.com/Gegarf/ValiDahDah"
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 validahdah \
    && useradd --uid 10001 --gid validahdah --no-create-home --shell /usr/sbin/nologin validahdah \
    && install -d -m 0700 -o validahdah -g validahdah /var/lib/validahdah-go /var/lib/validahdah-go/data
COPY --from=build /out/validahdah /usr/local/bin/validahdah
COPY THIRD_PARTY_LICENSES/ /usr/share/doc/validahdah/licenses/
WORKDIR /opt/validahdah
ENV HOST=0.0.0.0 \
    PORT=8088 \
    PUBLIC_URL="" \
    DATA_DIR=/var/lib/validahdah-go/data \
    UPDATE_ENABLED=0
USER 10001:10001
EXPOSE 8088
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS --noproxy '*' --max-time 3 "http://127.0.0.1:${PORT}/health" || exit 1
ENTRYPOINT ["/usr/local/bin/validahdah"]
