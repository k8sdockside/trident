// The panel on a PersistentVolumeClaim: what Trident gave it.
//
// A claim says a size and a class. What an admin needs is two hops away --
// the PV holds the volume handle, and the TridentVolume holds the backend,
// the pool and the name the volume has on the array -- and this panel makes
// those hops so nobody opens three YAML tabs to answer "which FlexVol is it".

import { inventory } from '../model/inventory.js';
import { isTridentPV, type PersistentVolume, type PersistentVolumeClaim } from '../model/trident.js';
import { percent, size } from '../model/units.js';
import { byId, el, replace } from '../ui/dom.js';
import { loadLists, start } from '../ui/page.js';
import { facts, meter, nothing, openName, pill } from '../ui/parts.js';
import { backendRef, badge } from '../ui/widgets.js';
import { protectView } from '../model/protect.js';
import { exposure, levelPill, loadProtect } from '../ui/protect.js';
import { claimTools } from '../ui/clone.js';

start('panel', async () => {
    const host = byId('panel');
    const claim = (await k8sdockside.object()) as unknown as PersistentVolumeClaim;
    const lists = await loadLists(['configs', 'backends', 'volumes', 'snapshots', 'pvs', 'publications', 'mirrors', 'orchestrators']);
    const pv = lists.pvs.find((p: PersistentVolume) => p.metadata.name === claim.spec?.volumeName);

    if (!pv) {
        replace(host, nothing(claim.status?.phase === 'Pending' ? 'Not bound yet. If its class is a Trident one and it stays Pending, the Trident dashboard says why.' : 'This claim has no volume bound to it.'));
        return;
    }
    if (!isTridentPV(pv)) {
        replace(host, nothing(`Not a Trident volume: ${pv.spec?.csi?.driver ?? 'an in-tree or other driver'} provisioned it.`));
        return;
    }
    // Only this claim's PV matters for the join; keep the rest for the backend lookup.
    const inv = inventory({ ...lists, claims: [claim] });
    const handle = pv.spec?.csi?.volumeHandle || pv.metadata.name;
    const volume = inv.volumes.find((v) => v.name === handle);
    if (!volume) {
        replace(host, nothing(`Trident has no record of ${handle}. The volume may have been deleted from the array or never imported.`, 'alert'));
        return;
    }
    const backend = inv.backends.find((b) => b.key === volume.backendKey);
    const share = backend ? percent(volume.bytes, backend.bytes) : 0;

    replace(
        host,
        el(
            'div',
            { class: 'panel-head' },
            backend ? badge(backend) : null,
            el('div', {}, el('div', { class: 'panel-title' }, `${size(volume.bytes)} ${volume.protocol} volume`), el('div', { class: 'panel-sub' }, backend ? `on ${backend.name} · ${backend.driver.label}` : 'its backend is gone')),
            el('span', { class: 'spacer' }),
            pill(volume.state, volume.tone),
            volume.mirrored ? pill(`mirror ${volume.mirrored}`, 'info') : null,
        ),
        el(
            'div',
            { class: 'panel-grid' },
            facts([
                ['On the array', el('span', { class: 'mono' }, volume.internalName || '—')],
                ['Backend', backend ? openName(backend.name, backendRef(backend)) : 'missing'],
                ['Pool', el('span', { class: 'mono' }, volume.pool || '—')],
                ['Target', backend?.target || '—'],
            ]),
            facts([
                ['Access', `${volume.accessMode || '—'} · ${volume.volumeMode}`],
                ['Attached to', volume.nodes.length ? volume.nodes.join(', ') : 'no node'],
                ['Snapshots', volume.snapshots ? `${volume.snapshots}${volume.snapshotBytes ? `, ${size(volume.snapshotBytes)}` : ''}` : 'none'],
                ['Origin', volume.clonedFrom ? `clone of ${volume.clonedFrom}` : volume.imported ? 'imported from the array' : 'provisioned by Trident'],
            ]),
        ),
        backend
            ? el('div', { style: 'margin-top:10px' }, el('div', { class: 'faint', style: 'font-size:11.5px;margin-bottom:4px' }, `${share.toFixed(share < 1 ? 1 : 0)}% of what ${backend.name} has provisioned`), meter(share, 'info'))
            : null,
    );

    // Clone and snapshot: at the top, where they are seen first.
    host.prepend(await claimTools(claim));

    // Whether Trident Protect covers this claim, when Protect is installed.
    const ns = claim.metadata.namespace ?? '';
    const protect = await loadProtect();
    if (!protect.served) return;
    const view = protectView(protect, [{ namespace: ns, volumes: 1, bytes: volume.bytes }]);
    const app = view.apps.find((a) => a.namespaces.includes(ns));
    const go = el('button', { type: 'button', class: 'btn' }, app ? 'Protection' : 'Protect it');
    go.addEventListener('click', () => void k8sdockside.openView('protect'));
    host.append(
        el(
            'div',
            { class: `protect-line t-${app ? app.tone || 'none' : 'warn'}` },
            el('span', { class: 'protect-line-text' }, app ? `Protected by ${app.name} · newest recovery point ${exposure(app.exposureMs)} old` : `Not protected: no Trident Protect application covers ${ns}.`),
            app ? levelPill(app) : null,
            go,
        ),
    );
});
