FROM --platform=${BUILDPLATFORM} node:alpine as frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM --platform=${BUILDPLATFORM} golang:alpine as compiler
ARG TARGETOS
ARG TARGETARCH
ARG VERSION=dev
ENV CGO_ENABLED=0

WORKDIR /go/src/storm

COPY . .
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

RUN GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build -ldflags="-s -w -X github.com/relvacode/storm.Version=${VERSION}-$(date -u +%Y%m%d.%H%M)" github.com/relvacode/storm/cmd/storm


FROM --platform=${TARGETPLATFORM} alpine
COPY --from=compiler /go/src/storm/storm /usr/bin/storm

ENTRYPOINT ["/usr/bin/storm"]
