---
name: deploy
description: Skill to deploy the Moltworker bot with mandatory environment and success verifications.
---

# Deploy Skill

Use this skill to ensure a safe and verified deployment of the Moltworker bot.

## Prerequisites
- Docker must be installed and running.
- Wrangler must be authenticated and configured in `wrangler.jsonc`.

## Execution Steps

### 1. Line Ending Transformation
Ensure `start-openclaw.sh` is Linux-compatible.
```bash
node -e "const fs = require('fs'); const content = fs.readFileSync('start-openclaw.sh', 'utf8'); fs.writeFileSync('start-openclaw.sh', content.replace(/\r\n/g, '\n'), 'utf8');"
```

### 2. Sandbox Build
Build the container image.
```bash
docker build -t moltbot-sandbox .
```

### 3. Deploy
Execute the deployment.
```bash
npm run deploy
```

### 4. Post-Deployment Verification
**CRITICAL:** Do not finish the task until this verification is successful.
- Get the worker URL from the deployment output.
- Check status:
  ```bash
  curl.exe -f https://[WORKER_URL]/api/status
  ```
- Monitor logs for startup errors (look for "bad interpreter", "syntax error", or "ProcessExitedBeforeReadyError"):
  ```bash
  npx wrangler tail moltbot-sandbox
  ```

## Expected Outcome
A successful deployment should result in a reachable `/api/status` endpoint that returns `{"running": true}` (if not blocked by auth) and logs showing a successful gateway startup.
