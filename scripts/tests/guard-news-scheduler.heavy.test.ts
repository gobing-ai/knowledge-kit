/**
 * Task 0554 — F7/F8 of the guard-news-scheduler failure list (see guard-news-scheduler.test.ts).
 *
 * Heavy tier (scripts/test-suites.ts): this suite spawns a real `spur self serve --gateway` process and
 * the lazily-spawned project server inside a disposable HOME/registry, so it does not belong in the
 * fast tier's --parallel=8 pool. The fake-gateway failure contract stays in the fast file.
 */

import { describe, expect, it } from 'bun:test';
import { createIsolatedSpur, type IsolatedSpur } from './guard-fixture';

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

describe('guard-news-scheduler automatic recovery in an isolated Spur instance (AC1)', () => {
    let spur: IsolatedSpur;
    it('F7/F8: the guard alone revives the registered idle project under the gateway, within 80s', async () => {
        spur = await createIsolatedSpur();
        await spur.startGateway();
        // One gateway per fixture: a second start is refused rather than racing the port.
        await expect(spur.startGateway()).rejects.toThrow('already running');
        // No Board traffic: the project is registered idle and nothing has requested it.
        expect(spur.registryPorts()).toEqual([{ name: spur.label, port: 0 }]);
        expect(spur.supervised()).toEqual([]);

        const run = spur.runGuard();
        expect(run.code).toBe(0);
        expect(run.stderr).toMatch(/ project ok .*HTTP 200/);
        expect(run.stderr).toMatch(/ ready ok .*status=ok db=connected/);
        expect(run.elapsedMs).toBeLessThan(80_000);

        // The gateway owns the revived server: one listener, one supervised entry, started by the gateway.
        const [entry] = spur.supervised();
        expect(entry).toMatchObject({
            kind: 'project-server',
            id: spur.project,
            ownerPid: spur.gatewayPid(),
            startedBy: 'gateway',
        });
        expect(spur.registryPorts()).toEqual([{ name: spur.label, port: expect.any(Number) }]);
        expect(spur.registryPorts()[0].port).toBeGreaterThan(0);

        // A repeat probe before any tick is a no-op: same server, no second entry.
        const again = spur.runGuard();
        expect(again.code).toBe(0);
        expect(spur.supervised()).toEqual([entry]);
    }, 120_000);

    it('teardown leaves no fixture process behind', async () => {
        const pids = [spur.gatewayPid(), ...spur.supervised().map((entry) => entry.pid)].filter(
            (pid) => pid !== undefined,
        );
        spur.stopProject();
        spur.stopGateway();
        const deadline = Date.now() + 10_000;
        while (spur.gatewayPid() !== undefined && Date.now() < deadline) {
            await Bun.sleep(100);
        }
        expect(spur.gatewayPid()).toBeUndefined();
        spur.dispose();
        while (pids.some((pid) => alive(pid)) && Date.now() < deadline) {
            await Bun.sleep(100);
        }
        for (const pid of pids) {
            expect(alive(pid)).toBeFalse();
        }
    });
});
