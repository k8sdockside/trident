// Topology: storage class -> backend -> namespace, as one flow.
//
// It answers the two questions a storage admin is asked most -- "who is
// using this array?" and "where does this class actually put things?" -- in
// one drawing. Under it, every Trident storage class with what it asks for.

import { flows, type Measure } from '../model/flows.js';
import { inventory, type ClassView, type Inventory } from '../model/inventory.js';
import { STORAGE_CLASSES } from '../model/trident.js';
import { plural, size } from '../model/units.js';
import { flowChart } from '../ui/charts.js';
import { byId, el, replace } from '../ui/dom.js';
import { every, loadLists, remember, remembered, start } from '../ui/page.js';
import { card, heading, nothing, openName, pill, segmented, swatch } from '../ui/parts.js';
import { backendRef } from '../ui/widgets.js';

const REFRESH = 30_000;

start('page', async (ctx) => {
    let measure = await remembered<Measure>('topology-measure', 'bytes');
    let inv: Inventory | null = null;
    const body = byId('body');
    const failure = el('p', { class: 'refresh-failure' });
    const control = segmented<Measure>(
        [
            { value: 'bytes', label: 'By capacity' },
            { value: 'count', label: 'By volume count' },
        ],
        measure,
        (value) => {
            measure = value;
            remember('topology-measure', value);
            draw();
        },
        'Measure',
    );
    replace(byId('head'), heading('Topology', `How storage flows from class to backend to namespace in ${ctx.contextName}`, control));

    const draw = () => {
        if (!inv) return;
        const current = inv;
        const fmt = measure === 'bytes' ? size : (n: number) => plural(n, 'volume');
        const tall = Math.max(320, Math.min(720, Math.max(current.classes.length, current.backends.length, namespaces(current)) * 46));
        const layout = flows(current, measure, tall);
        const pick = (id: string) => {
            const [kind, ...rest] = id.split(':');
            const key = rest.join(':');
            if (kind === 'sc' && !key.startsWith('(')) void k8sdockside.open({ kind: STORAGE_CLASSES, namespace: '', name: key });
            if (kind === 'be') {
                const b = current.backends.find((x) => x.key === key);
                const ref = b ? backendRef(b) : null;
                if (ref) void k8sdockside.open(ref);
            }
            if (kind === 'ns' && !key.startsWith('(')) {
                remember('volumes-query', key);
                void k8sdockside.openView('volumes');
            }
        };
        replace(
            body,
            failure,
            card(
                'Storage flow',
                'Each band is volumes travelling from a storage class (left) through the backend that holds them (middle, in its colour) to the namespace that claimed them (right). Hover a node to trace it; click to open it.',
                [layout.nodes.length ? flowChart(layout, fmt, pick) : nothing('No volumes yet, so nothing flows.')],
                { icon: 'flow' },
            ),
            classes(current),
        );
    };

    const stop = every(
        REFRESH,
        async () => {
            const lists = await loadLists(['configs', 'backends', 'volumes', 'pvs', 'claims', 'classes']);
            failure.textContent = '';
            document.getElementById('first')?.remove();
            inv = inventory(lists);
            draw();
        },
        (err) => {
            failure.textContent = err instanceof Error ? err.message : String(err);
        },
    );
    addEventListener('pagehide', stop);
});

function namespaces(inv: Inventory): number {
    return new Set(inv.volumes.map((v) => v.claim?.namespace ?? '')).size;
}

function classes(inv: Inventory): HTMLElement {
    if (inv.classes.length === 0) {
        return card('Storage classes', '', [nothing('No storage class names csi.trident.netapp.io as its provisioner, so nothing can ask Trident for a volume yet.')], { icon: 'layers' });
    }
    return card('Storage classes', 'Every class Trident provisions for, and the backends it can place volumes on.', [el('div', { class: 'backends' }, ...inv.classes.map((c) => classCard(c, inv)))], { icon: 'layers' });
}

/** The parameters Trident reads, in words, for the ones that are not obvious. */
const PARAM_WORDS: Record<string, string> = {
    backendType: 'driver',
    storagePools: 'only these pools',
    additionalStoragePools: 'also these pools',
    excludeStoragePools: 'never these pools',
    provisioningType: 'provisioning',
    snapshots: 'needs snapshots',
    clones: 'needs clones',
    encryption: 'encryption',
    media: 'media',
    IOPS: 'IOPS',
    selector: 'pool labels',
    fsType: 'filesystem',
    'csi.storage.k8s.io/fstype': 'filesystem',
    trident_nasType: 'NAS protocol',
};

function classCard(c: ClassView, inv: Inventory): HTMLElement {
    const params = Object.entries(c.sc.parameters ?? {}).filter(([k]) => !k.includes('secret-name') && !k.includes('secret-namespace'));
    const backendChips = c.backends.map((name) => {
        const b = inv.backends.find((x) => x.name === name);
        return el('span', { class: 'pill t-none', style: 'gap:6px' }, b ? swatch(b.color) : null, name);
    });
    return el(
        'article',
        { class: `backend t-${c.pending > 0 ? 'warn' : c.backends.length === 0 ? 'error' : 'info'}` },
        el(
            'div',
            { class: 'backend-head' },
            el('div', { style: 'min-width:0' }, openName(c.name, { kind: STORAGE_CLASSES, namespace: '', name: c.name }, 'link-name backend-name'), el('div', { class: 'backend-driver' }, `${c.sc.reclaimPolicy ?? 'Delete'} on release · ${c.sc.volumeBindingMode === 'WaitForFirstConsumer' ? 'binds when a pod needs it' : 'binds immediately'}${c.sc.allowVolumeExpansion ? ' · expandable' : ''}`)),
            el('div', { class: 'backend-state' }, c.isDefault ? pill('cluster default', 'info') : null, c.pending ? pill(`${c.pending} pending`, 'warn') : null),
        ),
        el(
            'div',
            { class: 'kv' },
            el('div', {}, el('div', { class: 'kv-value' }, String(c.volumes)), el('div', { class: 'kv-label' }, 'volumes')),
            el('div', {}, el('div', { class: 'kv-value' }, size(c.bytes)), el('div', { class: 'kv-label' }, 'provisioned')),
            el('div', {}, el('div', { class: 'kv-value' }, String(c.backends.length)), el('div', { class: 'kv-label' }, 'eligible backends')),
        ),
        c.backends.length ? el('div', { class: 'protocols' }, ...backendChips) : el('p', { class: 'backend-sentence bad' }, 'No backend matches this class. A claim against it will stay Pending.'),
        params.length
            ? el(
                  'dl',
                  { class: 'facts', style: 'font-size:12px' },
                  ...params.flatMap(([k, v]) => [el('dt', { title: k }, PARAM_WORDS[k] ?? k), el('dd', { class: 'mono' }, v)]),
              )
            : el('p', { class: 'faint', style: 'margin:0;font-size:12px' }, 'No parameters: any Trident backend may serve it.'),
    );
}
