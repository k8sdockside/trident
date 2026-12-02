// Backends: one card per storage backend, joined from what was asked for (the
// TridentBackendConfig) and what Trident made of it (the TridentBackend).
//
// The card that matters most is the one with no backend behind it: a config
// with the wrong password or LIF never becomes a backend, and the only place
// the reason is written is status.message. It is drawn first and in full.

import { inventory, type Inventory } from '../model/inventory.js';
import { size } from '../model/units.js';
import { byId, el, replace } from '../ui/dom.js';
import { backendCard } from '../ui/backend-card.js';
import { every, loadLists, start } from '../ui/page.js';
import { card, donut, heading, nothing, segmented, type Part } from '../ui/parts.js';

const REFRESH = 15_000;
type Filter = 'all' | 'problems';
const RANK: Record<string, number> = { error: 0, warn: 1, info: 2, ok: 3, '': 4 };

start('page', async (ctx) => {
    let filter: Filter = 'all';
    let last: Inventory | null = null;
    const body = byId('body');
    const failure = el('p', { class: 'refresh-failure' });
    const control = segmented<Filter>(
        [
            { value: 'all', label: 'All backends' },
            { value: 'problems', label: 'Only problems' },
        ],
        filter,
        (value) => {
            filter = value;
            if (last) draw(last);
        },
        'Filter backends',
    );
    replace(byId('head'), heading('Backends', `The storage Trident provisions from, in ${ctx.contextName}`, control));

    const draw = (inv: Inventory) => {
        const shown = inv.backends.filter((b) => filter === 'all' || b.tone !== 'ok').sort((a, b) => (RANK[a.tone] ?? 9) - (RANK[b.tone] ?? 9) || b.bytes - a.bytes || a.name.localeCompare(b.name));
        replace(
            body,
            failure,
            inv.backends.length ? summary(inv) : null,
            shown.length
                ? el('div', { class: 'backends' }, ...shown.map((b) => backendCard(b, ctx)))
                : nothing(inv.backends.length ? 'Every backend is online. Nothing to show under “Only problems”.' : 'No backend is configured. Create a TridentBackendConfig to give Trident somewhere to put volumes.', inv.backends.length ? 'check' : 'info'),
        );
    };

    const stop = every(
        REFRESH,
        async () => {
            const lists = await loadLists(['configs', 'backends', 'volumes', 'snapshots', 'pvs', 'claims', 'publications']);
            failure.textContent = '';
            document.getElementById('first')?.remove();
            last = inventory(lists);
            draw(last);
        },
        (err) => {
            failure.textContent = err instanceof Error ? err.message : String(err);
        },
    );
    addEventListener('pagehide', stop);
});

function summary(inv: Inventory): HTMLElement {
    const drivers = new Map<string, number>();
    for (const b of inv.backends) drivers.set(b.driver.label, (drivers.get(b.driver.label) ?? 0) + 1);
    const driverParts: Part[] = [...drivers.entries()].sort((a, b) => b[1] - a[1]).map(([label, value], i) => ({ label, value, color: Math.min(i, 7) }));
    const capacityParts: Part[] = inv.backends.filter((b) => b.bytes > 0).map((b) => ({ label: b.name, value: b.bytes, color: b.color }));
    return el(
        'div',
        { class: 'grid grid-2' },
        card('By driver', 'What kind of storage each backend is.', [donut(driverParts, { centre: String(inv.backends.length), unit: 'backends' })], { icon: 'backend' }),
        card('Share of provisioned capacity', 'Each backend’s part of everything Trident has handed out.', [capacityParts.length ? donut(capacityParts, { centre: size(inv.totalBytes), unit: 'provisioned', format: size }) : nothing('No volumes yet.')], { icon: 'capacity' }),
    );
}
