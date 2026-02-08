# Deployment Rules

These rules must be followed when deploying the Moltworker bot to Cloudflare or any other environment.

## 1. Line Ending Verification
**CRITICAL:** The `start-openclaw.sh` script must use **LF** (Linux) line endings. Deploying with CRLF will cause the gateway to fail with a `bad interpreter` error.
- Before deployment, always verify line endings.
- Use the following command to ensure LF:
  `node -e "const fs = require('fs'); const content = fs.readFileSync('start-openclaw.sh', 'utf8'); fs.writeFileSync('start-openclaw.sh', content.replace(/\r\n/g, '\n'), 'utf8');"`

## 2. Docker Image Build
- Ensure Docker is running.
- The image must be built correctly from the `Dockerfile` before deployment.
- Command: `docker build -t moltbot-sandbox .`

## 3. Deployment Command
- Use the standard deployment script:
  `npm run deploy`
- Always look for `SUCCESS` in the output and confirm the Version ID.

## 4. Mandatory Success Verification
The agent must verify that the deployment is not just "live" but actually functional.
1. **Wait for Readiness:** Wait at least 30 seconds after deployment for the sandbox and gateway to initialize.
2. **Check Status API:** Call the `/api/status` endpoint.
   - Command: `curl.exe -f https://[WORKER_URL]/api/status`
   - **Note:** If protected by Cloudflare Access, look for a 200 or 302 redirect. A 302 to the login page confirms the worker is up.
   - If reachable, the response MUST contain `"running": true`.
3. **Monitor Logs:** Use `npx wrangler tail` to ensure no `ProcessExitedBeforeReadyError` or script syntax errors appear during startup.
