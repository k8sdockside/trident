// Cloning a claim from the GUI: one form, shown in the claim's own panel or as
// a dialog from the Volumes view, and a line that follows the new claim until
// it is bound -- or says, in Kubernetes' own words, why it is not.

import { cloneObject, cloneSize, freeName, snapshotObject, snapshotsOf, VOLUME_SNAPSHOTS, type CloneSource, type VolumeSnapshot } from '../model/clone.js';
import { SNAPSHOT_CLASSES, type SnapshotClass } from '../model/protect.js';
import { CSI_DRIVER, PVCS, type PersistentVolumeClaim } from '../model/trident.js';
import { size } from '../model/units.js';
import { el, replace } from './dom.js';
import { dialog, field, input, needName, select } from './form.js';
import { maybeList } from './page.js';
import { pill } from './parts.js';

export interface CloneContext {
    claims: PersistentVolumeClaim[];
    snapshots: VolumeSnapshot[];
    classes: SnapshotClass[];
}

/** What the form needs to know about the claim's namespace. */
export async function cloneContext(claim: PersistentVolumeClaim): Promise<CloneContext> {
    const ns = claim.metadata.namespace ?? '';
    const [claims, snapshots, classes] = await Promise.all([
        maybeList({ kind: PVCS, namespace: ns }),
        maybeList({ kind: VOLUME_SNAPSHOTS, namespace: ns }),
        maybeList({ kind: SNAPSHOT_CLASSES }),
    ]);
    return {
        claims: claims as unknown as PersistentVolumeClaim[],
        snapshots: snapshotsOf(claim, snapshots as unknown as VolumeSnapshot[]),
        classes: (classes as unknown as SnapshotClass[]).filter((c) => c.driver === CSI_DRIVER),
    };
}

type Route = 'claim' | 'new-snapshot' | 'snapshot';

/**
 * The fields, and a function that makes the objects from them. `start` picks
 * the route the form opens on; `snapshot` the existing snapshot to start from.
 */
function fields(claim: PersistentVolumeClaim, ctx: CloneContext, start: Route, snapshot = '') {
    const taken = ctx.claims.map((c) => c.metadata.name);
    const ready = ctx.snapshots.filter((s) => s.status?.readyToUse);
    const routes: { value: Route; label: string }[] = [
        { value: 'claim', label: 'Clone it directly — fastest' },
        { value: 'new-snapshot', label: 'Snapshot it first, then clone — keeps the snapshot' },
    ];
    if (ready.length) routes.push({ value: 'snapshot', label: 'From a snapshot it already has' });
    const route = select(routes, ready.length || start !== 'snapshot' ? start : 'claim');
    const name = input(freeName(claim.metadata.name, taken));
    const original = claim.status?.capacity?.storage ?? claim.spec?.resources?.requests?.storage ?? '';
    const sizeIn = input('', { placeholder: `${original} (same as the original)` });
    const sizeNote = el('span', { class: 'fld-hint' });
    const snapName = input(freeName(claim.metadata.name, ctx.snapshots.map((s) => s.metadata.name), 'snap'));
    const snapClass = select(
        ctx.classes.length ? ctx.classes.map((c) => ({ value: c.metadata.name, label: c.metadata.name })) : [{ value: '', label: 'the cluster’s default class' }],
        ctx.classes.find((c) => c.metadata.annotations?.['snapshot.storage.kubernetes.io/is-default-class'] === 'true')?.metadata.name ?? ctx.classes[0]?.metadata.name ?? '',
    );
    const existing = select(
        ready.map((s) => ({ value: s.metadata.name, label: `${s.metadata.name}${s.status?.restoreSize ? ` · ${s.status.restoreSize}` : ''}${s.status?.creationTime ? ` · ${new Date(s.status.creationTime).toLocaleString()}` : ''}` })),
        snapshot || ready[0]?.metadata.name || '',
    );
    const why = el('p', { class: 'note' });
    const rows = {
        snapName: field('Snapshot name', snapName),
        snapClass: field('Snapshot class', snapClass),
        existing: field('Snapshot', existing),
    };
    const sync = () => {
        const r = route.value as Route;
        rows.snapName.hidden = r !== 'new-snapshot';
        rows.snapClass.hidden = r !== 'new-snapshot';
        rows.existing.hidden = r !== 'snapshot';
        why.textContent =
            r === 'claim'
                ? 'Trident asks the array for a clone of the volume as it is now. On ONTAP that is a FlexClone: ready in seconds, and it uses no extra space until the two start to differ.'
                : r === 'new-snapshot'
                  ? 'Takes a VolumeSnapshot now, then clones from it. The snapshot stays, so you can make more copies of this moment, or go back to it.'
                  : 'Clones the volume as it was when the snapshot was taken.';
        const s = cloneSize(claim, sizeIn.value);
        sizeNote.textContent = s.error || (sizeIn.value.trim() ? `${size(s.bytes)}.` : 'Leave empty for the same size. It can be larger, never smaller.');
        sizeNote.classList.toggle('tone-error', !!s.error);
    };
    route.addEventListener('change', sync);
    sizeIn.addEventListener('input', sync);
    sync();

    const nodes: Node[] = [
        field('How', route),
        why,
        field('New claim', name, `In ${claim.metadata.namespace}, on ${claim.spec?.storageClassName ?? 'the same class'} — a clone stays in its namespace and class.`),
        el('label', { class: 'fld' }, el('span', { class: 'fld-label' }, 'Size'), sizeIn, sizeNote),
        rows.snapName,
        rows.snapClass,
        rows.existing,
    ];

    const build = (): { snapshot: object | null; claim: object; name: string } => {
        const r = route.value as Route;
        const newName = needName(name.value, 'The new claim’s name');
        if (taken.includes(newName)) throw new Error(`${newName} already exists in ${claim.metadata.namespace}.`);
        const s = cloneSize(claim, sizeIn.value);
        if (s.error) throw new Error(s.error);
        let source: CloneSource = { kind: 'claim' };
        let snap: object | null = null;
        if (r === 'new-snapshot') {
            const sn = needName(snapName.value, 'The snapshot’s name');
            source = { kind: 'new-snapshot', snapshotName: sn, snapshotClass: snapClass.value };
            snap = snapshotObject(claim, sn, snapClass.value);
        } else if (r === 'snapshot') {
            if (!existing.value) throw new Error('Pick a snapshot.');
            source = { kind: 'snapshot', snapshotName: existing.value };
        }
        return { snapshot: snap, claim: cloneObject(claim, { name: newName, size: sizeIn.value, source }), name: newName };
    };
    return { nodes, build };
}

async function make(claim: PersistentVolumeClaim, objects: { snapshot: object | null; claim: object }): Promise<void> {
    const ns = claim.metadata.namespace ?? '';
    if (objects.snapshot) await k8sdockside.create({ kind: VOLUME_SNAPSHOTS, namespace: ns, object: objects.snapshot });
    await k8sdockside.create({ kind: PVCS, namespace: ns, object: objects.claim });
}

/** The clone form as a dialog over the page. */
export async function cloneDialog(claim: PersistentVolumeClaim, start: Route = 'claim', onMade?: (name: string) => void): Promise<void> {
    const ctx = await cloneContext(claim);
    const f = fields(claim, ctx, start);
    dialog(`Clone ${claim.metadata.name}`, `A new claim with a copy of ${claim.metadata.name}’s data. The original is not touched.`, f.nodes, {
        label: 'Clone',
        run: async () => {
            const objects = f.build();
            await make(claim, objects);
            onMade?.(objects.name);
        },
    });
}

/**
 * The clone form inline, in a panel: the panel grows to hold it, which a
 * dialog in a short panel frame could not. Resolves with the new claim's name
 * once it has been made, or null when the user closes it.
 */
export async function cloneInline(host: HTMLElement, claim: PersistentVolumeClaim, start: Route, snapshot = ''): Promise<string | null> {
    const ctx = await cloneContext(claim);
    const f = fields(claim, ctx, start, snapshot);
    return new Promise((resolve) => {
        const error = el('p', { class: 'dlg-error', role: 'alert' });
        const go = el('button', { type: 'submit', class: 'btn btn-primary' }, 'Clone');
        const cancel = el('button', { type: 'button', class: 'btn' }, 'Cancel');
        const form = el('form', { class: 'inline-form' }, el('h3', {}, `Clone ${claim.metadata.name}`), ...f.nodes, error, el('div', { class: 'dlg-buttons' }, cancel, go));
        cancel.addEventListener('click', () => {
            replace(host);
            resolve(null);
        });
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            error.textContent = '';
            go.disabled = true;
            let made = '';
            try {
                const objects = f.build();
                made = objects.name;
                make(claim, objects).then(
                    () => {
                        replace(host);
                        resolve(made);
                    },
                    (err: unknown) => {
                        const m = err instanceof Error ? err.message : String(err);
                        if (!/declined/.test(m)) error.textContent = m;
                        go.disabled = false;
                    },
                );
            } catch (err) {
                error.textContent = err instanceof Error ? err.message : String(err);
                go.disabled = false;
            }
        });
        replace(host, form);
        (form.querySelector('select, input') as HTMLElement | null)?.focus();
    });
}

/**
 * Follows a new claim until it is bound: its phase, and while it waits,
 * the newest event about it -- where Kubernetes says why a clone is stuck.
 */
export function follow(host: HTMLElement, namespace: string, name: string): void {
    const started = Date.now();
    const line = el('div', { class: 'follow' });
    host.append(line);
    const tick = async () => {
        let phase = '';
        try {
            const pvc = (await k8sdockside.get({ kind: PVCS, namespace, name })) as unknown as PersistentVolumeClaim;
            phase = pvc.status?.phase ?? 'Pending';
        } catch {
            phase = 'Pending';
        }
        const open = el('button', { type: 'button', class: 'btn' }, 'Open');
        open.addEventListener('click', () => void k8sdockside.open({ kind: PVCS, namespace, name }));
        if (phase === 'Bound') {
            replace(line, pill('Bound', 'ok'), el('span', {}, `${name} is ready.`), open);
            return;
        }
        const events = (await maybeList({ kind: 'events', namespace })) as unknown as { involvedObject?: { name?: string }; message?: string; type?: string; lastTimestamp?: string; eventTime?: string }[];
        const latest = events
            .filter((e) => e.involvedObject?.name === name)
            .sort((a, b) => Date.parse(b.lastTimestamp ?? b.eventTime ?? '') - Date.parse(a.lastTimestamp ?? a.eventTime ?? ''))[0];
        replace(
            line,
            el('span', { class: 'spin', 'aria-hidden': 'true' }),
            pill(phase, latest?.type === 'Warning' ? 'warn' : 'info'),
            el('span', { class: 'follow-text' }, latest?.message ? latest.message : `Cloning into ${name}…`),
            open,
        );
        if (Date.now() - started < 10 * 60_000) setTimeout(() => void tick(), 2500);
    };
    void tick();
}

/** Takes a VolumeSnapshot of the claim now, with the default Trident class. */
export async function snapshotNow(claim: PersistentVolumeClaim): Promise<string | null> {
    const ctx = await cloneContext(claim);
    const name = freeName(claim.metadata.name, ctx.snapshots.map((s) => s.metadata.name), 'snap');
    const cls = ctx.classes.find((c) => c.metadata.annotations?.['snapshot.storage.kubernetes.io/is-default-class'] === 'true')?.metadata.name ?? ctx.classes[0]?.metadata.name ?? '';
    try {
        await k8sdockside.create({ kind: VOLUME_SNAPSHOTS, namespace: claim.metadata.namespace ?? '', object: snapshotObject(claim, name, cls) });
        return name;
    } catch (err) {
        if (err instanceof Error && /declined/.test(err.message)) return null;
        throw err;
    }
}

/**
 * The claim's tools in its panel: Clone and Snapshot buttons, the form when
 * one is open, the claim's snapshots each with a way to clone from it, and
 * the line that follows whatever was just made.
 */
export async function claimTools(claim: PersistentVolumeClaim): Promise<HTMLElement> {
    const ns = claim.metadata.namespace ?? '';
    const formSlot = el('div', {});
    const followSlot = el('div', {});
    const list = el('div', { class: 'snaps' });
    const error = el('p', { class: 'dlg-error' });
    const openForm = (route: Route, snapshot = '') => {
        error.textContent = '';
        void cloneInline(formSlot, claim, route, snapshot).then((made) => {
            if (made) follow(followSlot, ns, made);
        }, (err: unknown) => (error.textContent = String(err)));
    };
    const drawSnaps = async () => {
        const ctx = await cloneContext(claim);
        if (!ctx.snapshots.length) {
            replace(list, el('span', { class: 'faint' }, 'No snapshots of this claim.'));
            return;
        }
        replace(
            list,
            ...ctx.snapshots.slice(0, 8).map((s) => {
                const ready = !!s.status?.readyToUse;
                const from = el('button', { type: 'button', class: 'btn' }, 'Clone from this');
                from.disabled = !ready;
                from.addEventListener('click', () => openForm('snapshot', s.metadata.name));
                const when = s.status?.creationTime ?? s.metadata.creationTimestamp;
                return el(
                    'div',
                    { class: 'snap-row' },
                    el('span', { class: 'mono snap-name' }, s.metadata.name),
                    pill(ready ? 'ready' : s.status?.error?.message ? 'failed' : 'not ready', ready ? 'ok' : s.status?.error?.message ? 'error' : 'info', s.status?.error?.message ?? ''),
                    el('span', { class: 'faint' }, [s.status?.restoreSize, when ? new Date(when).toLocaleString() : ''].filter(Boolean).join(' · ')),
                    from,
                );
            }),
        );
    };
    const clone = el('button', { type: 'button', class: 'btn btn-primary' }, 'Clone…');
    clone.addEventListener('click', () => openForm('claim'));
    const snap = el('button', { type: 'button', class: 'btn' }, 'Take a snapshot');
    snap.addEventListener('click', () => {
        error.textContent = '';
        void snapshotNow(claim).then(
            (made) => {
                if (made) setTimeout(() => void drawSnaps(), 1500);
            },
            (err: unknown) => (error.textContent = err instanceof Error ? err.message : String(err)),
        );
    });
    await drawSnaps();
    const refresher = setInterval(() => void drawSnaps().catch(() => undefined), 10_000);
    addEventListener('pagehide', () => clearInterval(refresher));
    return el(
        'div',
        { class: 'claim-tools' },
        el('div', { class: 'claim-tools-bar' }, clone, snap, el('span', { class: 'faint' }, 'Copies of this volume, made by the array.')),
        error,
        formSlot,
        followSlot,
        el('h3', { style: 'margin-top:10px' }, 'Snapshots'),
        list,
    );
}
