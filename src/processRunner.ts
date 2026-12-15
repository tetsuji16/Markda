import { spawn, type ChildProcess } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

export interface RunProcessOptions {
  cwd: string;
  /** Stops the process tree and rejects when the command runs longer. */
  timeoutMs?: number;
  /** Stops the process tree and rejects when aborted, for example by the user. */
  signal?: AbortSignal;
  /** Human-readable name used in error messages. */
  label?: string;
  /** Maximum number of stdout characters kept. Callers only need the head of a dumped DOM. */
  maxOutput?: number;
  /** How long to wait after SIGTERM before forcing the process tree to stop. */
  killGraceMs?: number;
}

export class ProcessTimeoutError extends Error {}
export class ProcessCancelledError extends Error {}

/**
 * Runs a command without a shell and resolves with its standard output.
 *
 * Output is decoded with a streaming UTF-8 decoder so a multi-byte character
 * split across two chunks is not replaced with U+FFFD. On timeout or
 * cancellation the whole process tree is stopped, escalating to a forced kill,
 * and the promise settles only after the process has exited so callers can
 * safely delete the files it was using.
 */
export function runProcess(command: string, args: readonly string[], options: RunProcessOptions): Promise<string> {
  const label = options.label ?? 'Export browser';
  const maxOutput = options.maxOutput ?? 8_000_000;
  const killGraceMs = options.killGraceMs ?? 3_000;
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new ProcessCancelledError(`${label} was cancelled.`));
      return;
    }
    let child: ChildProcess;
    try {
      child = spawn(command, [...args], {
        cwd: options.cwd,
        windowsHide: true,
        shell: false,
        // A separate process group lets a timeout stop the browser's helper
        // processes too. Windows uses taskkill /T instead.
        detached: process.platform !== 'win32',
      });
    } catch {
      reject(new Error(`${label} could not start.`));
      return;
    }
    const decoder = new StringDecoder('utf8');
    let stdout = '';
    let stopReason: Error | undefined;
    let forceTimer: NodeJS.Timeout | undefined;
    const stop = (reason: Error) => {
      if (stopReason) return;
      stopReason = reason;
      terminateTree(child, 'SIGTERM');
      forceTimer = setTimeout(() => terminateTree(child, 'SIGKILL'), killGraceMs);
      forceTimer.unref?.();
    };
    const timer = options.timeoutMs === undefined ? undefined : setTimeout(
      () => stop(new ProcessTimeoutError(`${label} did not finish within ${Math.round(options.timeoutMs! / 1000)} seconds.`)),
      options.timeoutMs,
    );
    const onAbort = () => stop(new ProcessCancelledError(`${label} was cancelled.`));
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => {
      clearTimeout(timer);
      clearTimeout(forceTimer);
      options.signal?.removeEventListener('abort', onAbort);
    };
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < maxOutput) stdout += decoder.write(chunk);
    });
    child.stderr?.on('data', () => undefined);
    child.once('error', () => {
      cleanup();
      reject(stopReason ?? new Error(`${label} could not start.`));
    });
    child.once('close', (code) => {
      cleanup();
      if (stopReason) {
        reject(stopReason);
        return;
      }
      if (stdout.length < maxOutput) stdout += decoder.end();
      if (code === 0) resolve(stdout);
      else reject(new Error(`${label} exited with code ${code ?? 'unknown'}.`));
    });
  });
}

function terminateTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
  try {
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', ...(signal === 'SIGKILL' ? ['/F'] : [])], {
        windowsHide: true, shell: false, stdio: 'ignore',
      });
      killer.once('error', () => child.kill(signal));
      return;
    }
    process.kill(-child.pid, signal);
  } catch {
    try { child.kill(signal); } catch { /* The process already exited. */ }
  }
}
