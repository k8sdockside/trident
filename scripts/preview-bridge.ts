// A stand-in for the app's bridge, for `npm run preview`: every list comes
// from src/fixtures.ts, `openView` moves between the preview pages, and
// anything that would change the cluster says so in a toast instead.

import { LISTS, PODS_BY_SELECTOR, backendConfigs, claims, prometheus, protectApps, storageClasses } from '../src/fixtures.js';

declare global {
    interface Window {
        __preview: { page: string; theme: string; object: string };
    }
}

const store = new Map<string, unknown>();
try {
    for (const [k, v] of Object.entries(JSON.parse(sessionStorage.getItem('trident-preview') ?? '{}'))) store.set(k, v);
} catch {
    /* a file:// page may have no session storage */
}
const save = () => {
    try {
        sessionStorage.setItem('trident-preview', JSON.stringify(Object.fromEntries(store)));
    } catch {
        /* see above */
    }
};

const OBJECTS: Record<string, unknown> = {
    pvc: claims[0],
    sc: storageClasses[0],
    node: { metadata: { name: 'worker-4' } },
    tbc: backendConfigs[backendConfigs.length - 1],
    tbc2: backendConfigs[0],
    papp: protectApps[1],
};

function toast(text: string): void {
    const node = document.createElement('div');
    node.textContent = text;
    node.style.cssText = 'position:fixed;bottom:16px;right:16px;background:#111827;color:#fff;padding:8px 12px;border-radius:8px;font:12px system-ui;z-index:99;box-shadow:0 6px 20px rgba(0,0,0,.3)';
    document.body.append(node);
    setTimeout(() => node.remove(), 2200);
}

const { page, theme, object } = window.__preview;
const go = (target: string) => {
    location.href = `${target}.${theme}.html`;
};

const bridge = {
    ready: async () => ({
        pluginId: 'trident',
        viewId: page,
        sectionId: '',
        object: null,
        contextId: 'preview',
        contextName: 'prod-eu-west',
        readable: [],
        write: true,
        actions: [],
        theme: { id: `k8sdockside-${theme}`, base: theme, tokens: {} },
        plugin: {
            links: [
                { label: 'Trident documentation', url: 'https://docs.netapp.com/us-en/trident/' },
                { label: 'GitHub', url: 'https://github.com/NetApp/trident' },
            ],
        },
    }),
    list: async ({ kind, selector }: { kind: string; selector?: string }) => {
        if (kind === 'pods') return PODS_BY_SELECTOR[selector ?? ''] ?? [];
        if (!(kind in LISTS)) throw new Error(`the cluster does not serve ${kind}`);
        return LISTS[kind];
    },
    object: async () => OBJECTS[object],
    get: async () => OBJECTS[object],
    open: async (ref: { kind: string; name: string; namespace?: string }) => toast(`Would open ${ref.kind} ${ref.namespace ? `${ref.namespace}/` : ''}${ref.name}`),
    openView: async (id: string) => go(id),
    openUrl: async (url: string) => toast(`Would open ${url}`),
    summary: async () => ({ pluginId: 'trident', installed: true, checked: true, requirements: [], cards: [], error: '' }),
    charts: async ({ minutes = 60 } = {}) => prometheus(minutes),
    storage: {
        get: async (key: string) => store.get(key) ?? null,
        set: async (key: string, value: unknown) => {
            store.set(key, value);
            save();
            return null;
        },
        remove: async (key: string) => {
            store.delete(key);
            save();
            return null;
        },
        keys: async () => [...store.keys()],
    },
    run: async (id: string) => {
        toast(`Would ask to run “${id}”`);
        return { created: '' };
    },
    actions: async () => [],
    resize: async () => null,
    watch: () => () => undefined,
    namespaces: async () => [...new Set(claims.map((c) => (c as { metadata: { namespace: string } }).metadata.namespace))],
    patch: async (r: { name: string }) => {
        toast(`Would ask to change ${r.name}`);
        return null;
    },
    create: async (r: { kind: string; object: { kind?: string; metadata?: { name?: string; generateName?: string } } }) => {
        toast(`Would ask to create ${r.object.kind} ${r.object.metadata?.name ?? `${r.object.metadata?.generateName ?? ''}…`}`);
        return { name: r.object.metadata?.name ?? 'new' };
    },
    edit: async () => null,
    logs: async () => null,
    on: () => () => undefined,
};

(window as unknown as { k8sdockside: unknown }).k8sdockside = bridge;
