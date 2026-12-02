// The panel on a Node: what Trident has attached here and what the machine
// can mount. Draining a node moves these; a missing initiator is why a pod
// will not start here.

import { inventory } from '../model/inventory.js';
import { size } from '../model/units.js';
import { byId, el, replace } from '../ui/dom.js';
import { loadLists, start } from '../ui/page.js';
import { facts, nothing, openName, pill, swatch } from '../ui/parts.js';
import { volumeRef } from '../ui/widgets.js';

start('panel', async () => {
    const host = byId('panel');
    const node = await k8sdockside.object();
    const lists = await loadLists(['configs', 'backends', 'volumes', 'publications', 'nodes', 'pvs', 'claims', 'nodePods', 'orchestrators']);
    const inv = inventory(lists);
    const view = inv.nodes.find((n) => n.name === node.metadata.name);
    if (!view) {
        replace(host, nothing('Trident’s node plugin has not registered this machine, so no Trident volume can be attached here.'));
        return;
    }
    const list = el('ul', { class: 'pools', style: 'margin-top:10px' });
    for (const v of view.volumes) {
        const b = inv.backends.find((x) => x.key === v.backendKey);
        list.append(
            el(
                'li',
                {},
                el('span', { style: 'display:flex;gap:6px;align-items:center;min-width:0' }, b ? swatch(b.color) : null, openName(v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name, volumeRef(v, inv))),
                el('span', { class: 'faint' }, `${v.protocol} · ${v.backendName}`),
                el('span', {}, size(v.bytes)),
            ),
        );
    }
    replace(
        host,
        el(
            'div',
            { class: 'panel-head' },
            el('div', {}, el('div', { class: 'panel-title' }, `${view.volumes.length} Trident volume${view.volumes.length === 1 ? '' : 's'} attached · ${size(view.bytes)}`), el('div', { class: 'panel-sub' }, view.os || '')),
            el('span', { class: 'spacer' }),
            pill(view.publicationState, view.publicationState === 'clean' ? 'ok' : view.publicationState === 'dirty' ? 'warn' : 'info'),
            view.pod ? pill(view.podReady ? 'plugin ready' : 'plugin not ready', view.podReady ? 'ok' : 'error') : pill('no plugin pod', 'warn'),
        ),
        facts([
            ['iSCSI initiator', el('span', { class: 'mono' }, view.iqn || 'not set up')],
            ['NVMe host NQN', el('span', { class: 'mono' }, view.nqn || 'not set up')],
            ['FC ports', view.wwpns ? String(view.wwpns) : 'none'],
            ['Addresses', view.ips.join(', ')],
        ]),
        view.volumes.length ? list : null,
    );
});
