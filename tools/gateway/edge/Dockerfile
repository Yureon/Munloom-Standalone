FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY *.go .
RUN CGO_ENABLED=0 GO111MODULE=off go test -count=1 .
RUN CGO_ENABLED=0 GO111MODULE=off go build -trimpath -ldflags='-s -w' -o /edge .
FROM scratch
COPY --from=build /edge /edge
USER 65532:65532
ENTRYPOINT ["/edge"]
