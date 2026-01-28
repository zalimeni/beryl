.PHONY: build test lint run clean help

# Default target
all: lint test build

## build: Build the application
build:
	go build -o bin/server ./cmd/server

## test: Run tests
test:
	go test ./...

## test-race: Run tests with race detection
test-race:
	go test -race ./...

## test-cover: Run tests with coverage
test-cover:
	go test -coverprofile=coverage.out ./...
	go tool cover -html=coverage.out -o coverage.html

## lint: Run golangci-lint
lint:
	golangci-lint run

## run: Run the server
run:
	go run ./cmd/server

## clean: Remove build artifacts
clean:
	rm -rf bin/
	rm -f coverage.out coverage.html

## tidy: Tidy and verify dependencies
tidy:
	go mod tidy
	go mod verify

## help: Show this help
help:
	@echo "Available targets:"
	@sed -n 's/^##//p' $(MAKEFILE_LIST) | column -t -s ':' | sed 's/^/ /'
