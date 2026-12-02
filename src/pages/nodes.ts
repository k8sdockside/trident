// Nodes: every machine Trident's node plugin runs on, with what it can mount
// and what is mounted there now.
//
// "Can this node mount it" is a protocol question -- an iSCSI LUN needs an
// initiator name, NVMe/TCP a host NQN, FC a WWPN -- and Trident records each
// on the TridentNode when the node plugin registers. A missing one is why a
// pod is stuck ContainerCreating on one node and fine on the next.

import { inventory, type Inventory, type NodeView } from '../model/inventory.js';
import { K8S_NODES, NODES } from '../model/trident.js';
import { plural, size } from '../model/units.js';
import { byId, el, replace } from '../ui/dom.js';
import { every, loadLists, start } from '../ui/page.js';
import { barList, card, clickable, donut, heading, nothing, pill, type Part } from '../ui/parts.js';
import { volumeRef } from '../ui/widgets.js';

const REFRESH = 20_000;

start('page', async (ctx) => {
    replace(byId('head'), heading('Nodes', `Where Trident attaches volumes in ${ctx.contextName}`));
    const body = byId('body');
    const failure = el('p', { class: 'refresh-failure' });

    const stop = every(
        REFRESH,
        async () => {
            const lists = await loadLists(['configs', 'backends', 'volumes', 'publications', 'nodes', 'pvs', 'claims', 'nodePods', 'orchestrators']);
            failure.textContent = '';
            document.getElementById('first')?.remove();
            const inv = inventory(lists);
            if (inv.nodes.length === 0) {
                replace(body, failure, nothing('No TridentNode is registered. Trident’s node plugin registers each machine when it starts; check the trident-node pods.'));
                return;
            }
            replace(body, failure, summary(inv), card('Every node', 'Protocols struck through are not set up on that machine. Each square is a volume attached there, in its backend’s colour.', [el('div', { class: 'nodes' }, ...inv.nodes.map((n) => nodeTile(n, inv)))], { icon: 'node' }));
        },
        (err) => {
            failure.textContent = err instanceof Error ? err.message : String(err);
        },
    );
    addEventListener('pagehide', stop);
});

function summary(inv: Inventory): HTMLElement {
    const states = new Map<string, number>();
    for (const n of inv.nodes) states.set(n.publicationState, (states.get(n.publicationState) ?? 0) + 1);
    const toneOf: Record<string, Part['tone']> = { clean: 'ok', cleanable: 'info', dirty: 'warn' };
    const parts: Part[] = ['clean', 'cleanable', 'dirty'].map((s) => ({ label: s, value: states.get(s) ?? 0, tone: toneOf[s] ?? '' }));
    const ready: Part[] = [
        { label: 'iSCSI initiator', value: inv.nodes.filter((n) => n.iqn).length, color: 0 },
        { label: 'NVMe host NQN', value: inv.nodes.filter((n) => n.nqn).length, color: 1 },
        { label: 'FC WWPNs', value: inv.nodes.filter((n) => n.wwpns > 0).length, color: 2 },
    ];
    const rows = [...inv.nodes]
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 10)
        .map((n) => ({ label: n.name, value: n.bytes, tone: 'info' as const, note: plural(n.volumes.length, 'vol') }));
    return el(
        'div',
        { class: 'grid grid-3' },
        card('Publication state', 'Clean nodes take new attachments. A dirty one was force-detached and waits to be trusted again.', [donut(parts, { centre: String(inv.nodes.length), unit: 'nodes' })], { icon: 'shield' }),
        card('Block protocols ready', 'How many nodes could mount a LUN over each.', [barList(ready.map((r) => ({ label: r.label, value: r.value, color: r.color, note: `of ${inv.nodes.length}` })), String)], { icon: 'plug' }),
        card('Attached capacity', 'The busiest nodes by what is attached right now.', [rows.some((r) => r.value > 0) ? barList(rows, size) : nothing('Nothing is attached anywhere.')], { icon: 'capacity' }),
    );
}

function nodeTile(n: NodeView, inv: Inventory): HTMLElement {
    const nfs = n.services.some((s) => /nfs|rpc/i.test(s)) || n.volumes.some((v) => v.protocol === 'NFS');
    const proto = (label: string, on: boolean | null, title: string) => el('span', { class: `proto${on ? ' on' : ''}`, title, style: on === null ? 'text-decoration:none' : '' }, label);
    const name = el('span', { class: 'node-name' }, n.name);
    clickable(name, () => void k8sdockside.open({ kind: K8S_NODES, namespace: '', name: n.name }), `Open node ${n.name}`);

    const chips = el('div', { class: 'chips' });
    for (const v of n.volumes) {
        const backend = inv.backends.find((b) => b.key === v.backendKey);
        const chip = el('span', { class: `chip c-${backend?.color ?? 7}`, title: `${v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name} · ${size(v.bytes)} · ${v.backendName}` });
        clickable(chip, () => void k8sdockside.open(volumeRef(v, inv)));
        chips.append(chip);
    }

    return el(
        'article',
        { class: 'node' },
        el(
            'div',
            { class: 'node-head' },
            el('span', { class: `dot t-${n.tone}` }),
            name,
            el('span', { class: 'spacer' }),
            n.publicationState !== 'clean' ? pill(n.publicationState, n.publicationState === 'dirty' ? 'warn' : 'info') : null,
            n.pod ? pill(n.podReady ? 'plugin ready' : 'plugin not ready', n.podReady ? 'ok' : 'error') : pill('no plugin pod', 'warn'),
        ),
        el(
            'div',
            { class: 'protocols' },
            proto('NFS', nfs ? true : null, nfs ? 'NFS volumes mount here' : 'Not known until an NFS volume is attached'),
            proto('iSCSI', Boolean(n.iqn), n.iqn || 'No iSCSI initiator name registered'),
            proto('NVMe/TCP', Boolean(n.nqn), n.nqn || 'No NVMe host NQN registered'),
            proto('FC', n.wwpns > 0, n.wwpns ? `${n.wwpns} WWPN(s)` : 'No FC ports registered'),
        ),
        n.volumes.length ? chips : el('div', { class: 'faint', style: 'font-size:12px' }, 'No volumes attached.'),
        el('div', { class: 'faint', style: 'font-size:12px;display:flex;gap:10px;flex-wrap:wrap' }, el('span', {}, `${plural(n.volumes.length, 'volume')} · ${size(n.bytes)}`), n.os ? el('span', {}, n.os) : null, n.ips[0] ? el('span', { class: 'mono' }, n.ips[0]) : null),
        el(
            'div',
            { class: 'foot', style: 'margin:0' },
            (() => {
                const b = el('button', { type: 'button', class: 'link-btn' }, 'TridentNode');
                b.addEventListener('click', () => void k8sdockside.open({ kind: NODES, namespace: inv.orchestrator?.namespace ?? 'trident', name: n.name }));
                return b;
            })(),
        ),
    );
}
