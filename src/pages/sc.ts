// The panel on a StorageClass: for a Trident class, what it can reach and
// what it has handed out; for any other, one line saying so.

import { inventory } from '../model/inventory.js';
import { isTridentClass, type StorageClass } from '../model/trident.js';
import { plural, size } from '../model/units.js';
import { byId, el, replace } from '../ui/dom.js';
import { loadLists, start } from '../ui/page.js';
import { facts, nothing, openName, pill, segments, swatch } from '../ui/parts.js';
import { backendRef } from '../ui/widgets.js';

start('panel', async () => {
    const host = byId('panel');
    const sc = (await k8sdockside.object()) as unknown as StorageClass;
    if (!isTridentClass(sc)) {
        replace(host, nothing(`Not a Trident class: it provisions with ${sc.provisioner ?? 'nothing'}.`));
        return;
    }
    const lists = await loadLists(['configs', 'backends', 'volumes', 'pvs', 'claims']);
    lists.classes = [sc];
    const inv = inventory(lists);
    const view = inv.classes[0];
    if (!view) {
        replace(host, nothing('Trident does not recognise this class.'));
        return;
    }
    const mine = inv.volumes.filter((v) => v.storageClass === sc.metadata.name);
    const perBackend = inv.backends.map((b) => ({ b, bytes: mine.filter((v) => v.backendKey === b.key).reduce((n, v) => n + v.bytes, 0) })).filter((x) => x.bytes > 0);

    const chips = el(
        'div',
        { class: 'protocols' },
        ...view.backends.map((name) => {
            const b = inv.backends.find((x) => x.name === name);
            return el('span', { class: 'pill t-none', style: 'gap:6px' }, b ? swatch(b.color) : null, b ? openName(name, backendRef(b)) : name);
        }),
    );

    replace(
        host,
        el(
            'div',
            { class: 'panel-head' },
            el('div', {}, el('div', { class: 'panel-title' }, `${plural(view.volumes, 'volume')} · ${size(view.bytes)}`), el('div', { class: 'panel-sub' }, view.backendType ? `only ${view.backendType} backends` : 'any driver')),
            el('span', { class: 'spacer' }),
            view.isDefault ? pill('cluster default', 'info') : null,
            view.pending ? pill(`${view.pending} pending`, 'warn') : null,
        ),
        view.backends.length ? chips : el('p', { class: 'backend-sentence bad' }, 'No backend matches this class: claims against it will stay Pending.'),
        perBackend.length
            ? el('div', { style: 'margin-top:10px' }, segments(perBackend.map((x) => ({ label: x.b.name, value: x.bytes, color: x.b.color, title: `${x.b.name}: ${size(x.bytes)}` }))))
            : null,
        el(
            'div',
            { style: 'margin-top:10px' },
            facts(
                Object.entries(sc.parameters ?? {})
                    .filter(([k]) => !k.includes('secret'))
                    .map(([k, v]) => [k, el('span', { class: 'mono' }, v)] as [string, Node]),
            ),
        ),
    );
});
