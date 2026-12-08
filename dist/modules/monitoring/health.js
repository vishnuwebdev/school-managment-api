import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { and, desc, eq, gte, ne } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { systemEvents, systemHeartbeats, systemOutages } from '../../db/schema/index.js';
/**
 * Server health: a heartbeat every 30 s (memory, CPU, event-loop delay, requests), start / stop /
 * crash events, and outages with a reason. While the API is down nothing can be written, so an
 * outage is recorded when it comes back: the gap since the last heartbeat, explained by the last
 * thing the old process said (stopped, crashed, or nothing at all) and whether the code changed.
 */
const BEAT_MS = 30_000;
/** No heartbeat for this long while running = the API was paused or frozen. */
const FROZEN_MS = 90_000;
const MB = 1024 * 1024;
export class HealthMonitor {
    deps;
    takeCounts;
    instanceId = uuidv7();
    startedAt = new Date();
    version;
    timer = null;
    lag = monitorEventLoopDelay({ resolution: 20 });
    lastCpu = process.cpuUsage();
    lastCpuAt = process.hrtime.bigint();
    lastBeatAt = null;
    dbDown = null;
    constructor(deps, 
    /** Requests and server errors since the last call (from the recorder). */
    takeCounts = () => ({
        requests: 0,
        errors: 0,
    }), version) {
        this.deps = deps;
        this.takeCounts = takeCounts;
        this.version = version ?? codeVersion();
    }
    /** Record the start (and any outage before it), then beat every 30 s. */
    async start(opts = {}) {
        this.lag.enable();
        try {
            await this.recordPreviousOutage();
            await this.event('STARTED', `pid ${process.pid}, node ${process.version}`);
        }
        catch (err) {
            this.deps.log.warn({ err }, 'Health: could not record the start (run npm run db:migrate?)');
        }
        if (opts.schedule !== false) {
            void this.beat();
            this.timer = setInterval(() => void this.beat(), BEAT_MS);
            this.timer.unref();
        }
        return this;
    }
    /** Graceful stop (SIGTERM, SIGINT): say so, so the next start knows why it was down. */
    async stopped(signal) {
        if (this.timer)
            clearInterval(this.timer);
        await withTimeout(this.event('STOPPED', `Stopped by ${signal}`), 3000);
    }
    /** A crash: keep the error so the outage can show it. */
    async crashed(err) {
        const e = err instanceof Error ? err : new Error(String(err));
        await withTimeout(this.event('CRASHED', `${e.name}: ${e.message}\n${e.stack ?? ''}`.slice(0, 8000)), 2000);
    }
    /** One heartbeat. Also notices a database outage and a paused / frozen process. */
    async beat(now = new Date()) {
        const cpu = process.cpuUsage(this.lastCpu);
        const t = process.hrtime.bigint();
        const elapsedMs = Number(t - this.lastCpuAt) / 1e6;
        this.lastCpu = process.cpuUsage();
        this.lastCpuAt = t;
        const mem = process.memoryUsage();
        const lagMs = Math.round(Number.isFinite(this.lag.mean) ? this.lag.mean / 1e6 : 0);
        this.lag.reset();
        const counts = this.takeCounts();
        const row = {
            at: now,
            instanceId: this.instanceId,
            rssMb: Math.round(mem.rss / MB),
            heapMb: Math.round(mem.heapUsed / MB),
            cpuPct: elapsedMs > 0 ? Math.round(((cpu.user + cpu.system) / 1000 / elapsedMs) * 100) : 0,
            lagMs,
            requests: counts.requests,
            errors: counts.errors,
            version: this.version,
        };
        const previous = this.lastBeatAt;
        try {
            await this.deps.db.insert(systemHeartbeats).values(row);
        }
        catch (err) {
            // The database is unreachable (or full): remember since when, record it once it is back.
            if (!this.dbDown) {
                this.dbDown = { since: now, error: errorText(err) };
                this.deps.log.error({ err }, 'Health: database unreachable');
            }
            return;
        }
        this.lastBeatAt = now;
        if (this.dbDown) {
            const down = this.dbDown;
            this.dbDown = null;
            await this.safe(async () => {
                await this.deps.db.insert(systemEvents).values([
                    {
                        at: down.since,
                        instanceId: this.instanceId,
                        kind: 'DB_DOWN',
                        detail: down.error,
                        version: this.version,
                        host: hostname(),
                    },
                    {
                        at: now,
                        instanceId: this.instanceId,
                        kind: 'DB_UP',
                        version: this.version,
                        host: hostname(),
                    },
                ]);
                await this.outage({
                    kind: 'DATABASE',
                    startedAt: down.since,
                    endedAt: now,
                    reasonKind: 'DATABASE',
                    reason: `The database could not be reached: ${firstLine(down.error)}`,
                    detail: down.error,
                    versionBefore: this.version,
                    versionAfter: this.version,
                    lastRssMb: row.rssMb,
                    lastLagMs: row.lagMs,
                });
            });
        }
        else if (previous && now.getTime() - previous.getTime() > FROZEN_MS) {
            // Still the same process, but no heartbeat for a while: paused by the host, the machine
            // slept, or the server was too busy to run anything.
            await this.safe(() => this.outage({
                kind: 'SERVER',
                startedAt: new Date(previous.getTime() + BEAT_MS),
                endedAt: now,
                reasonKind: 'UNKNOWN',
                reason: 'The API stopped responding (paused by the host, the machine was asleep, or it was overloaded) and then carried on',
                detail: `No heartbeat from ${previous.toISOString()} to ${now.toISOString()}; same process (pid ${process.pid}).`,
                versionBefore: this.version,
                versionAfter: this.version,
                lastRssMb: row.rssMb,
                lastLagMs: row.lagMs,
            }));
        }
    }
    /** On start: was the API down before this process? Record the gap and why. */
    async recordPreviousOutage() {
        const db = this.deps.db;
        const [last] = await db
            .select()
            .from(systemHeartbeats)
            .where(ne(systemHeartbeats.instanceId, this.instanceId))
            .orderBy(desc(systemHeartbeats.at))
            .limit(1);
        if (!last)
            return; // first run ever
        // Another API process is still beating: this is an extra instance, not a restart.
        if (this.startedAt.getTime() - last.at.getTime() < BEAT_MS * 2) {
            const [stopped] = await db
                .select({ kind: systemEvents.kind })
                .from(systemEvents)
                .where(and(eq(systemEvents.instanceId, last.instanceId), gte(systemEvents.at, last.at)))
                .limit(1);
            if (!stopped)
                return;
        }
        const events = await db
            .select()
            .from(systemEvents)
            .where(and(eq(systemEvents.instanceId, last.instanceId), gte(systemEvents.at, new Date(last.at.getTime() - BEAT_MS))))
            .orderBy(desc(systemEvents.at))
            .limit(5);
        const end = events.find((e) => e.kind === 'CRASHED') ?? events.find((e) => e.kind === 'STOPPED');
        const changed = !!last.version && last.version !== this.version;
        const startedAt = end?.at ??
            new Date(last.at.getTime() + Math.min(BEAT_MS, this.startedAt.getTime() - last.at.getTime()) / 2);
        const memory = last.rssMb >= 400 ? ` Memory was high (${last.rssMb} MB) just before.` : '';
        const busy = last.lagMs >= 200 ? ` The server was struggling (${last.lagMs} ms delay) just before.` : '';
        let reasonKind;
        let reason;
        let detail = end?.detail ?? null;
        if (end?.kind === 'CRASHED') {
            reasonKind = 'CRASH';
            reason = `The API crashed: ${firstLine(end.detail ?? 'unknown error')}`;
        }
        else if (end?.kind === 'STOPPED') {
            reasonKind = changed ? 'DEPLOY' : 'SHUTDOWN';
            reason = changed
                ? 'A new version was put live (the API was stopped and started again)'
                : `The API was stopped (${(end.detail ?? '').replace('Stopped by ', '') || 'by the host'}) and started again`;
        }
        else if (changed) {
            reasonKind = 'DEPLOY';
            reason = 'A new version was put live; the old one stopped without saying so';
        }
        else {
            reasonKind = 'UNKNOWN';
            reason = `The API stopped without warning, usually because the host restarted it or it ran out of memory.${memory}${busy}`;
            detail = `Last heartbeat ${last.at.toISOString()} (memory ${last.rssMb} MB, delay ${last.lagMs} ms, CPU ${last.cpuPct}%). No stop or crash was recorded.`;
        }
        await this.outage({
            kind: 'SERVER',
            startedAt,
            endedAt: this.startedAt,
            reasonKind,
            reason: reason.slice(0, 500),
            detail,
            versionBefore: last.version,
            versionAfter: this.version,
            lastRssMb: last.rssMb,
            lastLagMs: last.lagMs,
        });
    }
    async outage(o) {
        const durationMs = Math.max(0, o.endedAt.getTime() - o.startedAt.getTime());
        await this.deps.db
            .insert(systemOutages)
            .values({ ...o, durationMs: Math.min(durationMs, 2_147_000_000) });
    }
    async event(kind, detail) {
        await this.deps.db.insert(systemEvents).values({
            at: new Date(),
            instanceId: this.instanceId,
            kind,
            detail,
            version: this.version,
            host: hostname().slice(0, 120),
        });
    }
    async safe(fn) {
        try {
            await fn();
        }
        catch (err) {
            this.deps.log.warn({ err }, 'Health: could not record');
        }
    }
}
const firstLine = (s) => (s.split('\n')[0] ?? s).slice(0, 300);
function errorText(err) {
    for (let e = err, i = 0; e && typeof e === 'object' && i < 4; e = e.cause, i++) {
        const x = e;
        if (x.code && x.code !== 'ER_PARSE_ERROR')
            return `${x.code}: ${x.sqlMessage ?? x.message ?? ''}`.slice(0, 2000);
    }
    return (err instanceof Error ? err.message : String(err)).slice(0, 2000);
}
async function withTimeout(p, ms) {
    try {
        await Promise.race([p, new Promise((r) => setTimeout(r, ms).unref())]);
    }
    catch {
        // best effort
    }
}
/**
 * Which code is running: APP_VERSION, else the git commit, else the package version plus the
 * newest source file time. A change between two runs means a new version was put live.
 */
export function codeVersion(root = process.cwd()) {
    if (process.env.APP_VERSION)
        return process.env.APP_VERSION.slice(0, 64);
    try {
        const gitDir = join(root, '.git');
        if (existsSync(join(gitDir, 'HEAD'))) {
            const head = readFileSync(join(gitDir, 'HEAD'), 'utf8').trim();
            if (!head.startsWith('ref:'))
                return `git ${head.slice(0, 10)}`;
            const ref = head.slice(5).trim();
            const refFile = join(gitDir, ref);
            if (existsSync(refFile))
                return `git ${readFileSync(refFile, 'utf8').trim().slice(0, 10)}`;
            const packed = join(gitDir, 'packed-refs');
            if (existsSync(packed)) {
                const line = readFileSync(packed, 'utf8')
                    .split('\n')
                    .find((l) => l.endsWith(` ${ref}`));
                if (line)
                    return `git ${line.slice(0, 10)}`;
            }
        }
    }
    catch {
        // fall through
    }
    let pkg = '0';
    try {
        pkg =
            JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
                .version ?? '0';
    }
    catch {
        // no package.json
    }
    let newest = 0;
    try {
        const src = join(root, 'src');
        for (const f of readdirSync(src, { recursive: true })) {
            if (!f.endsWith('.ts') && !f.endsWith('.js'))
                continue;
            newest = Math.max(newest, statSync(join(src, f)).mtimeMs);
        }
    }
    catch {
        // no src (built copy)
    }
    return `${pkg}${newest ? ` · ${new Date(newest).toISOString().slice(0, 16)}` : ''}`.slice(0, 64);
}
