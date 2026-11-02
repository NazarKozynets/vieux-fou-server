import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir, cpus, platform, release } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    output: { type: 'string', default: '../.runtime/quality-review/load-final.json' },
    seconds: { type: 'string', default: '30' },
    warmup: { type: 'string', default: '10' },
    steps: { type: 'string', default: '1,5,10,25,50,100,200' },
    profiles: { type: 'string', default: 'read,write,mixed' },
    repeat: { type: 'string', default: '3' },
  },
});
const duration = Number(values.seconds),
  warmup = Number(values.warmup),
  repeats = Number(values.repeat);
const steps = values.steps.split(',').map(Number);
const profiles = values.profiles.split(',');
if (
  ![duration, warmup, repeats, ...steps].every((n) => Number.isFinite(n) && n > 0) ||
  duration > 300 ||
  warmup > 60 ||
  repeats > 5 ||
  steps.some((n) => !Number.isInteger(n) || n > 200) ||
  profiles.some((p) => !['read', 'write', 'mixed'].includes(p))
) {
  throw new Error('Invalid bounded load-test options');
}
const directory = await mkdtemp(join(tmpdir(), 'vf-load-'));
const cwd = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(cwd, values.output);
const bootstrap = `
const { createApplication } = require('./dist/bootstrap.js');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const delay = monitorEventLoopDelay({ resolution: 10 }); delay.enable();
let previous = process.cpuUsage(); let peak = process.memoryUsage().rss;
const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 100);
(async () => {
 const {app}=await createApplication(); await app.listen(0,'127.0.0.1');
 process.send({ready:true,url:await app.getUrl()});
 process.on('message', async message => {
  if(message==='metrics') {
   const cpu=process.cpuUsage();
   process.send({metrics:true,rss:process.memoryUsage().rss,peakRss:peak,cpuUserMs:(cpu.user-previous.user)/1000,cpuSystemMs:(cpu.system-previous.system)/1000,eventLoopP95Ms:delay.percentile(95)/1e6});
   previous=cpu; peak=process.memoryUsage().rss; delay.reset();
  }
  if(message==='close') { clearInterval(timer); delay.disable(); await app.close(); process.disconnect(); }
 });
})().catch(error=>{ console.error(error); process.exitCode=1; clearInterval(timer); });`;
const child = spawn(process.execPath, ['-e', bootstrap], {
  cwd,
  env: {
    ...process.env,
    DATABASE_DRIVER: 'sqlite',
    DATA_DIRECTORY: directory,
    WRITE_LIMIT_PER_MINUTE: '0',
  },
  stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
});
let diagnostics = '';
child.stderr.on('data', (chunk) => {
  diagnostics = (diagnostics + chunk).slice(-4000);
});
const receive = (kind, timeout = 30_000) =>
  new Promise((resolveMessage, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      child.off('message', message);
      child.off('exit', exited);
    };
    const message = (result) => {
      if (result[kind]) {
        cleanup();
        resolveMessage(result);
      }
    };
    const exited = (code) => {
      cleanup();
      reject(new Error(`Load target exited (${code}): ${diagnostics}`));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Load target ${kind} timeout: ${diagnostics}`));
    }, timeout);
    child.on('message', message);
    child.once('exit', exited);
  });
let sequence = 0;
const report = {
  generatedAt: new Date().toISOString(),
  environment: {
    node: process.version,
    platform: platform(),
    release: release(),
    cpu: cpus()[0]?.model,
    cores: cpus().length,
  },
  config: {
    duration,
    warmup,
    steps,
    profiles,
    repeats,
    driver: 'sqlite',
    writeAdmission: 'disabled only in disposable child',
  },
  runs: [],
};
try {
  const { url } = await receive('ready');
  async function run(profile, concurrency, seconds, record) {
    const samples = [];
    const statuses = {};
    let errors = 0;
    const started = performance.now(),
      until = started + seconds * 1000;
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (performance.now() < until) {
          const slot = sequence++ % 20;
          const write = profile === 'write' || (profile === 'mixed' && slot >= 16);
          const newsletter = write && slot === 19;
          const path = !write
            ? slot % 5 === 0
              ? '/api/store-config'
              : '/api/products'
            : newsletter
              ? '/api/newsletter'
              : '/api/orders';
          const body = newsletter
            ? { email: `load-${sequence}@example.test`, consent: true }
            : {
                requestId: crypto.randomUUID(),
                customer: {
                  name: 'Load Fixture',
                  email: 'load@example.test',
                  phone: '+380501234567',
                  city: 'Kyiv',
                  address: 'Fixture Street 10',
                },
                items: [{ productId: 'vf-tee-01', size: 'M', quantity: 1 }],
              };
          const tick = performance.now();
          try {
            const response = await fetch(`${url}${path}`, {
              ...(write
                ? {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(body),
                  }
                : {}),
              signal: AbortSignal.timeout(12_000),
            });
            await response.arrayBuffer();
            if (record) {
              statuses[response.status] = (statuses[response.status] ?? 0) + 1;
              if (!response.ok) {
                errors++;
              }
            }
          } catch {
            if (record) {
              errors++;
            }
          }
          if (record) {
            samples.push(performance.now() - tick);
          }
        }
      }),
    );
    const elapsed = performance.now() - started;
    const waiting = receive('metrics');
    child.send('metrics');
    const metrics = await waiting;
    samples.sort((a, b) => a - b);
    if (!record) {
      return;
    }
    const percentile = (p) =>
      samples[Math.min(samples.length - 1, Math.floor(samples.length * p))] ?? 0;
    const result = {
      profile,
      concurrency,
      requests: samples.length,
      throughput: samples.length / (elapsed / 1000),
      errors,
      statuses,
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
      p99Ms: percentile(0.99),
      elapsedMs: elapsed,
      metrics,
    };
    report.runs.push(result);
    await mkdir(resolve(output, '..'), { recursive: true });
    await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.log(
      JSON.stringify({
        profile,
        concurrency,
        rps: Math.round(result.throughput),
        p95Ms: Math.round(result.p95Ms),
        errors,
        rssMiB: Math.round(metrics.rss / 1024 ** 2),
      }),
    );
    return result;
  }
  for (const profile of profiles) {
    let lastGood;
    let firstDegraded;
    for (const concurrency of steps) {
      await run(profile, concurrency, warmup, false);
      const result = await run(profile, concurrency, duration, true);
      if (result.errors / Math.max(1, result.requests) > 0.01) {
        firstDegraded = concurrency;
        break;
      }
      lastGood = concurrency;
    }
    for (const concurrency of [lastGood, firstDegraded].filter(Boolean)) {
      for (let repeat = 1; repeat < repeats; repeat++) {
        await run(profile, concurrency, warmup, false);
        await run(profile, concurrency, duration, true);
      }
    }
  }
  console.log(`Saved ${report.runs.length} measured runs to ${output}`);
} finally {
  if (child.exitCode === null) {
    const exited = once(child, 'exit');
    child.send('close');
    const timer = setTimeout(() => child.kill(), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
    }
  }
  await rm(directory, { recursive: true, force: true });
}
