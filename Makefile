.PHONY: build rust-wasm

build:
	docker compose build munloom

rust-wasm:
	docker buildx build --target rust-artifacts --output type=local,dest=. .
