// Cloning a claim, the Kubernetes way, which Trident answers with the array's
// own clone: a FlexClone on ONTAP, so a terabyte copies in seconds and takes
// no space until the copy and the original start to differ.
//
// Two routes, both standard CSI:
//   direct           a new claim whose dataSource is the claim itself
//   via a snapshot   a VolumeSnapshot of the claim, then a new claim whose
//                    dataSource is that snapshot -- which keeps the snapshot
//                    as a point to go back to
// Either way the new claim lives in the same namespace, on the same storage
// class, at least as large as the original. Those are CSI's rules, not ours.

import type { PersistentVolumeClaim } from './trident.js';
import { quantity } from './units.js';

export const VOLUME_SNAPSHOTS = 'crd:volumesnapshots.snapshot.storage.k8s.io';

export interface VolumeSnapshot {
    metadata: { name: string; namespace?: string; creationTimestamp?: string };
    spec?: { volumeSnapshotClassName?: string; source?: { persistentVolumeClaimName?: string; volumeSnapshotContentName?: string } };
    status?: { readyToUse?: boolean; restoreSize?: string; creationTime?: string; error?: { message?: string } };
}

export type CloneSource = { kind: 'claim' } | { kind: 'new-snapshot'; snapshotName: string; snapshotClass: string } | { kind: 'snapshot'; snapshotName: string };

export interface CloneForm {
    name: string;
    /** What the user typed: "100Gi", "1Ti", or a bare number of GiB. Empty keeps the original's size. */
    size: string;
    source: CloneSource;
}

/** A name not taken in the namespace: name-clone, name-clone-2, … */
export function freeName(base: string, taken: string[], suffix = 'clone'): string {
    const stem = `${base}-${suffix}`.slice(0, 60).replace(/-+$/, '');
    if (!taken.includes(stem)) return stem;
    for (let i = 2; i < 1000; i++) {
        const name = `${stem.slice(0, 57)}-${i}`;
        if (!taken.includes(name)) return name;
    }
    return `${stem.slice(0, 50)}-${Date.now().toString(36)}`;
}

/** The size the new claim asks for, as Kubernetes writes it. */
export function cloneSize(src: PersistentVolumeClaim, typed: string): { request: string; bytes: number; error: string } {
    const original = src.status?.capacity?.storage ?? src.spec?.resources?.requests?.storage ?? '';
    const min = quantity(original);
    const t = typed.trim();
    if (!t) return { request: original, bytes: min, error: '' };
    const request = /^\d+(\.\d+)?$/.test(t) ? `${t}Gi` : t;
    const bytes = quantity(request);
    if (!bytes) return { request, bytes, error: `“${t}” is not a size. Write it like 100Gi or 1Ti.` };
    if (bytes < min) return { request, bytes, error: `A clone cannot be smaller than the original (${original}).` };
    return { request, bytes, error: '' };
}

export function snapshotObject(src: PersistentVolumeClaim, name: string, snapshotClass: string): object {
    return {
        apiVersion: 'snapshot.storage.k8s.io/v1',
        kind: 'VolumeSnapshot',
        metadata: { name, namespace: src.metadata.namespace },
        spec: { ...(snapshotClass ? { volumeSnapshotClassName: snapshotClass } : {}), source: { persistentVolumeClaimName: src.metadata.name } },
    };
}

/** The new claim. Its dataSource is the original claim or a snapshot of it. */
export function cloneObject(src: PersistentVolumeClaim, form: CloneForm): object {
    const size = cloneSize(src, form.size);
    const dataSource =
        form.source.kind === 'claim'
            ? { kind: 'PersistentVolumeClaim', name: src.metadata.name }
            : { apiGroup: 'snapshot.storage.k8s.io', kind: 'VolumeSnapshot', name: form.source.snapshotName };
    return {
        apiVersion: 'v1',
        kind: 'PersistentVolumeClaim',
        metadata: {
            name: form.name,
            namespace: src.metadata.namespace,
            annotations: { 'k8sdockside.io/cloned-from': `${src.metadata.name}${form.source.kind === 'claim' ? '' : ` via snapshot ${form.source.snapshotName}`}` },
        },
        spec: {
            ...(src.spec?.storageClassName !== undefined ? { storageClassName: src.spec.storageClassName } : {}),
            accessModes: src.spec?.accessModes?.length ? src.spec.accessModes : ['ReadWriteOnce'],
            ...(src.spec?.volumeMode ? { volumeMode: src.spec.volumeMode } : {}),
            resources: { requests: { storage: size.request } },
            dataSource,
        },
    };
}

/** The snapshots of one claim, newest first. */
export function snapshotsOf(src: PersistentVolumeClaim, all: VolumeSnapshot[]): VolumeSnapshot[] {
    return all
        .filter((s) => s.metadata.namespace === src.metadata.namespace && s.spec?.source?.persistentVolumeClaimName === src.metadata.name)
        .sort((a, b) => Date.parse(b.status?.creationTime ?? b.metadata.creationTimestamp ?? '') - Date.parse(a.status?.creationTime ?? a.metadata.creationTimestamp ?? ''));
}
