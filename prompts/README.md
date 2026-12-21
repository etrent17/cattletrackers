# Agent Prompts for Cattle Trackers Deployment

This directory contains sequenced prompts for deployment work. Phase 4 is the active plan for replacing the Caddy landing origin with a dedicated Express landing image alongside the existing Node/Express app.

## Execution Rules

1. Complete Phase 4 prompts in order. Each prompt lists its dependencies and verification.
2. Keep each agent context below 64k tokens. Provide the assigned prompt and only relevant files or predecessor results. Use rg and focused reads; do not load the entire repository.
3. Run the verification specified by the prompt and report commands, results, and checks not run.
4. Follow the repository's current branch and PR policy. Use main as the target branch.
5. Do not publish or change production routes, delete deployment resources, or modify production data unless the assigned prompt and explicit owner approval authorize it.
6. Do not include secrets, session cookies, contact bodies, or full .env contents in logs or PRs.

## Task Index

### Phase 1: Deployment Architecture
- Prompt 1.5 - Production Compose Configuration
- Prompt 1.6 - Caddy Configuration
- Prompt 1.7 - Private App Exposure
- Prompt 1.8 - Health Checks
- Prompt 1.9 - Persistent Storage
- Prompt 1.10 - Environment Variables Documentation
- Prompt 1.11 - Network Isolation

### Phase 2: Landing Page Functionality and Security
- Prompts 2.1-2.10 - Landing functionality and content
- Prompt 2.11 - Caddy Security Headers (historical; Phase 4 moves landing headers into Express)
- Prompts 2.12-2.13 - Asset policy and contact tests

### Phase 3: Deprecated

Prompts 3.1-3.4 are retained as historical records only. Do not execute their Caddy-based instructions. Phase 4 supersedes them with the split Express landing service and Node/Express app.

- Prompt 3.1 - Deprecated local validation
- Prompt 3.2 - Deprecated staging validation
- Prompt 3.3 - Deprecated tunnel validation
- Prompt 3.4 - Deprecated production cutover

### Phase 4: Split Express Landing and App

Complete in order:

1. Prompt 4.1 - Dedicated Express Landing Image and Contact Bridge (4.x/prompt-4.1-express-landing.md)
2. Prompt 4.2 - Compose, Network Isolation, and Tunnel Routing (4.x/prompt-4.2-compose-tunnel.md)
3. Prompt 4.3 - CI, Documentation, and Deployment Validation (4.x/prompt-4.3-validation-rollout.md)

## Phase 4 Target Architecture

- The VPS-managed tunnel routes landing/www to the landing Express service on loopback port 8080.
- The VPS-managed tunnel routes the app hostname to the existing Node/Express app on loopback port 3000.
- Tunnel software, credentials, provider configuration, and public routes are managed outside this repository.
- The landing service serves only marketing content, health/redirect behavior, and the exact POST /api/contact bridge.
- The main app remains the owner of contact validation and email delivery, authentication, application APIs, and app UI.
- PostgreSQL is reachable only by the main app.
- No Caddy origin remains in active Phase 4 Compose profiles.
- Staging and production publish app and landing ports on loopback only; PostgreSQL has no host port.

Phase 4 does not authorize production cutover. Prompt 4.3 prepares and verifies the rollout; live production route changes require explicit owner approval.

## Verification Reference

Use the Compose files named by the assigned prompt.

    docker compose -f <compose files> config --quiet
    docker compose -f <compose files> up -d --build
    docker compose -f <compose files> ps
    docker compose -f <compose files> logs --tail=100 landing app db

Never print environment files or secrets in command output.
