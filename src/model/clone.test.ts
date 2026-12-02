// Cloning, tested without a cluster: the new claim keeps the original's
// namespace, class and access, is never smaller, and names its source the way
// CSI expects -- the claim itself, or a VolumeSnapshot of it.

import { describe, expect, it } from 'vitest';
import { cloneObject, cloneSize, freeName, snapshotObject, snapshotsOf, type VolumeSnapshot } from './clone.js';
import type { PersistentVolumeClaim } from './trident.js';

const src: PersistentVolumeClaim = {
    metadata: { name: 'postgres-data-0', namespace: 'db' },
    spec: { storageClassName: 'fast-block', accessModes: ['ReadWriteOnce'], volumeMode: 'Filesystem', resources: { requests: { storage: '500Gi' } } },
    status: { phase: 'Bound', capacity: { storage: '500Gi' } },
};

describe('cloning a claim', () => {
    it('finds a free name', () => {
        expect(freeName('data', [])).toBe('data-clone');
        expect(freeName('data', ['data-clone', 'data-clone-2'])).toBe('data-clone-3');
        expect(freeName('a'.repeat(70), []).length).toBeLessThanOrEqual(63);
    });

    it('keeps the size unless asked for more, and never less', () => {
        expect(cloneSize(src, '')).toMatchObject({ request: '500Gi', error: '' });
        expect(cloneSize(src, '1Ti')).toMatchObject({ request: '1Ti', error: '' });
        expect(cloneSize(src, '600')).toMatchObject({ request: '600Gi', error: '' });
        expect(cloneSize(src, '100Gi').error).toContain('cannot be smaller');
        expect(cloneSize(src, 'lots').error).toContain('not a size');
    });

    it('clones straight from the claim', () => {
        expect(cloneObject(src, { name: 'pg-copy', size: '', source: { kind: 'claim' } })).toEqual({
            apiVersion: 'v1',
            kind: 'PersistentVolumeClaim',
            metadata: { name: 'pg-copy', namespace: 'db', annotations: { 'k8sdockside.io/cloned-from': 'postgres-data-0' } },
            spec: { storageClassName: 'fast-block', accessModes: ['ReadWriteOnce'], volumeMode: 'Filesystem', resources: { requests: { storage: '500Gi' } }, dataSource: { kind: 'PersistentVolumeClaim', name: 'postgres-data-0' } },
        });
    });

    it('or from a snapshot, which it can take first', () => {
        expect(snapshotObject(src, 'pg-snap', 'trident-snapshotclass')).toEqual({
            apiVersion: 'snapshot.storage.k8s.io/v1',
            kind: 'VolumeSnapshot',
            metadata: { name: 'pg-snap', namespace: 'db' },
            spec: { volumeSnapshotClassName: 'trident-snapshotclass', source: { persistentVolumeClaimName: 'postgres-data-0' } },
        });
        const fromSnap = cloneObject(src, { name: 'pg-copy', size: '600Gi', source: { kind: 'snapshot', snapshotName: 'pg-snap' } }) as { spec: Record<string, unknown> };
        expect(fromSnap.spec.dataSource).toEqual({ apiGroup: 'snapshot.storage.k8s.io', kind: 'VolumeSnapshot', name: 'pg-snap' });
        expect(fromSnap.spec.resources).toEqual({ requests: { storage: '600Gi' } });
    });

    it('lists only this claim’s snapshots, newest first', () => {
        const snap = (name: string, pvc: string, ns: string, t: string): VolumeSnapshot => ({ metadata: { name, namespace: ns }, spec: { source: { persistentVolumeClaimName: pvc } }, status: { creationTime: t } });
        const all = [snap('a', 'postgres-data-0', 'db', '2026-01-01T00:00:00Z'), snap('b', 'postgres-data-0', 'db', '2026-02-01T00:00:00Z'), snap('c', 'other', 'db', '2026-03-01T00:00:00Z'), snap('d', 'postgres-data-0', 'elsewhere', '2026-03-01T00:00:00Z')];
        expect(snapshotsOf(src, all).map((s) => s.metadata.name)).toEqual(['b', 'a']);
    });
});
