// A backend, drawn as a card: what it is, whether Trident can use it, what
// it holds, and the buttons that act on it. The Backends page draws one per
// backend; the panel on a TridentBackendConfig draws the one it made.

import type { BackendView } from '../model/inventory.js';
import { BACKEND_CONFIGS } from '../model/trident.js';
import { percent, plural, size } from '../model/units.js';
import { el } from './dom.js';
import { remember } from './page.js';
import { icon, meter, pill } from './parts.js';
import { backendRef, badge } from './widgets.js';

export function backendCard(b: BackendView, ctx: K8sDockside.Context): HTMLElement {
    const ref = backendRef(b);
    const name = el('div', { class: 'backend-name' }, b.name);
    const head = el(
        'div',
        { class: 'backend-head' },
        badge(b),
        el('div', { style: 'min-width:0' }, name, el('div', { class: 'backend-driver' }, `${b.driver.label} · ${b.protocol}`)),
        el('div', { class: 'backend-state' }, pill(b.state, b.tone), b.tbe && b.tbc?.status?.lastOperationStatus && b.tbc.status.lastOperationStatus !== 'Success' ? pill(`last change ${b.tbc.status.lastOperationStatus.toLowerCase()}`, b.tbc.status.lastOperationStatus === 'Failed' ? 'error' : 'warn') : null),
    );

    const bad = b.tone === 'error' || b.tone === 'warn';
    const sentence = el('p', { class: `backend-sentence${bad ? ' bad' : ''}` }, b.sentence);

    const target = b.target ? el('div', { class: 'target' }, icon('link'), el('span', { class: 'mono' }, b.target)) : null;

    const kv = el(
        'div',
        { class: 'kv' },
        el('div', {}, el('div', { class: 'kv-value' }, String(b.volumes.length)), el('div', { class: 'kv-label' }, 'volumes')),
        el('div', {}, el('div', { class: 'kv-value' }, size(b.bytes)), el('div', { class: 'kv-label' }, 'provisioned')),
        el('div', {}, el('div', { class: 'kv-value' }, String(b.snapshots)), el('div', { class: 'kv-label' }, b.snapshotBytes ? `snapshots · ${size(b.snapshotBytes)}` : 'snapshots')),
    );

    const pools = b.pools.length
        ? el(
              'ul',
              { class: 'pools' },
              ...b.pools.slice(0, 6).map((p) =>
                  el(
                      'li',
                      { title: `${p.name}: ${plural(p.volumes, 'volume')}, ${size(p.bytes)}` },
                      el('span', { class: 'mono', style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, p.name),
                      meter(percent(p.bytes, b.bytes), 'info', p.name),
                      el('span', { class: 'faint' }, `${size(p.bytes)} · ${p.volumes}`),
                  ),
              ),
          )
        : null;

    const facts: string[] = [];
    if (b.limitVolumeSize) facts.push(`volumes up to ${size(b.limitVolumeSize)}`);
    if (b.spec.limitAggregateUsage) facts.push(`aggregates kept under ${b.spec.limitAggregateUsage}`);
    if (b.spec.storagePrefix) facts.push(`prefix “${b.spec.storagePrefix}”`);
    if (b.spec.autoExportPolicy) facts.push('automatic export policies');
    if ((b.spec.storage?.length ?? 0) > 0) facts.push(plural(b.spec.storage?.length ?? 0, 'virtual pool'));

    const foot = el('div', { class: 'backend-foot' });
    if (b.tbc) foot.append(pill(`config ${b.tbc.metadata.namespace}/${b.tbc.metadata.name}`, '', 'The TridentBackendConfig behind it'));
    else if (b.tbe) foot.append(pill('made with tridentctl', '', 'No TridentBackendConfig: it is managed with tridentctl'));
    if (b.tbc?.status?.deletionPolicy || b.tbc?.spec?.deletionPolicy) foot.append(pill(`on delete: ${b.tbc.status?.deletionPolicy || b.tbc.spec?.deletionPolicy}`, ''));
    if (b.spec.credentials?.name) foot.append(pill(`secret ${b.spec.credentials.name}`, '', 'The credentials are a Secret; the plugin never reads it'));
    const buttons = el('div', { class: 'backend-buttons' });

    const volumesBtn = el('button', { type: 'button', class: 'btn' }, 'Volumes');
    volumesBtn.addEventListener('click', () => {
        remember('volumes-backend', b.key);
        void k8sdockside.openView('volumes');
    });
    buttons.append(volumesBtn);
    if (b.tbc && ctx.write) {
        const tbcRef = { kind: BACKEND_CONFIGS, namespace: b.tbc.metadata.namespace ?? '', name: b.tbc.metadata.name };
        const suspend = el('button', { type: 'button', class: 'btn' }, b.suspended ? 'Resume' : 'Suspend');
        suspend.title = b.suspended ? 'Let Trident place new volumes here again' : 'Stop Trident placing new volumes here; existing ones keep working';
        suspend.addEventListener('click', () => void k8sdockside.run(b.suspended ? 'resume-backend' : 'suspend-backend', tbcRef).catch(() => undefined));
        buttons.append(suspend);
    }
    if (ref) {
        const openBtn = el('button', { type: 'button', class: 'btn' }, 'Open');
        openBtn.addEventListener('click', () => void k8sdockside.open(ref));
        buttons.append(openBtn);
    }
    foot.append(buttons);

    return el(
        'article',
        { class: `backend c-${b.color}` },
        head,
        sentence,
        target,
        kv,
        pools,
        facts.length ? el('div', { class: 'faint', style: 'font-size:12px' }, facts.join(' · ')) : null,
        b.driver.gives ? el('div', { class: 'faint', style: 'font-size:12px' }, `Each volume is ${b.driver.gives}.`) : null,
        foot,
    );
}
