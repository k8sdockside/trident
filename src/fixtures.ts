// A cluster's worth of Trident objects, shaped the way Trident writes them.
//
// Used by the render test and by scripts/preview.mjs, so what the test
// asserts on and what the preview draws are the same cluster.
//
// It is deliberately not healthy. A fixture where everything is fine
// exercises none of the paths that matter: here a backend config never
// became a backend (the LIF times out), a tridentctl-made backend is
// offline, one backend is suspended, one volume is orphaned, one lost its
// backend, a node is dirty after a force-detach, a node plugin is crash-
// looping, and a claim is pending on a class no backend matches.
//
// Times are relative to NOW, so the growth chart has a history whenever it
// is drawn.

const GiB = 1024 ** 3;
const TiB = 1024 ** 4;
const NS = 'trident';

export const NOW = Date.now();
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

/** A small deterministic generator, so every run draws the same cluster. */
function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 2 ** 32;
    };
}

export const orchestrator = {
    apiVersion: 'trident.netapp.io/v1',
    kind: 'TridentOrchestrator',
    metadata: { name: 'trident', uid: 'torc-1', creationTimestamp: daysAgo(240) },
    spec: { namespace: NS, logLevel: 'info', silenceAutosupport: false },
    status: { status: 'Installed', version: 'v25.06.1', namespace: NS, message: 'Trident installed' },
};

export const version = { metadata: { name: 'trident', namespace: NS }, trident_version: '25.06.1', trident_api_version: '1', go_version: 'go1.24.4' };

// --- backends -----------------------------------------------------------------

interface BackendFixture {
    name: string;
    uuid: string;
    driver: string;
    spec: Record<string, unknown>;
    state: string;
    userState?: string;
    tbc: boolean;
    stateReason?: string;
}

const BACKEND_FIXTURES: BackendFixture[] = [
    {
        name: 'ontap-nas-gold',
        uuid: 'b1a7c3e0-1111-4c7e-9a01-000000000001',
        driver: 'ontap-nas',
        state: 'online',
        tbc: true,
        spec: { managementLIF: '10.0.10.5', dataLIF: '10.0.10.6', svm: 'svm_prod', autoExportPolicy: true, limitVolumeSize: '2Ti', storagePrefix: 'k8s_', storage: [{ labels: { performance: 'gold' } }, { labels: { performance: 'silver' } }] },
    },
    { name: 'ontap-san-nvme', uuid: 'b1a7c3e0-2222-4c7e-9a01-000000000002', driver: 'ontap-san', state: 'online', tbc: true, spec: { managementLIF: '10.0.10.5', svm: 'svm_block', sanType: 'nvme', limitAggregateUsage: '80%' } },
    { name: 'ontap-nas-eco', uuid: 'b1a7c3e0-3333-4c7e-9a01-000000000003', driver: 'ontap-nas-economy', state: 'online', userState: 'suspended', tbc: true, spec: { managementLIF: '10.0.10.5', svm: 'svm_prod', userState: 'suspended' } },
    { name: 'anf-premium', uuid: 'b1a7c3e0-4444-4c7e-9a01-000000000004', driver: 'azure-netapp-files', state: 'online', tbc: true, spec: { location: 'westeurope', serviceLevel: 'Premium', subscriptionID: '9f0e…' } },
    {
        name: 'legacy-nfs',
        uuid: 'b1a7c3e0-5555-4c7e-9a01-000000000005',
        driver: 'ontap-nas',
        state: 'offline',
        tbc: false,
        stateReason: 'ONTAP API at 10.0.30.5 refused the connection.',
        spec: { managementLIF: '10.0.30.5', svm: 'svm_old' },
    },
];

export const backendConfigs: Record<string, unknown>[] = BACKEND_FIXTURES.filter((b) => b.tbc).map((b, i) => ({
    apiVersion: 'trident.netapp.io/v1',
    kind: 'TridentBackendConfig',
    metadata: { name: `backend-${b.name}`, namespace: NS, uid: `tbc-uid-${i}`, creationTimestamp: daysAgo(230 - i * 20) },
    spec: { version: 1, storageDriverName: b.driver, backendName: b.name, credentials: { name: `${b.name}-secret` }, ...b.spec },
    status: { backendInfo: { backendName: b.name, backendUUID: b.uuid }, deletionPolicy: 'delete', lastOperationStatus: 'Success', message: `Backend '${b.name}' updated`, phase: 'Bound' },
}));

// The commonest Trident mistake: a config that never became a backend.
backendConfigs.push({
    apiVersion: 'trident.netapp.io/v1',
    kind: 'TridentBackendConfig',
    metadata: { name: 'backend-ontap-san-dr', namespace: NS, uid: 'tbc-uid-dr', creationTimestamp: daysAgo(2) },
    spec: { version: 1, storageDriverName: 'ontap-san', backendName: 'ontap-san-dr', managementLIF: '10.0.20.5', svm: 'svm_dr', credentials: { name: 'dr-secret' } },
    status: {
        backendInfo: { backendName: '', backendUUID: '' },
        deletionPolicy: 'delete',
        lastOperationStatus: 'Failed',
        message:
            "Failed to create backend: problem initializing storage driver 'ontap-san': error initializing ontap-san driver: could not create Data ONTAP API client: Post \"https://10.0.20.5/api/cluster\": dial tcp 10.0.20.5:443: i/o timeout",
        phase: 'Unbound',
    },
});

export const backends = BACKEND_FIXTURES.map((b, i) => ({
    apiVersion: 'trident.netapp.io/v1',
    kind: 'TridentBackend',
    metadata: { name: `tbe-${b.name.slice(0, 5)}${i}`, namespace: NS },
    backendName: b.name,
    backendUUID: b.uuid,
    config: { ontap_config: { storageDriverName: b.driver, ...b.spec } },
    online: b.state === 'online',
    state: b.state,
    userState: b.userState ?? 'normal',
    stateReason: b.stateReason ?? '',
    version: '1',
    configRef: b.tbc ? `tbc-uid-${BACKEND_FIXTURES.filter((x) => x.tbc).indexOf(b)}` : '',
}));

// --- storage classes ---------------------------------------------------------------

export const storageClasses = [
    {
        metadata: { name: 'gold-nfs', annotations: { 'storageclass.kubernetes.io/is-default-class': 'true' } },
        provisioner: 'csi.trident.netapp.io',
        parameters: { backendType: 'ontap-nas', selector: 'performance=gold', snapshots: 'true', 'csi.storage.k8s.io/fstype': 'nfs' },
        reclaimPolicy: 'Delete',
        volumeBindingMode: 'Immediate',
        allowVolumeExpansion: true,
    },
    { metadata: { name: 'fast-block' }, provisioner: 'csi.trident.netapp.io', parameters: { backendType: 'ontap-san', fsType: 'ext4' }, reclaimPolicy: 'Delete', volumeBindingMode: 'WaitForFirstConsumer', allowVolumeExpansion: true },
    { metadata: { name: 'economy-nfs' }, provisioner: 'csi.trident.netapp.io', parameters: { backendType: 'ontap-nas-economy' }, reclaimPolicy: 'Delete', volumeBindingMode: 'Immediate' },
    { metadata: { name: 'anf-premium' }, provisioner: 'csi.trident.netapp.io', parameters: { backendType: 'azure-netapp-files' }, reclaimPolicy: 'Retain', volumeBindingMode: 'Immediate', allowVolumeExpansion: true },
    { metadata: { name: 'dr-block' }, provisioner: 'csi.trident.netapp.io', parameters: { storagePools: 'ontap-san-dr:.*' }, reclaimPolicy: 'Retain', volumeBindingMode: 'Immediate' },
    { metadata: { name: 'local-path' }, provisioner: 'rancher.io/local-path', reclaimPolicy: 'Delete', volumeBindingMode: 'WaitForFirstConsumer' },
];

// --- volumes, PVs, claims, publications, snapshots ------------------------------------

const NODE_NAMES = ['worker-1', 'worker-2', 'worker-3', 'worker-4', 'worker-5', 'worker-6'];

interface Plan {
    ns: string;
    name: string;
    gi: number;
    sc: string;
    backend: number;
    mode: 'ReadWriteOnce' | 'ReadWriteMany' | 'ReadWriteOncePod';
    pool: string;
    age: number;
}

const random = rng(42);
const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)] as T;

const plans: Plan[] = [
    { ns: 'payments', name: 'postgres-data-0', gi: 500, sc: 'fast-block', backend: 1, mode: 'ReadWriteOnce', pool: 'aggr1_nvme', age: 210 },
    { ns: 'payments', name: 'postgres-data-1', gi: 500, sc: 'fast-block', backend: 1, mode: 'ReadWriteOnce', pool: 'aggr2_nvme', age: 209 },
    { ns: 'payments', name: 'postgres-wal-0', gi: 100, sc: 'fast-block', backend: 1, mode: 'ReadWriteOnce', pool: 'aggr1_nvme', age: 120 },
    { ns: 'analytics', name: 'warehouse', gi: 2048, sc: 'anf-premium', backend: 3, mode: 'ReadWriteMany', pool: 'pool-premium', age: 160 },
    { ns: 'analytics', name: 'spark-scratch', gi: 750, sc: 'anf-premium', backend: 3, mode: 'ReadWriteMany', pool: 'pool-premium', age: 45 },
    { ns: 'ml-training', name: 'datasets', gi: 1536, sc: 'gold-nfs', backend: 0, mode: 'ReadWriteMany', pool: 'aggr1_ssd', age: 90 },
    { ns: 'ml-training', name: 'checkpoints', gi: 800, sc: 'gold-nfs', backend: 0, mode: 'ReadWriteMany', pool: 'aggr2_ssd', age: 21 },
    { ns: 'gitlab', name: 'repo-data', gi: 300, sc: 'gold-nfs', backend: 0, mode: 'ReadWriteMany', pool: 'aggr1_ssd', age: 230 },
    { ns: 'gitlab', name: 'redis-data', gi: 20, sc: 'fast-block', backend: 1, mode: 'ReadWriteOnce', pool: 'aggr2_nvme', age: 228 },
    { ns: 'monitoring', name: 'prometheus-db-0', gi: 250, sc: 'fast-block', backend: 1, mode: 'ReadWriteOnce', pool: 'aggr1_nvme', age: 200 },
    { ns: 'monitoring', name: 'prometheus-db-1', gi: 250, sc: 'fast-block', backend: 1, mode: 'ReadWriteOnce', pool: 'aggr2_nvme', age: 200 },
    { ns: 'monitoring', name: 'grafana', gi: 10, sc: 'economy-nfs', backend: 2, mode: 'ReadWriteOnce', pool: 'aggr1_ssd', age: 199 },
    { ns: 'logging', name: 'loki-chunks', gi: 600, sc: 'gold-nfs', backend: 0, mode: 'ReadWriteMany', pool: 'aggr2_ssd', age: 150 },
    { ns: 'shop', name: 'media-uploads', gi: 400, sc: 'gold-nfs', backend: 0, mode: 'ReadWriteMany', pool: 'aggr1_ssd', age: 75 },
    { ns: 'shop', name: 'mysql-0', gi: 150, sc: 'fast-block', backend: 1, mode: 'ReadWriteOncePod', pool: 'aggr1_nvme', age: 75 },
    { ns: 'legacy', name: 'ftp-share', gi: 900, sc: 'gold-nfs', backend: 4, mode: 'ReadWriteMany', pool: 'aggr0_old', age: 239 },
    { ns: 'legacy', name: 'reports', gi: 120, sc: 'gold-nfs', backend: 4, mode: 'ReadWriteMany', pool: 'aggr0_old', age: 236 },
];
// A tail of small economy volumes, which is what qtrees are for.
for (let i = 0; i < 12; i++) {
    plans.push({ ns: pick(['dev-alice', 'dev-bob', 'ci', 'ci', 'shop']), name: `workspace-${i + 1}`, gi: pick([5, 10, 10, 20, 50]), sc: 'economy-nfs', backend: 2, mode: 'ReadWriteOnce', pool: 'aggr1_ssd', age: Math.round(5 + random() * 120) });
}

const uid = (i: number) => `3c0a${String(i).padStart(4, '0')}-7f2e-4e7b-9d1c-a1b2c3d4e5f6`;

export const volumes: Record<string, unknown>[] = [];
export const pvs: Record<string, unknown>[] = [];
export const claims: Record<string, unknown>[] = [];
export const publications: Record<string, unknown>[] = [];
export const snapshots: Record<string, unknown>[] = [];

plans.forEach((p, i) => {
    const backend = BACKEND_FIXTURES[p.backend];
    const name = `pvc-${uid(i)}`;
    const created = daysAgo(p.age);
    volumes.push({
        apiVersion: 'trident.netapp.io/v1',
        kind: 'TridentVolume',
        metadata: { name, namespace: NS, creationTimestamp: created },
        config: {
            version: '1',
            name,
            internalName: `k8s_pvc_${uid(i).replace(/-/g, '_')}`,
            size: String(p.gi * GiB),
            protocol: backend?.driver.includes('san') ? 'block' : 'file',
            storageClass: p.sc,
            accessMode: p.mode,
            volumeMode: 'Filesystem',
            snapshotPolicy: 'none',
            exportPolicy: 'trident-auto',
            namespace: p.ns,
            requestName: p.name,
        },
        backendUUID: backend?.uuid ?? '',
        pool: p.pool,
        orphaned: false,
        state: 'online',
    });
    pvs.push({
        metadata: { name, creationTimestamp: created },
        spec: {
            capacity: { storage: `${p.gi}Gi` },
            storageClassName: p.sc,
            claimRef: { namespace: p.ns, name: p.name },
            csi: { driver: 'csi.trident.netapp.io', volumeHandle: name, volumeAttributes: { backendUUID: backend?.uuid ?? '', protocol: backend?.driver.includes('san') ? 'block' : 'file' } },
            accessModes: [p.mode],
            persistentVolumeReclaimPolicy: 'Delete',
        },
        status: { phase: 'Bound' },
    });
    claims.push({
        metadata: { name: p.name, namespace: p.ns, creationTimestamp: created },
        spec: { storageClassName: p.sc, volumeName: name, resources: { requests: { storage: `${p.gi}Gi` } }, accessModes: [p.mode] },
        status: { phase: 'Bound', capacity: { storage: `${p.gi}Gi` } },
    });
    // Attached: RWX volumes to two or three nodes, RWO to one, a few to none.
    const attachTo = p.mode === 'ReadWriteMany' ? [NODE_NAMES[i % 6], NODE_NAMES[(i + 2) % 6], NODE_NAMES[(i + 4) % 6]].slice(0, 2 + (i % 2)) : i % 5 === 4 ? [] : [NODE_NAMES[i % 6]];
    for (const node of attachTo) {
        if (!node) continue;
        publications.push({ metadata: { name: `${name}.${node}`, namespace: NS }, volumeID: name, nodeID: node, readOnly: false, accessMode: 1 });
    }
    if (i % 3 === 0) {
        for (let s = 0; s < 1 + (i % 4); s++) {
            snapshots.push({
                metadata: { name: `${name}-snap-${s}`, namespace: NS },
                spec: { name: `snapshot-${uid(i).slice(0, 8)}-${s}`, internalName: `snapshot-${s}`, volumeName: name, volumeInternalName: `k8s_pvc_${i}` },
                created: daysAgo(Math.max(0, p.age - 10 * (s + 1))),
                size_bytes: String(Math.round(p.gi * GiB * (0.02 + 0.03 * s))),
                state: 'online',
            });
        }
    }
});

// One volume Trident can no longer find on the array…
(volumes[11] as { orphaned: boolean }).orphaned = true;
// …and one whose backend was deleted out from under it.
volumes.push({
    metadata: { name: 'pvc-ghost-0000', namespace: NS, creationTimestamp: daysAgo(300) },
    config: { name: 'pvc-ghost-0000', internalName: 'k8s_pvc_ghost', size: String(40 * GiB), protocol: 'file', storageClass: 'gold-nfs', accessMode: 'ReadWriteOnce' },
    backendUUID: 'deadbeef-0000-0000-0000-000000000000',
    pool: 'aggr9',
    state: 'missing_backend',
});

// A claim against a class no backend can serve.
claims.push({
    metadata: { name: 'dr-replica', namespace: 'payments', creationTimestamp: daysAgo(1) },
    spec: { storageClassName: 'dr-block', resources: { requests: { storage: '500Gi' } }, accessModes: ['ReadWriteOnce'] },
    status: { phase: 'Pending' },
});

// A volume mirrored to the DR site.
export const mirrors = [
    {
        metadata: { name: 'payments-mirror', namespace: 'payments' },
        spec: { state: 'promoted', replicationPolicy: 'MirrorAllSnapshots', replicationSchedule: '5min', volumeMappings: [{ localPVCName: 'postgres-data-0', remoteVolumeHandle: 'svm_dr:payments_pg0' }] },
    },
];

// --- nodes and pods -----------------------------------------------------------------

export const tridentNodes = NODE_NAMES.map((name, i) => ({
    metadata: { name, namespace: NS },
    name,
    iqn: `iqn.1994-05.com.redhat:${name}`,
    nqn: i < 4 ? `nqn.2014-08.org.nvmexpress:uuid:${uid(100 + i)}` : '',
    ips: [`10.0.1.${11 + i}`],
    hostInfo: { os: { distro: 'rhel', version: '9.4' }, services: ['iscsid', 'multipathd', 'nfs-client.target'] },
    deleted: false,
    publicationState: name === 'worker-4' ? 'dirty' : 'clean',
}));

const pod = (name: string, node: string, app: string, ready = true) => ({
    metadata: { name, namespace: NS, labels: { app } },
    spec: { nodeName: node, containers: [{ name: 'trident-main' }] },
    status: ready
        ? { phase: 'Running', containerStatuses: [{ name: 'trident-main', ready: true, restartCount: 0 }] }
        : { phase: 'Running', containerStatuses: [{ name: 'trident-main', ready: false, restartCount: 17, state: { waiting: { reason: 'CrashLoopBackOff' } } }] },
});

export const controllerPods = [pod('trident-controller-7d9c5b8f4-x2kqp', 'worker-1', 'controller.csi.trident.netapp.io')];
export const nodePods = NODE_NAMES.map((n, i) => pod(`trident-node-linux-${['abcde', 'fghij', 'klmno', 'pqrst', 'uvwxy', 'zz9zz'][i]}`, n, 'node.csi.trident.netapp.io', n !== 'worker-6'));
export const operatorPods = [pod('trident-operator-6b8f9c7d5-q8w4e', 'worker-2', 'operator.trident.netapp.io')];

// ----- Trident Protect ----------------------------------------------------------
//
// Four applications in four states: shop backed up nightly and on time,
// gitlab with a backup running now, monitoring with snapshots only, and
// payments whose last backup failed. Everything else is unprotected.

const P = 'protect.trident.netapp.io/v1';
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const papp = (name: string, ns: string, state: string) => ({ apiVersion: P, kind: 'Application', metadata: { name, namespace: ns, creationTimestamp: daysAgo(60) }, spec: { includedNamespaces: [{ namespace: ns }] }, status: { protectionState: state } });
export const protectApps = [papp('shop', 'shop', 'Full'), papp('gitlab', 'gitlab', 'Full'), papp('monitoring', 'monitoring', 'Partial'), papp('payments', 'payments', 'Full')];
export const appVaults = [
    {
        apiVersion: P,
        kind: 'AppVault',
        metadata: { name: 'ontap-s3', namespace: 'trident-protect', creationTimestamp: daysAgo(90) },
        spec: { providerType: 'OntapS3', providerConfig: { s3: { bucketName: 'trident-protect', endpoint: 's3.netapp.corp:443' } }, providerCredentials: { accessKeyID: { valueFromSecret: { name: 'ontap-s3-credentials', key: 'accessKeyID' } }, secretAccessKey: { valueFromSecret: { name: 'ontap-s3-credentials', key: 'secretAccessKey' } } } },
        status: { state: 'Available' },
    },
];
const recovery = (kind: 'Snapshot' | 'Backup', app: string, hours: number, state = 'Completed', extra: Record<string, unknown> = {}) => ({
    apiVersion: P,
    kind,
    metadata: { name: `${app}-${kind.toLowerCase()}-${Math.round(hours)}h`, namespace: app, creationTimestamp: hoursAgo(hours + 0.2) },
    spec: { applicationRef: app, appVaultRef: 'ontap-s3', reclaimPolicy: kind === 'Backup' ? 'Retain' : 'Delete' },
    status: { state, appVaultRef: 'ontap-s3', appArchivePath: `${app}_9f1c/${kind.toLowerCase()}s/${app}-${Math.round(hours)}h`, completionTimestamp: state === 'Completed' ? hoursAgo(hours) : undefined, ...extra },
});
export const protectSnapshots = [
    ...Array.from({ length: 14 }, (_, d) => recovery('Snapshot', 'shop', 22 + d * 24)),
    ...Array.from({ length: 4 }, (_, w) => recovery('Snapshot', 'gitlab', 50 + w * 168)),
    ...Array.from({ length: 6 }, (_, d) => recovery('Snapshot', 'monitoring', 30 + d * 52)),
    recovery('Snapshot', 'payments', 26),
];
export const protectBackups = [
    ...Array.from({ length: 14 }, (_, d) => recovery('Backup', 'shop', 21.5 + d * 24)),
    ...Array.from({ length: 2 }, (_, w) => recovery('Backup', 'gitlab', 49 + w * 168)),
    recovery('Backup', 'gitlab', 0.4, 'Running', { progress: { volumeBackups: [{ progress: { bytesCompleted: 196 * GiB, totalBytes: 320 * GiB } }] } }),
    recovery('Backup', 'payments', 2, 'Failed', { error: 'kopia: unable to connect to repository: dial tcp 10.0.40.12:443: i/o timeout' }),
    recovery('Backup', 'payments', 74),
];
const sched = (app: string, granularity: string, hour: string, keepS: string, keepB: string, extra: Record<string, unknown> = {}) => ({
    apiVersion: P,
    kind: 'Schedule',
    metadata: { name: `${app}-${granularity.toLowerCase()}`, namespace: app },
    spec: { applicationRef: app, appVaultRef: 'ontap-s3', enabled: true, granularity, minute: '0', hour, snapshotRetention: keepS, backupRetention: keepB, dataMover: 'Kopia', ...extra },
    status: { state: 'Completed' },
});
export const protectSchedules = [sched('shop', 'Daily', '2', '7', '14'), sched('gitlab', 'Weekly', '3', '4', '8', { dayOfWeek: '0' }), sched('payments', 'Daily', '1', '7', '30')];
export const protectRestores = [
    {
        apiVersion: P,
        kind: 'BackupRestore',
        metadata: { name: 'shop-restore-x7k2p', namespace: 'shop-restore', creationTimestamp: daysAgo(3) },
        spec: { appVaultRef: 'ontap-s3', appArchivePath: 'shop_9f1c/backups/shop-93h', namespaceMapping: [{ source: 'shop', destination: 'shop-restore' }] },
        status: { state: 'Completed', completionTimestamp: daysAgo(2.9), sourceBackup: { name: 'shop-backup-93h', namespace: 'shop' } },
    },
];
export const snapshotClasses = [{ metadata: { name: 'trident-snapshotclass', annotations: { 'snapshot.storage.kubernetes.io/is-default-class': 'true' } }, driver: 'csi.trident.netapp.io', deletionPolicy: 'Delete' }];
export const protectPods = [
    { metadata: { name: 'trident-protect-controller-manager-df8c6b6d9-hrkdm', namespace: 'trident-protect', labels: { 'app.kubernetes.io/name': 'trident-protect', 'app.kubernetes.io/version': '26.10.1' } }, status: { phase: 'Running', containerStatuses: [{ ready: true }] } },
];

// Two VolumeSnapshots of the first claim: one ready to clone from, one still being cut.
const firstClaim = claims[0] as { metadata: { name: string; namespace: string } };
export const volumeSnapshots = [
    { metadata: { name: `${firstClaim.metadata.name}-snap`, namespace: firstClaim.metadata.namespace, creationTimestamp: daysAgo(2) }, spec: { volumeSnapshotClassName: 'trident-snapshotclass', source: { persistentVolumeClaimName: firstClaim.metadata.name } }, status: { readyToUse: true, restoreSize: '500Gi', creationTime: daysAgo(2) } },
    { metadata: { name: `${firstClaim.metadata.name}-snap-2`, namespace: firstClaim.metadata.namespace, creationTimestamp: daysAgo(0.01) }, spec: { volumeSnapshotClassName: 'trident-snapshotclass', source: { persistentVolumeClaimName: firstClaim.metadata.name } }, status: { readyToUse: false } },
];

/** Every list, keyed by the app's kind name, for a stub bridge. */
export const LISTS: Record<string, unknown[]> = {
    'crd:tridentorchestrators.trident.netapp.io': [orchestrator],
    'crd:tridentbackendconfigs.trident.netapp.io': backendConfigs,
    'crd:tridentbackends.trident.netapp.io': backends,
    'crd:tridentvolumes.trident.netapp.io': volumes,
    'crd:tridentvolumepublications.trident.netapp.io': publications,
    'crd:tridentnodes.trident.netapp.io': tridentNodes,
    'crd:tridentsnapshots.trident.netapp.io': snapshots,
    'crd:tridentversions.trident.netapp.io': [version],
    'crd:tridentmirrorrelationships.trident.netapp.io': mirrors,
    persistentvolumes: pvs,
    persistentvolumeclaims: claims,
    storageclasses: storageClasses,
    'crd:applications.protect.trident.netapp.io': protectApps,
    'crd:appvaults.protect.trident.netapp.io': appVaults,
    'crd:snapshots.protect.trident.netapp.io': protectSnapshots,
    'crd:backups.protect.trident.netapp.io': protectBackups,
    'crd:schedules.protect.trident.netapp.io': protectSchedules,
    'crd:backuprestores.protect.trident.netapp.io': protectRestores,
    'crd:volumesnapshotclasses.snapshot.storage.k8s.io': snapshotClasses,
    'crd:volumesnapshots.snapshot.storage.k8s.io': volumeSnapshots,
    events: [],
};

/** Pods by the selector the pages ask with. */
export const PODS_BY_SELECTOR: Record<string, unknown[]> = {
    'app=controller.csi.trident.netapp.io': controllerPods,
    'app=node.csi.trident.netapp.io': nodePods,
    'app=operator.trident.netapp.io': operatorPods,
    'app.kubernetes.io/name=trident-protect': protectPods,
};

/** A Prometheus answer for the overview charts: six hours, one sample a minute. */
export function prometheus(minutes = 360): K8sDockside.ChartsPanel {
    const now = Math.floor(NOW / 1000);
    const points = (f: (k: number) => number) => Array.from({ length: Math.min(minutes, 360) }, (_, k) => ({ t: now - (Math.min(minutes, 360) - k) * 60, v: f(k) }));
    const wave = (k: number, base: number, amp: number, period: number) => base + amp * Math.sin((k / period) * Math.PI * 2) + amp * 0.3 * Math.sin(k / 7);
    const chart = (id: string, label: string, unit: string, series: { name: string; points: { t: number; v: number }[] }[], description = '') => ({ pluginId: 'trident', pluginName: 'NetApp Trident', id, label, unit, description, series, error: '' });
    return {
        attached: true,
        range: minutes,
        source: { endpoint: { namespace: 'monitoring', service: 'prometheus-operated', port: '9090', path: '', url: '', source: 'label' }, configured: '', available: true, error: '', describe: 'monitoring/prometheus-operated:9090' },
        charts: [
            chart('allocated', 'Provisioned by Trident', 'bytes', [{ name: 'Provisioned by Trident', points: points((k) => 9.1 * TiB + k * 0.4 * GiB) }], 'Bytes Trident has allocated for volumes on every backend.'),
            chart('volume-count', 'Volumes', 'count', [{ name: 'Volumes', points: points((k) => 28 + (k > 200 ? 1 : 0) + (k > 300 ? 1 : 0)) }], 'How many volumes Trident manages.'),
            chart('snapshot-bytes', 'Snapshot space', 'bytes', [{ name: 'Snapshot space', points: points((k) => 310 * GiB + k * 0.12 * GiB) }]),
            chart('backends-by-state', 'Backends by state', 'count', [
                { name: 'online', points: points(() => 4) },
                { name: 'offline', points: points((k) => (k > 140 ? 1 : 0)) },
            ]),
            chart('operation-latency', 'Operation latency', 'seconds', [
                { name: 'CreateVolume', points: points((k) => Math.max(0.4, wave(k, 2.4, 0.9, 90))) },
                { name: 'ControllerPublishVolume', points: points((k) => Math.max(0.05, wave(k, 0.6, 0.25, 60))) },
                { name: 'CreateSnapshot', points: points((k) => Math.max(0.1, wave(k, 1.1, 0.3, 120))) },
            ]),
            chart('operation-failures', 'Failed operations', 'ops/s', [{ name: 'ControllerPublishVolume', points: points((k) => (k > 140 && k < 190 ? 0.05 + 0.03 * Math.sin(k) : 0)) }]),
        ],
    };
}
