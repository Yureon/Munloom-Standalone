FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY main.go main_test.go .
RUN CGO_ENABLED=0 GO111MODULE=off go test -count=1 .
RUN CGO_ENABLED=0 GO111MODULE=off go build -trimpath -ldflags='-s -w' -o /edge main.go
FROM scratch
COPY --from=build /edge /edge
USER 65532:65532
ENTRYPOINT ["/edge"]
