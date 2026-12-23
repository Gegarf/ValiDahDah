# Build the embedded web interface, then the standalone Go executable.
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY web/ web/
RUN npm run build:web

FROM --platform=$BUILDPLATFORM golang:1.26.12-bookworm AS build
ARG TARGETOS
ARG TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY backend/*.go backend/
COPY backend/migrations/ backend/migrations/
COPY --from=web /src/backend/dist/web backend/dist/web
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -buildvcs=false -trimpath -ldflags="-s -w" -o /out/vali ./backend

FROM debian:bookworm-slim
LABEL org.opencontainers.image.source="https://github.com/Gegarf/Vali"
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 vali \
    && useradd --uid 10001 --gid vali --no-create-home --shell /usr/sbin/nologin vali \
    && install -d -m 0700 -o vali -g vali /var/lib/vali-go /var/lib/vali-go/data
COPY --from=build /out/vali /usr/local/bin/vali
COPY THIRD_PARTY_LICENSES/ /usr/share/doc/vali/licenses/
WORKDIR /opt/vali
ENV HOST=0.0.0.0 \
    PORT=8088 \
    PUBLIC_URL="" \
    DATA_DIR=/var/lib/vali-go/data
USER 10001:10001
EXPOSE 8088
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS --noproxy '*' --max-time 3 "http://127.0.0.1:${PORT}/health" || exit 1
ENTRYPOINT ["/usr/local/bin/vali"]
