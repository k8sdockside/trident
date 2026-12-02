// Trident Protect, tested without a cluster: that each application is called
// what it is (protected, snapshots only, failing), that a namespace with
// Trident volumes and no Application is found, and that the objects the forms
// build are the ones Protect expects.

import { describe, expect, it } from 'vitest';
import * as F from '../fixtures.js';
import {
    applicationObject,
    backupObject,
    describeSchedule,
    emptyProtect,
    protectView,
    restoreObject,
    scheduleObject,
    secretCommand,
    snapshotObject,
    validName,
    vaultObject,
    workloadsOf,
    type ProtectLists,
    type VaultForm,
} from './protect.js';

function lists(): ProtectLists {
    return {
        ...emptyProtect(),
        served: true,
        apps: F.protectApps,
        vaults: F.appVaults,
        snapshots: F.protectSnapshots,
        backups: F.protectBackups,
        schedules: F.protectSchedules,
        restores: F.protectRestores.map((item) => ({ kind: 'BackupRestore' as const, item })),
        snapshotClasses: F.snapshotClasses,
        controllerPods: F.protectPods,
    } as unknown as ProtectLists;
}

const workloads = [
    { namespace: 'shop', volumes: 7, bytes: 700 },
    { namespace: 'gitlab', volumes: 2, bytes: 320 },
    { namespace: 'monitoring', volumes: 3, bytes: 510 },
    { namespace: 'payments', volumes: 3, bytes: 1000 },
    { namespace: 'ml-training', volumes: 2, bytes: 2000 },
    { namespace: 'ci', volumes: 2, bytes: 50 },
];

describe('the protection view', () => {
    const v = protectView(lists(), workloads, F.NOW);
    const app = (name: string) => v.apps.find((a) => a.name === name);

    it('calls each application what it is', () => {
        expect(app('shop')?.level).toBe('protected');
        expect(app('shop')?.tone).toBe('ok');
        expect(app('monitoring')?.level).toBe('snapshots-only');
        expect(app('payments')?.level).toBe('failing');
        expect(app('payments')?.sentence).toContain('i/o timeout');
    });

    it('puts the failing application first', () => {
        expect(v.apps[0]?.name).toBe('payments');
    });

    it('measures exposure from the newest completed point, not a running one', () => {
        const gitlab = app('gitlab');
        expect(gitlab?.running).toBe(1);
        expect(gitlab?.exposureMs).toBeGreaterThan(40 * 3_600_000);
        expect(gitlab?.points.find((p) => !p.done)?.progress).toBeCloseTo(196 / 320, 2);
    });

    it('finds the namespaces with Trident volumes that nothing covers, biggest first', () => {
        expect(v.unprotected.map((w) => w.namespace)).toEqual(['ml-training', 'ci']);
        expect(v.covered).toBe(4);
    });

    it('ticks off getting started from what the cluster shows', () => {
        expect(v.steps.every((s) => s.done)).toBe(true);
        const bare = protectView({ ...emptyProtect(), served: true }, workloads, F.NOW);
        expect(bare.steps.filter((s) => !s.done).map((s) => s.id)).toEqual(['controller', 'snapshot-class', 'vault', 'application', 'schedule']);
    });

    it('reads the vault and the restore', () => {
        expect(v.vaults[0]).toMatchObject({ name: 'ontap-s3', provider: 'OntapS3', bucket: 'trident-protect', tone: 'ok', secrets: ['ontap-s3-credentials'] });
        expect(v.restores[0]).toMatchObject({ inPlace: false, to: 'shop-restore', from: 'shop/shop-backup-93h', tone: 'ok' });
    });

    it('says Protect is missing rather than drawing an empty page', () => {
        expect(protectView(emptyProtect(), workloads).installed).toBe(false);
    });

    it('counts workloads from Trident volumes with claims', () => {
        expect(workloadsOf([{ claim: { namespace: 'a' }, bytes: 5 }, { claim: { namespace: 'a' }, bytes: 7 }, { claim: null, bytes: 9 }])).toEqual([{ namespace: 'a', volumes: 2, bytes: 12 }]);
    });
});

describe('schedules', () => {
    it('are written in words, with how often they run', () => {
        expect(describeSchedule({ granularity: 'Daily', hour: '2', minute: '0' })).toEqual({ when: 'Daily at 02:00', periodMs: 86_400_000 });
        expect(describeSchedule({ granularity: 'Weekly', hour: '3', minute: '30', dayOfWeek: '0' }).when).toBe('Sundays at 03:30');
        expect(describeSchedule({ granularity: 'Hourly', minute: '15' }).when).toBe('Hourly at :15');
        expect(describeSchedule({ granularity: 'Custom', recurrenceRule: 'DTSTART:20250101T000100Z\nRRULE:FREQ=MINUTELY;INTERVAL=30' }).when).toBe('Every 30 minutes');
    });
});

describe('what the forms make', () => {
    const app = { name: 'shop', namespace: 'shop' };

    it('a vault that names a Secret, and the command to make it', () => {
        const form: VaultForm = { name: 'v', namespace: 'trident-protect', provider: 'GenericS3', bucket: 'b', endpoint: 'minio:9000', account: '', project: '', secure: false, skipCertValidation: true, secret: 'v-creds' };
        expect(vaultObject(form)).toEqual({
            apiVersion: 'protect.trident.netapp.io/v1',
            kind: 'AppVault',
            metadata: { name: 'v', namespace: 'trident-protect' },
            spec: {
                providerType: 'GenericS3',
                providerConfig: { s3: { bucketName: 'b', endpoint: 'minio:9000', secure: 'false', skipCertValidation: 'true' } },
                providerCredentials: { accessKeyID: { valueFromSecret: { name: 'v-creds', key: 'accessKeyID' } }, secretAccessKey: { valueFromSecret: { name: 'v-creds', key: 'secretAccessKey' } } },
            },
        });
        expect(secretCommand(form)).toBe('kubectl create secret generic v-creds -n trident-protect --from-literal=accessKeyID=<accessKeyID> --from-literal=secretAccessKey=<secretAccessKey>');
    });

    it('an application, snapshot, backup and schedule in the application’s namespace', () => {
        expect(applicationObject('shop', 'shop')).toMatchObject({ kind: 'Application', metadata: { name: 'shop', namespace: 'shop' }, spec: { includedNamespaces: [{ namespace: 'shop' }] } });
        expect(snapshotObject(app, 'v')).toMatchObject({ kind: 'Snapshot', metadata: { generateName: 'shop-snapshot-', namespace: 'shop' }, spec: { applicationRef: 'shop', appVaultRef: 'v' } });
        expect(backupObject(app, 'v', 'Kopia')).toMatchObject({ kind: 'Backup', spec: { dataMover: 'Kopia', reclaimPolicy: 'Retain' } });
        const weekly = scheduleObject(app, 'v', { granularity: 'Weekly', minute: 5, hour: 3, dayOfWeek: 6, dayOfMonth: 1, keepSnapshots: 4, keepBackups: 8, dataMover: 'Kopia', runNow: true }) as { spec: Record<string, unknown> };
        expect(weekly.spec).toMatchObject({ granularity: 'Weekly', minute: '5', hour: '3', dayOfWeek: '6', snapshotRetention: '4', backupRetention: '8', runImmediately: true });
        expect(weekly.spec.dayOfMonth).toBeUndefined();
    });

    it('a restore into a new namespace, or in place', () => {
        const v = protectView(lists(), workloads, F.NOW);
        const point = v.apps.find((a) => a.name === 'shop')?.lastBackup;
        if (!point) throw new Error('no backup');
        const copy = restoreObject(point, { inPlace: false, namespace: 'shop-copy' });
        expect(copy.kind).toBe('BackupRestore');
        expect(copy.object).toMatchObject({ metadata: { namespace: 'shop-copy' }, spec: { appVaultRef: 'ontap-s3', appArchivePath: point.archivePath, namespaceMapping: [{ source: 'shop', destination: 'shop-copy' }] } });
        const over = restoreObject(point, { inPlace: true, namespace: 'shop' });
        expect(over.kind).toBe('BackupInplaceRestore');
        expect((over.object as { spec: Record<string, unknown> }).spec.namespaceMapping).toBeUndefined();
    });

    it('accepts only Kubernetes names', () => {
        expect(validName('shop-restore')).toBe(true);
        expect(validName('Shop')).toBe(false);
        expect(validName('-x')).toBe(false);
    });
});
