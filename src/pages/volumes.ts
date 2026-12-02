// Volumes: every volume Trident manages, as a map and as a table.
//
// The map is for "where is the space going", the table for "find me that one
// volume". Both follow the same filters, and both open the claim -- the name a
// workload knows its storage by -- rather than the TridentVolume.

import { inventory, type Inventory, type VolumeView } from '../model/inventory.js';
import { compact, percent, plural, size } from '../model/units.js';
import { treemapChart } from '../ui/charts.js';
import { byId, el, replace } from '../ui/dom.js';
import { every, loadLists, remember, remembered, since, start } from '../ui/page.js';
import { card, clickable, heading, icon, meter, nothing, pill, swatch } from '../ui/parts.js';
import { volumeRef } from '../ui/widgets.js';
import { cloneDialog } from '../ui/clone.js';
import { PVCS, type PersistentVolumeClaim } from '../model/trident.js';

const REFRESH = 20_000;

type SortKey = 'claim' | 'size' | 'backend' | 'protocol' | 'nodes' | 'snapshots' | 'age' | 'state';

const COLUMNS: { key: SortKey; label: string; num?: boolean }[] = [
    { key: 'claim', label: 'Claim' },
    { key: 'size', label: 'Size', num: true },
    { key: 'backend', label: 'Backend · pool' },
    { key: 'protocol', label: 'Protocol' },
    { key: 'nodes', label: 'Attached to' },
    { key: 'snapshots', label: 'Snapshots', num: true },
    { key: 'age', label: 'Age', num: true },
    { key: 'state', label: 'State' },
];

start('page', async (ctx) => {
    const state = {
        query: (await remembered<string>('volumes-query', '')).toLowerCase(),
        backend: await remembered<string>('volumes-backend', ''),
        protocol: '',
        sort: 'size' as SortKey,
        asc: false,
    };
    // The backends page hands a backend over through storage; take it once.
    if (state.backend) remember('volumes-backend', '');
    if (state.query) remember('volumes-query', '');

    const head = byId('head');
    const body = byId('body');
    const failure = el('p', { class: 'refresh-failure' });
    let inv: Inventory | null = null;

    const search = el('input', { type: 'search', placeholder: 'Search claims, namespaces, internal names…', 'aria-label': 'Search volumes' });
    search.value = state.query;
    search.addEventListener('input', () => {
        state.query = search.value.trim().toLowerCase();
        draw();
    });
    const backendSelect = el('select', { 'aria-label': 'Backend' });
    backendSelect.addEventListener('change', () => {
        state.backend = backendSelect.value;
        draw();
    });
    const protocolSelect = el('select', { 'aria-label': 'Protocol' });
    protocolSelect.addEventListener('change', () => {
        state.protocol = protocolSelect.value;
        draw();
    });
    const countNote = el('span', { class: 'count-note' });
    const toolbar = el('div', { class: 'toolbar' }, el('label', { class: 'search' }, icon('search'), search), backendSelect, protocolSelect, el('span', { class: 'spacer' }), countNote);

    // The toolbar lives in the header, which is never redrawn, so typing in
    // the search box keeps its focus while the results below change.
    replace(head, heading('Volumes', `Every volume Trident manages in ${ctx.contextName}`), toolbar);

    const options = (select: HTMLSelectElement, all: string, values: [string, string][], current: string) => {
        replace(select, el('option', { value: '' }, all), ...values.map(([value, label]) => el('option', { value, ...(value === current ? { selected: true } : {}) }, label)));
        select.value = current;
    };

    const draw = () => {
        if (!inv) return;
        const backends = inv.backends.filter((b) => b.volumes.length > 0);
        options(backendSelect, 'All backends', backends.map((b) => [b.key, b.name]), state.backend);
        const protocols = [...new Set(inv.volumes.map((v) => v.protocol))].sort();
        options(protocolSelect, 'All protocols', protocols.map((p) => [p, p]), state.protocol);

        const shown = inv.volumes.filter((v) => matches(v, state.query) && (!state.backend || v.backendKey === state.backend) && (!state.protocol || v.protocol === state.protocol));
        const bytes = shown.reduce((n, v) => n + v.bytes, 0);
        countNote.textContent = `${plural(shown.length, 'volume')} · ${size(bytes)}${shown.length !== inv.volumes.length ? ` of ${inv.volumes.length}` : ''}`;
        const sorted = sortVolumes(shown, state.sort, state.asc);
        const current = inv;

        replace(
            body,
            failure,
            inv.volumes.length === 0
                ? nothing('Trident manages no volumes yet. Create a claim against a Trident storage class and it appears here.')
                : el(
                      'div',
                      {},
                      card(
                          'Capacity map',
                          'Area is provisioned size; colour is the backend. Click a tile to open its claim.',
                          [
                              shown.length
                                  ? treemapChart(
                                        shown.map((v) => ({
                                            id: v.name,
                                            label: v.claim?.name ?? v.name,
                                            sub: `${size(v.bytes)} · ${v.claim?.namespace ?? 'unclaimed'}`,
                                            value: v.bytes,
                                            color: current.backends.find((b) => b.key === v.backendKey)?.color ?? 7,
                                            tone: v.tone,
                                            tip: `${v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name}\n${size(v.bytes)} on ${v.backendName || 'no backend'}`,
                                            onPick: () => void k8sdockside.open(volumeRef(v, current)),
                                        })),
                                        220,
                                    )
                                  : nothing('No volume matches the filters.', 'search'),
                          ],
                          { icon: 'grid' },
                      ),
                      card('All volumes', 'Click a column to sort; click a row to open the claim.', [shown.length ? table(sorted, current, state, draw) : nothing('No volume matches the filters.', 'search')], { icon: 'volume' }),
                  ),
        );
    };

    const stop = every(
        REFRESH,
        async () => {
            const lists = await loadLists(['configs', 'backends', 'volumes', 'snapshots', 'pvs', 'claims', 'publications', 'mirrors', 'orchestrators']);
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

function matches(v: VolumeView, query: string): boolean {
    if (!query) return true;
    return [v.name, v.internalName, v.claim?.name, v.claim?.namespace, v.backendName, v.pool, v.storageClass].some((s) => (s ?? '').toLowerCase().includes(query));
}

function sortVolumes(list: VolumeView[], key: SortKey, asc: boolean): VolumeView[] {
    const value = (v: VolumeView): string | number => {
        switch (key) {
            case 'claim':
                return v.claim ? `${v.claim.namespace}/${v.claim.name}` : `~${v.name}`;
            case 'size':
                return v.bytes;
            case 'backend':
                return `${v.backendName}/${v.pool}`;
            case 'protocol':
                return v.protocol;
            case 'nodes':
                return v.nodes.length;
            case 'snapshots':
                return v.snapshots;
            case 'age':
                return -(Date.parse(v.created) || 0);
            case 'state':
                return `${v.tone === 'ok' ? 1 : 0}${v.state}`;
        }
    };
    return [...list].sort((a, b) => {
        const x = value(a);
        const y = value(b);
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        return (asc ? c : -c) || a.name.localeCompare(b.name);
    });
}

function table(rows: VolumeView[], inv: Inventory, state: { sort: SortKey; asc: boolean }, redraw: () => void): HTMLElement {
    const max = Math.max(1, ...rows.map((v) => v.bytes));
    const headRow = el('tr', {});
    for (const col of COLUMNS) {
        const th = el('th', { class: `sortable${col.num ? ' num' : ''}${state.sort === col.key ? ` sorted${state.asc ? ' asc' : ''}` : ''}`, scope: 'col', tabindex: 0 }, col.label);
        const pick = () => {
            if (state.sort === col.key) state.asc = !state.asc;
            else {
                state.sort = col.key;
                state.asc = col.key === 'claim' || col.key === 'backend' || col.key === 'protocol';
            }
            redraw();
        };
        th.addEventListener('click', pick);
        th.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') pick();
        });
        headRow.append(th);
    }
    headRow.append(el('th', { scope: 'col' }, el('span', { class: 'visually-hidden' }, 'Clone')));
    const tbody = el('tbody', {});
    for (const v of rows.slice(0, 500)) {
        const backend = inv.backends.find((b) => b.key === v.backendKey);
        const tr = el(
            'tr',
            {},
            el('td', {}, el('div', { style: 'font-weight:600' }, v.claim?.name ?? v.name), el('div', { class: 'faint', style: 'font-size:11.5px' }, v.claim ? `${v.claim.namespace} · ${v.storageClass || 'no class'}` : 'no claim')),
            el('td', { class: 'num' }, el('div', { class: 'cell-size' }, meter(percent(v.bytes, max), 'info'), el('span', {}, size(v.bytes)))),
            el('td', {}, el('span', { class: 'cell-backend' }, backend ? swatch(backend.color) : null, v.backendName || el('span', { class: 'tone-error' }, 'missing')), v.pool ? el('div', { class: 'faint mono' }, v.pool) : null),
            el('td', {}, `${v.protocol} · ${v.accessMode || '—'}`, v.volumeMode === 'Block' ? el('div', { class: 'faint' }, 'raw block') : null),
            el('td', {}, v.nodes.length ? v.nodes.join(', ') : el('span', { class: 'faint' }, 'not attached')),
            el('td', { class: 'num' }, v.snapshots ? `${v.snapshots}${v.snapshotBytes ? ` · ${size(v.snapshotBytes)}` : ''}` : el('span', { class: 'faint' }, '0')),
            el('td', { class: 'num' }, since(v.created)),
            el('td', {}, pill(v.state, v.tone), v.mirrored ? pill(`mirror ${v.mirrored}`, 'info') : null, v.clonedFrom ? pill('clone', '', `Cloned from ${v.clonedFrom}`) : null, v.imported ? pill('imported', '') : null),
            el('td', { class: 'cell-actions' }, cloneButton(v)),
        );
        clickable(tr, () => void k8sdockside.open(volumeRef(v, inv)), v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name);
        tbody.append(tr);
    }
    const wrap = el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, headRow), tbody));
    if (rows.length > 500) wrap.append(el('p', { class: 'faint' }, `The first 500 of ${compact(rows.length)}. Search to narrow it down.`));
    return wrap;
}

/** Opens the clone form for a volume's claim, over the page. */
function cloneButton(v: VolumeView): HTMLElement | null {
    const ref = v.claim;
    if (!ref) return null;
    const b = el('button', { type: 'button', class: 'btn btn-small', title: `Clone ${ref.namespace}/${ref.name}` }, 'Clone');
    b.addEventListener('click', (e) => {
        e.stopPropagation();
        void k8sdockside
            .get({ kind: PVCS, namespace: ref.namespace, name: ref.name })
            .then((claim) => cloneDialog(claim as unknown as PersistentVolumeClaim, 'claim', (made) => void k8sdockside.open({ kind: PVCS, namespace: ref.namespace, name: made })));
    });
    return b;
}
