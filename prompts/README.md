# Agent Prompts for Landing Container Production Deployment

This directory contains fine-grained prompts for AI agents to execute the production landing container deployment plan sequentially. Each prompt corresponds to one numbered task from the plan.

## Execution Rules

1. **One branch per task**: Create a new branch from `main` for each prompt (e.g., `prompt/1.5-production-compose-config`)
2. **Dependencies must be satisfied**: Check the `depends_on` field in each prompt before starting
3. **Verification required**: Each prompt includes verification steps that must pass before marking complete
4. **PR required**: Open a pull request for each completed task; merge only after review
5. **Sequential execution**: Tasks within each part must be done in order; Parts 1→2→3

## Task Index

### Part 1: Deployment Architecture (7 tasks)
- [ ] **Prompt 1.5** - Production Compose Configuration (`prompt-1.5-production-compose.md`)
- [ ] **Prompt 1.6** - Caddy Configuration (`prompt-1.6-caddy-config.md`)
- [ ] **Prompt 1.7** - Private App Exposure (`prompt-1.7-private-app-exposure.md`)
- [ ] **Prompt 1.8** - Health Checks (`prompt-1.8-health-checks.md`)
- [ ] **Prompt 1.9** - Persistent Storage (`prompt-1.9-persistent-storage.md`)
- [ ] **Prompt 1.10** - Environment Variables Documentation (`prompt-1.10-env-vars.md`)
- [ ] **Prompt 1.11** - Network Isolation (`prompt-1.11-network-isolation.md`)

### Part 2: Landing Page Functionality & Security (13 tasks)
- [ ] **Prompt 2.1** - Externalize Landing JavaScript (`prompt-2.1-externalize-js.md`) *[Already done - landing.js exists]*
- [ ] **Prompt 2.2** - Contact Form POST /api/contact (`prompt-2.2-contact-form-api.md`)
- [ ] **Prompt 2.3** - Contact Submission Destination (`prompt-2.3-contact-destination.md`)
- [ ] **Prompt 2.4** - Server-Side Field Validation (`prompt-2.4-field-validation.md`)
- [ ] **Prompt 2.5** - Field Length Limits (`prompt-2.5-field-length-limits.md`)
- [ ] **Prompt 2.6** - Abuse Protection (`prompt-2.6-abuse-protection.md`)
- [ ] **Prompt 2.7** - Explicit Response Codes (`prompt-2.7-response-codes.md`)
- [ ] **Prompt 2.8** - Backend-Confirmed Success (`prompt-2.8-backend-confirmed-success.md`)
- [ ] **Prompt 2.9** - Verify Production Links (`prompt-2.9-verify-links.md`)
- [ ] **Prompt 2.10** - Replace Placeholder Content (`prompt-2.10-placeholder-content.md`)
- [ ] **Prompt 2.11** - Caddy Security Headers (`prompt-2.11-caddy-security-headers.md`)
- [ ] **Prompt 2.12** - CDN vs Local Assets (`prompt-2.12-cdn-vs-local.md`)
- [ ] **Prompt 2.13** - Automated Contact Form Tests (`prompt-2.13-contact-tests.md`)

### Part 3: Validation, Deploy, Cutover
- [ ] **Prompt 3.1** - Local Validation (`prompt-3.1-local-validation.md`)
- [ ] **Prompt 3.2** - Staging Validation (`prompt-3.2-staging-validation.md`)
- [ ] **Prompt 3.3** - Cloudflare Tunnel Validation (`prompt-3.3-tunnel-validation.md`)
- [ ] **Prompt 3.4** - Production Cutover (`prompt-3.4-production-cutover.md`)

## Branch Naming Convention

```
prompt/<task-number>-<short-description>
```

Examples:
- `prompt/1.5-production-compose-config`
- `prompt/2.2-contact-form-api`
- `prompt/3.1-local-validation`

## Verification Commands Reference

```bash
# Validate Compose config
docker compose -f docker-compose.yml -f docker-compose.prod.yml config

# Build and start
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# Check status
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps

# View logs
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs --tail=100

# Health checks
curl -f http://localhost:3000/api/health
curl -f http://localhost:80/health

# Test endpoints
curl -I http://localhost/
curl -I http://localhost/login.html
```