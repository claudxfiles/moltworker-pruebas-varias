import type { Sandbox } from '@cloudflare/sandbox';
import type { MoltbotEnv } from '../types';
import { R2_MOUNT_PATH } from '../config';
import { mountR2Storage } from './r2';
import { waitForProcess } from './utils';

export interface SyncResult {
  success: boolean;
  lastSync?: string;
  error?: string;
  details?: string;
}

/**
 * Sync OpenClaw config and workspace from container to R2 for persistence.
 *
 * This function:
 * 1. Mounts R2 if not already mounted
 * 2. Verifies source has critical files (prevents overwriting good backup with empty data)
 * 3. Runs rsync to copy config, workspace, and skills to R2
 * 4. Writes a timestamp file for tracking
 *
 * Syncs three directories:
 * - Config: /root/.openclaw/ (or /root/.clawdbot/) → R2:/openclaw/
 * - Workspace: /root/clawd/ → R2:/workspace/ (IDENTITY.md, MEMORY.md, memory/, assets/)
 * - Skills: /root/clawd/skills/ → R2:/skills/
 *
 * @param sandbox - The sandbox instance
 * @param env - Worker environment bindings
 * @returns SyncResult with success status and optional error details
 */
export async function syncToR2(sandbox: Sandbox, env: MoltbotEnv): Promise<SyncResult> {
  // Log all processes to debug zombie processes
  try {
    const processes = await sandbox.listProcesses();
    console.log(`[sync] Current process count: ${processes.length}`);
    const running = processes.filter(p => p.status === 'running').map(p => p.command.slice(0, 50));
    console.log(`[sync] Active processes: ${JSON.stringify(running.slice(0, 10))}${running.length > 10 ? '...' : ''}`);
  } catch (pErr) {
    console.log(`[sync] Failed to list processes at start: ${pErr}`);
  }

  // Check if R2 is configured
  if (!env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.CF_ACCOUNT_ID) {
    return { success: false, error: 'R2 storage is not configured' };
  }

  // Mount R2 if not already mounted
  const mounted = await mountR2Storage(sandbox, env);
  if (!mounted) {
    return { success: false, error: 'Failed to mount R2 storage' };
  }

  // Determine which config directory exists
  // Check new path first, fall back to legacy
  // Use exit code (0 = exists) rather than stdout parsing to avoid log-flush races
  let configDir = '/root/.openclaw';
  try {
    console.log('[sync] Verifying source files...');
    const checkNew = await sandbox.startProcess('test -f /root/.openclaw/openclaw.json');
    await waitForProcess(checkNew, 5000);

    if (checkNew.exitCode !== 0) {
      console.log(`[sync] openclaw.json check failed (proc: ${checkNew.id}, status: ${checkNew.status}, exit: ${checkNew.exitCode})`);
      const checkLegacy = await sandbox.startProcess('test -f /root/.clawdbot/clawdbot.json');
      await waitForProcess(checkLegacy, 5000);

      if (checkLegacy.exitCode === 0) {
        configDir = '/root/.clawdbot';
      } else {
        console.log(`[sync] clawdbot.json check also failed (proc: ${checkLegacy.id}, status: ${checkLegacy.status}, exit: ${checkLegacy.exitCode})`);

        // Log all processes to debug the "too many processes" issue
        try {
          const processes = await sandbox.listProcesses();
          console.log(`[sync] Process count: ${processes.length}`);
          const running = processes.filter(p => p.status === 'running').map(p => p.command.slice(0, 50));
          console.log(`[sync] Running processes: ${JSON.stringify(running.slice(0, 10))}${running.length > 10 ? '...' : ''}`);
        } catch (pErr) {
          console.log(`[sync] Failed to list processes during failure: ${pErr}`);
        }

        return {
          success: false,
          error: 'Sync aborted: no config file found',
          details: `Check results - openclaw: ${checkNew.status}/exit:${checkNew.exitCode}, legacy: ${checkLegacy.status}/exit:${checkLegacy.exitCode}. Neither openclaw.json nor clawdbot.json found in config directory.`,
        };
      }
    }
  } catch (err) {
    return {
      success: false,
      error: 'Failed to verify source files',
      details: err instanceof Error ? err.message : 'Unknown error',
    };
  }

  // Sync to the new openclaw/ R2 prefix (even if source is legacy .clawdbot)
  // Also sync workspace directory (excluding skills since they're synced separately)
  const syncCmd = `rsync -r --no-times --delete --exclude='*.lock' --exclude='*.log' --exclude='*.tmp' ${configDir}/ ${R2_MOUNT_PATH}/openclaw/ && rsync -r --no-times --delete --exclude='skills' /root/clawd/ ${R2_MOUNT_PATH}/workspace/ && rsync -r --no-times --delete /root/clawd/skills/ ${R2_MOUNT_PATH}/skills/ && date -Iseconds > ${R2_MOUNT_PATH}/.last-sync`;

  try {
    const proc = await sandbox.startProcess(syncCmd);
    await waitForProcess(proc, 30000); // 30 second timeout for sync

    // Check for success by reading the timestamp file
    const timestampProc = await sandbox.startProcess(`cat ${R2_MOUNT_PATH}/.last-sync`);
    await waitForProcess(timestampProc, 5000);
    const timestampLogs = await timestampProc.getLogs();
    const lastSync = timestampLogs.stdout?.trim();

    if (lastSync && lastSync.match(/^\d{4}-\d{2}-\d{2}/)) {
      return { success: true, lastSync };
    } else {
      const logs = await proc.getLogs();
      return {
        success: false,
        error: 'Sync failed',
        details: logs.stderr || logs.stdout || 'No timestamp file created',
      };
    }
  } catch (err) {
    return {
      success: false,
      error: 'Sync error',
      details: err instanceof Error ? err.message : 'Unknown error',
    };
  }
}
