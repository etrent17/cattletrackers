> **DEPRECATED — DO NOT EXECUTE.** Phase 4 (prompts/4.x) supersedes this Caddy-based procedure with a dedicated Express landing image and the existing Node/Express app. These 3.x instructions are retained for historical reference only.

# Prompt 3.4: Production Cutover

## Task
Execute production cutover with backup, rollback, and monitoring procedures.

## Dependencies
- **Prompt 3.3** (Cloudflare Tunnel Validation) - tunnel validated

## Context
- Final step: switch production traffic to new deployment
- Must have rollback plan tested and documented
- Monitor after cutover

## Files to Create/Modify
- `DEPLOYMENT_INVENTORY.md` (record all production details)
- `ROLLBACK_PROCEDURES.md` (documented rollback commands)
- Update `docs/deployment.md` with final topology

## Requirements

### 1. Pre-Cutover Backup & Inventory
Record all current production state:

```bash
# Create deployment inventory
cat > DEPLOYMENT_INVENTORY.md <<'EOF'
# Production Deployment Inventory
Date: $(date -u +"%Y-%m-%dT%H:%M:%SZ")
Git Commit: $(git rev-parse HEAD)

## Compose Project
Project Name: cattletrackers
Services: app, db, caddy, cloudflared

## Image Digests
App: $(docker images --digests cattletrackers_app | tail -n +2 | awk '{print $3}')
Caddy: $(docker images --digests caddy:2-alpine | tail -n +2 | awk '{print $3}')
Cloudflared: $(docker images --digests cloudflare/cloudflared:latest | tail -n +2 | awk '{print $3}')
PostgreSQL: $(docker images --digests postgres:16-alpine | tail -n +2 | awk '{print $3}')

## Volumes
$(docker volume ls --filter name=cattletrackers)

## Networks
$(docker network ls --filter name=cattletrackers)

## DNS Records
- example.com → Cloudflare Tunnel
- www.example.com → Cloudflare Tunnel  
- app.example.com → Cloudflare Tunnel

## Tunnel Routes
Tunnel ID: <from Cloudflare>
Ingress Rules: example.com, www.example.com, app.example.com → http://caddy:80

## Environment Variables
$(grep -v '^#' .env | grep -v '^$')

## Backup Commands
Backup: ./scripts/backup.sh
Restore: ./scripts/restore.sh <backup-file>

## Rollback Commands
EOF
```

### 2. Rollback Procedures (`ROLLBACK_PROCEDURES.md`)
```markdown
# Rollback Procedures

## Scenario 1: Revert to Previous App Route (Immediate)
If new deployment has critical issues:

```bash
# 1. Stop new deployment
docker compose -f docker-compose.yml -f docker-compose.prod.yml down

# 2. Restore previous Cloudflare Tunnel routes
# In Cloudflare Dashboard: Point example.com, www.example.com back to old origin
# OR: Keep Tunnel but update ingress to old Caddy config

# 3. Start old deployment (if using separate compose)
docker compose -f docker-compose.yml -f docker-compose.old.yml up -d

# 4. Verify
curl -f https://example.com/  # Should serve old landing
curl -f https://app.example.com/api/health  # Should work
```

## Scenario 2: Database Rollback (If schema changed)
```bash
# 1. Stop app
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop app

# 2. Restore database
./scripts/restore.sh backups/cattle-<timestamp>.dump --yes

# 3. Start app
docker compose -f docker-compose.yml -f docker-compose.prod.yml start app
```

## Scenario 3: Full Infrastructure Rollback
```bash
# 1. Revert DNS/Tunnel to previous state
# 2. Restore all volumes from backup
# 3. Deploy previous known-good commit
git checkout <previous-tag>
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

## Rollback Verification Checklist
- [ ] Landing page loads on example.com
- [ ] App login works on app.example.com
- [ ] Demo flow works
- [ ] Contact form works
- [ ] Database accessible
- [ ] No errors in logs
```

### 3. Cutover Procedure
```bash
# 1. Final verification of staging
# All Prompt 3.3 checks pass

# 2. Record current state (DEPLOYMENT_INVENTORY.md)

# 3. Deploy production (if not already running)
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 4. Verify production deployment
# Run all Prompt 3.3 verification steps

# 5. Switch DNS/Tunnel routes
# In Cloudflare: Update ingress to point production hostnames to new tunnel
# OR: If using same tunnel, ensure ingress rules are correct

# 6. Wait for DNS propagation (if changed)
# Usually instant with Cloudflare

# 7. Run cutover verification
curl -f https://example.com/
curl -f https://www.example.com/  # redirects
curl -f https://app.example.com/api/health
curl -f https://app.example.com/login.html

# 8. Test critical user flows
# - Landing page load
# - Contact form submission
# - Demo start
# - User login
# - Dashboard access

# 9. Monitor for 30 minutes
# Watch logs: docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f
# Check error rates, response times

# 10. If issues: EXECUTE ROLLBACK (see ROLLBACK_PROCEDURES.md)
# If stable: proceed to cleanup
```

### 4. Post-Cutover Cleanup
```bash
# 1. Remove old routes (after confirming stable for 24-48 hours)
# Cloudflare: Remove old ingress rules

# 2. Remove old deployment resources
docker compose -f docker-compose.yml -f docker-compose.old.yml down -v

# 3. Clean up old images
docker image prune -f

# 4. Update documentation
# - docs/deployment.md with final topology
# - docs/roadmap.md with completion
# - DEPLOYMENT_INVENTORY.md finalized

# 5. Tag release
git tag -a v1.0.0-landing -m "Production landing container deployment"
git push origin v1.0.0-landing
```

## Acceptance Criteria
- [ ] `DEPLOYMENT_INVENTORY.md` created with all details
- [ ] `ROLLBACK_PROCEDURES.md` documented and tested
- [ ] Backup created before cutover
- [ ] Cutover executed successfully
- [ ] All production endpoints verified
- [ ] Monitoring shows no errors for 30+ minutes
- [ ] Rollback tested (dry-run) and documented
- [ ] Old routes removed only after stability confirmed
- [ ] Documentation updated
- [ ] Release tagged

## Verification Steps
```bash
# 1. Verify inventory complete
cat DEPLOYMENT_INVENTORY.md

# 2. Verify rollback procedures documented
cat ROLLBACK_PROCEDURES.md

# 3. Test rollback dry-run (staging)
# Deploy staging, then simulate rollback

# 4. Execute production cutover
# Follow cutover procedure above

# 5. Post-cutover monitoring
# Watch for 30 minutes:
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f --tail=100
# Check: no 5xx errors, no connection failures, normal response times

# 6. Verify all acceptance criteria from plan
# - landing hostname serves landing container ✓
# - app hostname serves application container ✓
# - HTTPS works for both domains ✓
# - app not publicly bypassable ✓
# - login and demo flows pass ✓
# - contact submissions confirmed end-to-end ✓
# - no startup/routing errors in logs ✓
# - persistent data survives restart ✓
# - rollback instructions documented ✓
# - all automated and manual checks pass ✓

# 7. Create PR for documentation updates
# Merge after review
```

## Branch
`prompt/3.4-production-cutover`

## Completion
This is the final prompt. After successful completion and PR merge:
- All 24 prompts completed
- Production landing container deployment complete
- Repository updated with all configurations