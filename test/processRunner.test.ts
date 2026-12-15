import { mkdtemp, readFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ProcessCancelledError, ProcessTimeoutError, runProcess } from '../src/processRunner.js';

const node = process.execPath;
const folders: string[] = [];

afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(check: () => boolean, timeoutMs = 3_000): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return check();
}

describe('runProcess', () => {
  it('keeps a multi-byte character that is split across output chunks', async () => {
    const script = `
      const bytes = Buffer.from('見出し', 'utf8');
      process.stdout.write(bytes.subarray(0, 4));
      setTimeout(() => process.stdout.write(bytes.subarray(4)), 50);
    `;
    await expect(runProcess(node, ['-e', script], { cwd: os.tmpdir() })).resolves.toBe('見出し');
  });

  it('reports a non-zero exit code', async () => {
    await expect(runProcess(node, ['-e', 'process.exit(3)'], { cwd: os.tmpdir(), label: 'Tool' }))
      .rejects.toThrow('Tool exited with code 3.');
  });

  it.skipIf(process.platform === 'win32')('stops the whole process tree on timeout and settles after it exits', async () => {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'markda-process-'));
    folders.push(folder);
    const pidFile = path.join(folder, 'child.pid');
    // The parent ignores SIGTERM and starts a grandchild that would outlive it.
    const script = `
      const { spawn } = require('node:child_process');
      const fs = require('node:fs');
      process.on('SIGTERM', () => undefined);
      const child = spawn(process.execPath, ['-e', 'setInterval(() => undefined, 1000)'], { stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
      setInterval(() => undefined, 1000);
    `;
    const started = Date.now();
    await expect(runProcess(node, ['-e', script], { cwd: folder, timeoutMs: 500, killGraceMs: 200 }))
      .rejects.toBeInstanceOf(ProcessTimeoutError);
    expect(Date.now() - started).toBeGreaterThanOrEqual(500);
    const grandchild = Number(await readFile(pidFile, 'utf8'));
    expect(await waitFor(() => !isAlive(grandchild))).toBe(true);
  });

  it('stops the command when cancelled', async () => {
    const controller = new AbortController();
    const running = runProcess(node, ['-e', 'setInterval(() => undefined, 1000)'], { cwd: os.tmpdir(), signal: controller.signal });
    setTimeout(() => controller.abort(), 100);
    await expect(running).rejects.toBeInstanceOf(ProcessCancelledError);
  });

  it('does not start a command that was already cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(runProcess(node, ['-e', ''], { cwd: os.tmpdir(), signal: controller.signal }))
      .rejects.toBeInstanceOf(ProcessCancelledError);
  });
});
