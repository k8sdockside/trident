// The Trident knowledge, tested without a cluster: that the joins land each
// volume on the right backend and claim, that a config which never became a
// backend is called out with its reason, that colours follow backends rather
// than sizes, and that the layouts stay inside their boxes.

import { describe, expect, it } from 'vitest';
import * as F from '../fixtures.js';
import { issues } from './attention.js';
import { flows } from './flows.js';
import { addedSince, growth } from './growth.js';
import { classBackends, driverInfo, emptyLists, inventory, persistedConfig, wireProtocol, type Lists } from './inventory.js';
import { treemap } from './treemap.js';
import { serviceMonitorFor } from '../ui/widgets.js';
import { compact, percent, quantity, size } from './units.js';

function lists(): Lists {
    return {
        ...emptyLists(),
        orchestrators: [F.orchestrator],
        configs: F.backendConfigs,
        backends: F.backends,
        volumes: F.volumes,
        publications: F.publications,
        nodes: F.tridentNodes,
        snapshots: F.snapshots,
        versions: [F.version],
        mirrors: F.mirrors,
        pvs: F.pvs,
        claims: F.claims,
        classes: F.storageClasses,
        controllerPods: F.controllerPods,
        nodePods: F.nodePods,
        operatorPods: F.operatorPods,
    } as unknown as Lists;
}

describe('units', () => {
    it('reads quantities and Trident byte strings', () => {
        expect(quantity('10Gi')).toBe(10 * 1024 ** 3);
        expect(quantity('1073741824')).toBe(1073741824);
        expect(quantity('500M')).toBe(500e6);
        expect(quantity('2TB')).toBe(2 * 1024 ** 4);
        expect(quantity('nonsense')).toBe(0);
        expect(quantity(undefined)).toBe(0);
    });
    it('writes sizes and never NaN', () => {
        expect(size(1.5 * 1024 ** 4)).toBe('1.50 TiB');
        expect(size(0)).toBe('0 B');
        expect(percent(1, 0)).toBe(0);
        expect(compact(12345)).toBe('12k');
    });
});

describe('drivers', () => {
    it('knows what each driver gives and how it travels', () => {
        expect(driverInfo('ontap-nas-economy').label).toBe('ONTAP NAS economy');
        expect(wireProtocol(driverInfo('ontap-san'), { sanType: 'nvme' })).toBe('NVMe/TCP');
        expect(wireProtocol(driverInfo('ontap-san'), {})).toBe('iSCSI');
        expect(wireProtocol(driverInfo('ontap-nas'), { nasType: 'smb' })).toBe('SMB');
        expect(driverInfo('something-new').family).toBe('Other');
    });
    it('finds the config inside whatever wrapper Trident persisted it in', () => {
        expect(persistedConfig({ metadata: { name: 'x' }, config: { ontap_config: { storageDriverName: 'ontap-nas', svm: 's' } } }).svm).toBe('s');
        expect(persistedConfig({ metadata: { name: 'x' }, config: { storageDriverName: 'solidfire-san' } }).storageDriverName).toBe('solidfire-san');
        expect(persistedConfig(undefined)).toEqual({});
    });
});

describe('inventory', () => {
    const inv = inventory(lists());

    it('joins every config to the backend it made, and keeps tridentctl backends', () => {
        expect(inv.backends.map((b) => b.name)).toEqual(['anf-premium', 'legacy-nfs', 'ontap-nas-eco', 'ontap-nas-gold', 'ontap-san-dr', 'ontap-san-nvme']);
        const legacy = inv.backends.find((b) => b.name === 'legacy-nfs');
        expect(legacy?.tbc).toBeNull();
        expect(legacy?.tone).toBe('error');
    });

    it('calls out a config that never became a backend, with its reason', () => {
        const dr = inv.backends.find((b) => b.name === 'ontap-san-dr');
        expect(dr?.tbe).toBeNull();
        expect(dr?.tone).toBe('error');
        expect(dr?.sentence).toContain('i/o timeout');
    });

    it('treats a suspended backend as information, not a fault', () => {
        const eco = inv.backends.find((b) => b.name === 'ontap-nas-eco');
        expect(eco?.suspended).toBe(true);
        expect(eco?.tone).toBe('info');
    });

    it('colours backends that exist by name, and a backend-less config neutral', () => {
        const colours = Object.fromEntries(inv.backends.map((b) => [b.name, b.color]));
        expect(colours).toEqual({ 'anf-premium': 0, 'legacy-nfs': 1, 'ontap-nas-eco': 2, 'ontap-nas-gold': 3, 'ontap-san-dr': 7, 'ontap-san-nvme': 4 });
    });

    it('lands each volume on its backend, claim and nodes', () => {
        const pg = inv.volumes.find((v) => v.claim?.name === 'postgres-data-0');
        expect(pg?.backendName).toBe('ontap-san-nvme');
        expect(pg?.protocol).toBe('NVMe/TCP');
        expect(pg?.bytes).toBe(500 * 1024 ** 3);
        expect(pg?.nodes.length).toBe(1);
        expect(pg?.mirrored).toBe('promoted');
        const warehouse = inv.volumes.find((v) => v.claim?.name === 'warehouse');
        expect(warehouse?.accessMode).toBe('RWX');
        expect(warehouse?.nodes.length).toBeGreaterThan(1);
    });

    it('flags an orphaned volume and one whose backend is gone', () => {
        expect(inv.volumes.filter((v) => v.tone === 'error').map((v) => v.state).sort()).toEqual(['missing_backend', 'orphaned']);
    });

    it('adds the backends up to the total', () => {
        const sum = inv.backends.reduce((n, b) => n + b.bytes, 0);
        const orphanBytes = inv.volumes.filter((v) => !v.backendKey).reduce((n, v) => n + v.bytes, 0);
        expect(sum + orphanBytes).toBe(inv.totalBytes);
    });

    it('sees the dirty node and the crash-looping node plugin', () => {
        expect(inv.nodes.find((n) => n.name === 'worker-4')?.tone).toBe('warn');
        const six = inv.nodes.find((n) => n.name === 'worker-6');
        expect(six?.podReady).toBe(false);
        expect(six?.tone).toBe('error');
    });

    it('only offers a class backends that exist, and none when the pools it names do not', () => {
        expect(inv.classes.map((c) => c.name)).not.toContain('local-path');
        expect(inv.classes.find((c) => c.name === 'dr-block')?.backends).toEqual([]);
        expect(inv.classes.find((c) => c.name === 'fast-block')?.backends).toEqual(['ontap-san-nvme']);
        expect(inv.classes.find((c) => c.name === 'gold-nfs')?.isDefault).toBe(true);
        expect(inv.pendingClaims.map((c) => c.metadata.name)).toEqual(['dr-replica']);
    });

    it('reads storagePools as backend regexes', () => {
        const backends = [
            { name: 'nas-a', driver: driverInfo('ontap-nas') },
            { name: 'nas-b', driver: driverInfo('ontap-nas') },
            { name: 'san-a', driver: driverInfo('ontap-san') },
        ];
        expect(classBackends({ metadata: { name: 'x' }, parameters: { storagePools: 'nas-.*:aggr1' } }, backends)).toEqual(['nas-a', 'nas-b']);
        expect(classBackends({ metadata: { name: 'x' }, parameters: { backendType: 'ontap-san' } }, backends)).toEqual(['san-a']);
        expect(classBackends({ metadata: { name: 'x' } }, backends)).toHaveLength(3);
    });

    it('describes the orchestrator', () => {
        expect(inv.orchestrator?.version).toBe('25.06.1');
        expect(inv.orchestrator?.nodeReady).toBe(5);
        expect(inv.orchestrator?.nodeTotal).toBe(6);
    });

    it('draws nothing rather than throwing on an empty cluster', () => {
        const empty = inventory(emptyLists());
        expect(empty.orchestrator).toBeNull();
        expect(empty.backends).toEqual([]);
        expect(issues(empty)).toEqual([]);
    });
});

describe('attention', () => {
    it('puts errors first and every backend problem in it', () => {
        const list = issues(inventory(lists()));
        const tones = list.map((i) => i.tone);
        expect(tones.indexOf('warn')).toBeGreaterThan(tones.lastIndexOf('error'));
        const titles = list.map((i) => i.title).join('\n');
        expect(titles).toContain('ontap-san-dr has no backend');
        expect(titles).toContain('legacy-nfs is offline');
        expect(titles).toContain('worker-6');
        expect(titles).toContain('dr-replica');
        expect(titles).toContain('suspended');
    });
});

describe('growth', () => {
    const inv = inventory(lists());
    it('ends at the total, stacked by backend', () => {
        const g = growth(inv.volumes, inv.backends, F.NOW);
        const last = g.series.reduce((n, s) => n + (s.values[s.values.length - 1] ?? 0), 0);
        expect(last).toBe(inv.totalBytes);
        expect(g.series.map((s) => s.name)).toContain('No backend');
    });
    it('never decreases', () => {
        const g = growth(inv.volumes, inv.backends, F.NOW);
        for (const s of g.series) for (let i = 1; i < s.values.length; i++) expect(s.values[i] ?? 0).toBeGreaterThanOrEqual(s.values[i - 1] ?? 0);
    });
    it('counts what is recent', () => {
        expect(addedSince(inv.volumes, 30, F.NOW).count).toBeGreaterThan(0);
    });
});

describe('layouts', () => {
    it('keeps every treemap tile inside its box, with areas in proportion', () => {
        const values = [2048, 1536, 900, 800, 750, 600, 500, 500, 400, 300, 250, 250, 150, 120, 100, 50, 50, 20, 10, 10, 5, 5];
        const box = { x: 0, y: 0, w: 1366, h: 220 };
        const tiles = treemap(values, (v) => v, box);
        expect(tiles).toHaveLength(values.length);
        for (const t of tiles) {
            expect(t.x).toBeGreaterThanOrEqual(-1e-6);
            expect(t.y).toBeGreaterThanOrEqual(-1e-6);
            expect(t.x + t.w).toBeLessThanOrEqual(box.w + 1e-6);
            expect(t.y + t.h).toBeLessThanOrEqual(box.h + 1e-6);
        }
        const area = tiles.reduce((n, t) => n + t.w * t.h, 0);
        expect(area).toBeCloseTo(box.w * box.h, 3);
    });

    it('lays the flow out so every column holds the same total', () => {
        const inv = inventory(lists());
        const layout = flows(inv, 'bytes', 400);
        for (const column of [0, 1, 2]) {
            const sum = layout.nodes.filter((n) => n.column === column).reduce((n, x) => n + x.value, 0);
            expect(sum).toBe(layout.total);
        }
        expect(layout.links.every((l) => l.w > 0)).toBe(true);
        expect(flows(inventory(emptyLists()), 'count').nodes).toEqual([]);
    });
});

describe('the ServiceMonitor for Trident', () => {
    it('carries the labels Prometheus selects on, and goes where it looks', () => {
        const own = serviceMonitorFor('trident', { metadata: { name: 'p', namespace: 'monitoring' }, spec: { serviceMonitorSelector: { matchLabels: { release: 'kps' } } } });
        expect(own.namespace).toBe('monitoring');
        expect(own.object).toMatchObject({ metadata: { labels: { release: 'kps' } }, spec: { namespaceSelector: { matchNames: ['trident'] }, endpoints: [{ port: 'metrics' }] } });
        const anywhere = serviceMonitorFor('trident', { metadata: { name: 'p', namespace: 'monitoring' }, spec: { serviceMonitorSelector: {}, serviceMonitorNamespaceSelector: {} } });
        expect(anywhere.namespace).toBe('trident');
    });
});

