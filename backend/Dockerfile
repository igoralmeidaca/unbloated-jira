FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /server ./cmd/server

FROM alpine:3.23
RUN apk add --no-cache ca-certificates
WORKDIR /app
COPY --from=build /server /app/server
ENV DATA_DIR=/app/data PORT=8080 GIN_MODE=release
EXPOSE 8080
ENTRYPOINT ["/app/server"]
