// @vitest-environment happy-dom
//
// Does each page actually draw?
//
// The model tests say the Trident knowledge is right; this says the pages put
// it on the screen. Each page module runs against a stub of the bridge fed by
// the fixtures, and the test reads the text that comes out -- and checks the
// page did not end up showing "That did not work".

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LISTS, PODS_BY_SELECTOR, backendConfigs, claims, prometheus, storageClasses } from '../fixtures.js';

let opened: unknown[] = [];

function bridge(lists: Record<string, unknown[]>, object: unknown = null, charts = true) {
    return {
        ready: async () => ({ pluginId: 'trident', viewId: '', sectionId: '', object: null, contextId: 't', contextName: 'test-cluster', readable: [], write: true, actions: [], theme: { id: 'x', base: 'dark', tokens: {} } }),
        object: async () => object,
        list: async ({ kind, selector }: { kind: string; selector?: string }) => {
            if (kind === 'pods') return Object.keys(lists).length ? (PODS_BY_SELECTOR[selector ?? ''] ?? []) : [];
            if (!(kind in lists)) throw new Error(`the cluster does not serve ${kind}`);
            return lists[kind];
        },
        get: async () => object,
        open: async (ref: unknown) => void opened.push(ref),
        openView: async () => null,
        openUrl: async () => null,
        summary: async () => ({ pluginId: 'trident', installed: false, checked: true, requirements: [{ kind: 'crd:tridentbackends.trident.netapp.io', label: 'Trident backends', optional: false, served: false, error: '' }], cards: [], error: '' }),
        charts: async () =>
            charts
                ? prometheus(360)
                : { attached: true, range: 60, charts: [], source: { endpoint: {}, configured: '', available: false, error: '', describe: '' } },
        storage: { get: async () => null, set: async () => null, remove: async () => null, keys: async () => [] },
        run: async () => ({ created: '' }),
        actions: async () => [],
        resize: async () => null,
        watch: () => () => {},
        namespaces: async () => [],
        patch: async () => null,
        create: async () => ({ name: '' }),
        edit: async () => null,
        logs: async () => null,
        on: () => () => {},
    };
}

const PAGES: Record<string, () => Promise<unknown>> = {
    overview: () => import('./overview.js'),
    backends: () => import('./backends.js'),
    volumes: () => import('./volumes.js'),
    topology: () => import('./topology.js'),
    nodes: () => import('./nodes.js'),
    pvc: () => import('./pvc.js'),
    sc: () => import('./sc.js'),
    node: () => import('./node.js'),
    tbc: () => import('./tbc.js'),
};

const PAGE = '<div id="page"><div id="head"></div><p id="first"></p><div id="body"></div></div>';
const PANEL = '<div id="panel"></div>';

async function render(page: string, html: string, lists: Record<string, unknown[]>, object: unknown = null, charts = true): Promise<string> {
    document.body.innerHTML = html;
    (globalThis as unknown as { k8sdockside: unknown }).k8sdockside = bridge(lists, object, charts);
    vi.resetModules();
    await PAGES[page]?.();
    for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
    return document.body.textContent ?? '';
}

beforeEach(() => {
    opened = [];
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
    vi.useRealTimers();
    dispatchEvent(new Event('pagehide'));
});

describe('the dashboard', () => {
    it('leads with a verdict and the numbers', async () => {
        const text = await render('overview', PAGE, LISTS);
        expect(text).not.toContain('That did not work');
        expect(text).toContain('Degraded');
        expect(text).toContain('Trident 25.06.1');
        expect(text).toContain('Provisioned capacity over time');
        expect(text).toContain('Capacity by backend');
        expect(text).toContain('Where the capacity is');
        expect(text).toContain('ontap-san-dr has no backend');
        expect(text).toContain('Operation latency');
    });

    it('says when there is no Prometheus, and draws the rest anyway', async () => {
        const text = await render('overview', PAGE, LISTS, null, false);
        expect(text).toContain('No Prometheus found');
        expect(text).toContain('Volumes by protocol');
    });

    it('says Trident is not here rather than drawing an empty dashboard', async () => {
        const text = await render('overview', PAGE, {});
        expect(text).toContain('Trident is not running in this cluster');
        expect(text).toContain('Trident backends');
    });
});

describe('the views', () => {
    it('draws every backend, the failed config included', async () => {
        const text = await render('backends', PAGE, LISTS);
        expect(text).not.toContain('That did not work');
        for (const name of ['ontap-nas-gold', 'ontap-san-nvme', 'anf-premium', 'legacy-nfs', 'ontap-san-dr']) expect(text).toContain(name);
        expect(text).toContain('i/o timeout');
        expect(text).toContain('made with tridentctl');
    });

    it('lists every volume', async () => {
        const text = await render('volumes', PAGE, LISTS);
        expect(text).not.toContain('That did not work');
        expect(text).toContain('postgres-data-0');
        expect(text).toContain('missing_backend');
        expect(text).toContain('30 volumes');
    });

    it('draws the flow and the classes', async () => {
        const text = await render('topology', PAGE, LISTS);
        expect(text).not.toContain('That did not work');
        expect(text).toContain('Storage flow');
        expect(text).toContain('gold-nfs');
        expect(text).toContain('No backend matches this class');
    });

    it('draws every node', async () => {
        const text = await render('nodes', PAGE, LISTS);
        expect(text).not.toContain('That did not work');
        expect(text).toContain('worker-6');
        expect(text).toContain('plugin not ready');
        expect(text).toContain('dirty');
    });
});

describe('the panels', () => {
    it('on a claim: the array name and the backend', async () => {
        const text = await render('pvc', PANEL, LISTS, claims[0]);
        expect(text).toContain('NVMe/TCP');
        expect(text).toContain('ontap-san-nvme');
        expect(text).toContain('k8s_pvc_');
    });

    it('on a claim that is not Trident’s: one line', async () => {
        const text = await render('pvc', PANEL, { ...LISTS, persistentvolumes: [{ metadata: { name: 'pv-x' }, spec: { csi: { driver: 'ebs.csi.aws.com' } } }] }, { metadata: { name: 'x', namespace: 'y' }, spec: { volumeName: 'pv-x' } });
        expect(text).toContain('Not a Trident volume');
    });

    it('on a storage class', async () => {
        expect(await render('sc', PANEL, LISTS, storageClasses[0])).toContain('cluster default');
        expect(await render('sc', PANEL, LISTS, storageClasses[5])).toContain('Not a Trident class');
    });

    it('on a node', async () => {
        const text = await render('node', PANEL, LISTS, { metadata: { name: 'worker-1' } });
        expect(text).toContain('iqn.1994-05.com.redhat:worker-1');
    });

    it('on a backend config that failed', async () => {
        const text = await render('tbc', PANEL, LISTS, backendConfigs[backendConfigs.length - 1]);
        expect(text).toContain('i/o timeout');
    });
});
