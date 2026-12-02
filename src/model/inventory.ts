// One picture of Trident, joined from a dozen lists.
//
// Nothing Trident writes answers a question on its own. A TridentBackendConfig
// says what you asked for; the TridentBackend says whether Trident got it; the
// TridentVolume says which backend a volume is on but not which claim it is;
// the PV says which claim but not which backend; publications say which node
// it is attached to, and snapshots point at the volume by its PV name. Every
// page wants the joined answer -- "this backend has 14 volumes, 2.1 TiB, on
// these nodes" -- so the joins happen once, here, and are tested.

import {
    CSI_DRIVER,
    isTridentClass,
    isTridentPV,
    type BackendSpec,
    type PersistentVolume,
    type PersistentVolumeClaim,
    type Pod,
    type StorageClass,
    type TridentBackend,
    type TridentBackendConfig,
    type TridentMirrorRelationship,
    type TridentNode,
    type TridentOrchestrator,
    type TridentSnapshot,
    type TridentVersion,
    type TridentVolume,
    type TridentVolumePublication,
} from './trident.js';
import { quantity, type Tone } from './units.js';

export interface Lists {
    orchestrators: TridentOrchestrator[];
    configs: TridentBackendConfig[];
    backends: TridentBackend[];
    volumes: TridentVolume[];
    publications: TridentVolumePublication[];
    nodes: TridentNode[];
    snapshots: TridentSnapshot[];
    versions: TridentVersion[];
    mirrors: TridentMirrorRelationship[];
    pvs: PersistentVolume[];
    claims: PersistentVolumeClaim[];
    classes: StorageClass[];
    controllerPods: Pod[];
    nodePods: Pod[];
    operatorPods: Pod[];
}

export function emptyLists(): Lists {
    return {
        orchestrators: [],
        configs: [],
        backends: [],
        volumes: [],
        publications: [],
        nodes: [],
        snapshots: [],
        versions: [],
        mirrors: [],
        pvs: [],
        claims: [],
        classes: [],
        controllerPods: [],
        nodePods: [],
        operatorPods: [],
    };
}

// ----- drivers ---------------------------------------------------------------

export interface DriverInfo {
    /** The driver as Trident names it: ontap-nas, ontap-san, azure-netapp-files … */
    name: string;
    /** For a person: "ONTAP NAS". */
    label: string;
    /** ONTAP, Cloud or Element -- where the storage physically is. */
    family: 'ONTAP' | 'Cloud' | 'Element' | 'Other';
    /** What a workload gets: a share or a disk. */
    kind: 'file' | 'block' | '';
    /** One line on what this driver actually creates per volume. */
    gives: string;
}

const DRIVERS: Record<string, Omit<DriverInfo, 'name'>> = {
    'ontap-nas': { label: 'ONTAP NAS', family: 'ONTAP', kind: 'file', gives: 'one FlexVol per volume, shared over NFS or SMB' },
    'ontap-nas-economy': { label: 'ONTAP NAS economy', family: 'ONTAP', kind: 'file', gives: 'one qtree per volume, many to a FlexVol' },
    'ontap-nas-flexgroup': { label: 'ONTAP FlexGroup', family: 'ONTAP', kind: 'file', gives: 'one FlexGroup per volume, spread over every aggregate' },
    'ontap-san': { label: 'ONTAP SAN', family: 'ONTAP', kind: 'block', gives: 'one LUN or namespace in its own FlexVol' },
    'ontap-san-economy': { label: 'ONTAP SAN economy', family: 'ONTAP', kind: 'block', gives: 'one LUN per volume, many to a FlexVol' },
    'solidfire-san': { label: 'Element (SolidFire)', family: 'Element', kind: 'block', gives: 'one Element volume per volume, over iSCSI' },
    'azure-netapp-files': { label: 'Azure NetApp Files', family: 'Cloud', kind: 'file', gives: 'one ANF volume per volume, over NFS or SMB' },
    'google-cloud-netapp-volumes': { label: 'Google Cloud NetApp Volumes', family: 'Cloud', kind: 'file', gives: 'one NetApp volume per volume in Google Cloud' },
    'gcp-cvs': { label: 'Cloud Volumes Service', family: 'Cloud', kind: 'file', gives: 'one CVS volume per volume in Google Cloud' },
};

export function driverInfo(name: string | undefined): DriverInfo {
    const known = name ? DRIVERS[name] : undefined;
    if (known) return { name: name ?? '', ...known };
    return { name: name ?? '', label: name || 'unknown driver', family: 'Other', kind: '', gives: '' };
}

/** What travels on the wire, which is what a node needs ready to mount it. */
export function wireProtocol(driver: DriverInfo, spec: BackendSpec, volumeProtocol = ''): string {
    const kind = volumeProtocol === 'block' ? 'block' : volumeProtocol === 'file' ? 'file' : driver.kind;
    if (kind === 'block') {
        const san = String(spec.sanType ?? '').toLowerCase();
        if (san === 'nvme') return 'NVMe/TCP';
        if (san === 'fcp') return 'FC';
        return 'iSCSI';
    }
    if (kind === 'file') return String(spec.nasType ?? '').toLowerCase() === 'smb' ? 'SMB' : 'NFS';
    return '—';
}

/**
 * The backend's own config out of a TridentBackend.
 *
 * Trident persists it wrapped by driver family -- `ontap_config`,
 * `solidfire_config`, `azure_config` and so on -- and the wrapper's name has
 * changed between releases. So rather than know every wrapper, take the first
 * object in `config` that names a storage driver, and `config` itself if it
 * does so directly.
 */
export function persistedConfig(tbe: TridentBackend | undefined): BackendSpec {
    const config = tbe?.config;
    if (!config || typeof config !== 'object') return {};
    if (typeof config['storageDriverName'] === 'string') return config as BackendSpec;
    for (const value of Object.values(config)) {
        if (value && typeof value === 'object' && typeof (value as BackendSpec).storageDriverName === 'string') return value as BackendSpec;
    }
    return {};
}

// ----- views -----------------------------------------------------------------

export interface PoolView {
    name: string;
    volumes: number;
    bytes: number;
}

export interface BackendView {
    /** Stable across refreshes: the backend's UUID, or its config's uid before it has one. */
    key: string;
    name: string;
    uuid: string;
    tbc: TridentBackendConfig | null;
    tbe: TridentBackend | null;
    spec: BackendSpec;
    driver: DriverInfo;
    protocol: string;
    /** Where it points: the SVM and management LIF, a cloud region, an Element endpoint. */
    target: string;
    svm: string;
    state: string;
    suspended: boolean;
    tone: Tone;
    /** One sentence on its state, in words. */
    sentence: string;
    volumes: VolumeView[];
    bytes: number;
    snapshotBytes: number;
    snapshots: number;
    pools: PoolView[];
    limitVolumeSize: number;
    /** 0-7: the --chart-N slot this backend is drawn in everywhere. */
    color: number;
}

export interface VolumeView {
    name: string;
    internalName: string;
    bytes: number;
    protocol: string;
    backendKey: string;
    backendName: string;
    pool: string;
    storageClass: string;
    claim: { namespace: string; name: string } | null;
    claimPhase: string;
    pvName: string;
    accessMode: string;
    volumeMode: string;
    state: string;
    tone: Tone;
    orphaned: boolean;
    nodes: string[];
    snapshots: number;
    snapshotBytes: number;
    created: string;
    clonedFrom: string;
    imported: boolean;
    mirrored: string;
}

export interface NodeView {
    name: string;
    iqn: string;
    nqn: string;
    wwpns: number;
    os: string;
    services: string[];
    ips: string[];
    publicationState: string;
    tone: Tone;
    volumes: VolumeView[];
    bytes: number;
    /** The CSI node pod on this machine, when there is one. */
    pod: Pod | null;
    podReady: boolean;
}

export interface ClassView {
    name: string;
    sc: StorageClass;
    isDefault: boolean;
    backendType: string;
    /** Backends whose volumes this class could be satisfied from. */
    backends: string[];
    volumes: number;
    bytes: number;
    pending: number;
}

export interface OrchestratorView {
    name: string;
    status: string;
    version: string;
    namespace: string;
    message: string;
    tone: Tone;
    logLevel: string;
    autosupport: boolean;
    controllerReady: number;
    controllerTotal: number;
    nodeReady: number;
    nodeTotal: number;
    operator: boolean;
    operatorReady: boolean;
}

export interface Inventory {
    orchestrator: OrchestratorView | null;
    backends: BackendView[];
    volumes: VolumeView[];
    nodes: NodeView[];
    classes: ClassView[];
    pendingClaims: PersistentVolumeClaim[];
    totalBytes: number;
    snapshotCount: number;
    snapshotBytes: number;
    publications: number;
}

export function podReady(pod: Pod): boolean {
    if (pod.status?.phase !== 'Running') return false;
    const statuses = pod.status.containerStatuses ?? [];
    return statuses.length > 0 && statuses.every((s) => s.ready === true);
}

function backendTone(tbc: TridentBackendConfig | null, tbe: TridentBackend | null): { state: string; tone: Tone; sentence: string; suspended: boolean } {
    const suspended = (tbe?.userState ?? tbc?.spec?.userState ?? '').toLowerCase() === 'suspended';
    if (tbe) {
        const state = (tbe.state ?? (tbe.online ? 'online' : 'unknown')).toLowerCase();
        const reason = tbe.stateReason ? ` ${tbe.stateReason}` : '';
        if (state === 'online' && suspended) return { state: 'suspended', tone: 'info', sentence: 'Online, but suspended: existing volumes work, new ones are not placed here.', suspended };
        if (state === 'online') return { state, tone: 'ok', sentence: 'Online and taking new volumes.', suspended };
        if (state === 'deleting') return { state, tone: 'warn', sentence: 'Being deleted: it goes once its last volume does.', suspended };
        if (state === 'offline') return { state, tone: 'error', sentence: `Offline: Trident cannot reach the storage.${reason}`, suspended };
        if (state === 'failed') return { state, tone: 'error', sentence: `Failed.${reason || ' Trident could not initialise the driver.'}`, suspended };
        return { state, tone: 'warn', sentence: `Trident reports ${state}.${reason}`, suspended };
    }
    // A config with no backend behind it: the commonest Trident mistake, a
    // wrong password or LIF, and the reason is only in status.message.
    const phase = tbc?.status?.phase ?? '';
    const op = tbc?.status?.lastOperationStatus ?? '';
    const message = tbc?.status?.message ?? '';
    if (phase === 'Lost') return { state: 'lost', tone: 'error', sentence: `Its backend was deleted out from under the config. ${message}`.trim(), suspended };
    if (op === 'Failed') return { state: 'failed', tone: 'error', sentence: message || 'Trident could not create a backend from this config.', suspended };
    if (op === 'Processing' || phase === '') return { state: 'pending', tone: 'warn', sentence: message || 'Trident has not picked this config up yet.', suspended };
    if (phase === 'Deleting') return { state: 'deleting', tone: 'warn', sentence: message || 'Being deleted.', suspended };
    return { state: phase.toLowerCase() || 'unbound', tone: 'warn', sentence: message || 'No backend is bound to this config.', suspended };
}

function targetOf(spec: BackendSpec, driver: DriverInfo): string {
    if (driver.family === 'ONTAP') {
        const parts = [spec.svm ? `SVM ${spec.svm}` : '', spec.managementLIF ?? ''].filter(Boolean);
        return parts.join(' · ') || 'ONTAP';
    }
    if (driver.family === 'Element') return spec.Endpoint ? String(spec.Endpoint).replace(/^https?:\/\/[^@]*@/, 'https://') : String(spec.SVIP ?? '');
    if (driver.family === 'Cloud') return [spec.location, spec.serviceLevel].filter(Boolean).join(' · ');
    return '';
}

function volumeTone(volume: TridentVolume, backendKnown: boolean): Tone {
    const state = (volume.state ?? 'online').toLowerCase();
    if (volume.orphaned || state === 'missing_backend' || !backendKnown) return 'error';
    if (state !== 'online') return 'warn';
    return 'ok';
}

const ACCESS_SHORT: Record<string, string> = {
    ReadWriteOnce: 'RWO',
    ReadOnlyMany: 'ROX',
    ReadWriteMany: 'RWX',
    ReadWriteOncePod: 'RWOP',
};

export function shortAccess(mode: string | undefined): string {
    if (!mode) return '';
    return ACCESS_SHORT[mode] ?? mode;
}

/**
 * Which backends a Trident storage class can place volumes on.
 *
 * Trident matches on `backendType`, on explicit `storagePools` /
 * `additionalStoragePools` ("backend:pool1,pool2;other:.*"), and on
 * attributes. Attributes need each pool's offered capabilities, which only
 * Trident's core knows, so this is the honest approximation: a class that
 * names pools gets those backends, one that names a backend type gets every
 * backend of it, and one that names neither may use any.
 */
export function classBackends(sc: StorageClass, backends: { name: string; driver: DriverInfo }[]): string[] {
    const params = sc.parameters ?? {};
    const named = new Set<string>();
    let namesPools = false;
    for (const key of ['storagePools', 'additionalStoragePools']) {
        const value = params[key];
        if (!value) continue;
        namesPools = true;
        for (const entry of value.split(';')) {
            const backend = entry.split(':')[0]?.trim();
            if (!backend) continue;
            let pattern: RegExp | null = null;
            try {
                pattern = new RegExp(`^(?:${backend})$`);
            } catch {
                pattern = null;
            }
            for (const candidate of backends) if (pattern ? pattern.test(candidate.name) : candidate.name === backend) named.add(candidate.name);
        }
    }
    const type = params['backendType'] ?? '';
    // A class that names pools gets only those -- and none at all when none of them exist.
    let pool = namesPools ? backends.filter((b) => named.has(b.name)) : backends;
    if (type) pool = pool.filter((b) => b.driver.name === type);
    return pool.map((b) => b.name).sort();
}

const DEFAULT_CLASS = 'storageclass.kubernetes.io/is-default-class';

export function inventory(lists: Lists): Inventory {
    // --- backends: a config and the backend it made, or either alone --------
    const tbeByUUID = new Map<string, TridentBackend>();
    const tbeByConfig = new Map<string, TridentBackend>();
    for (const tbe of lists.backends) {
        if (tbe.backendUUID) tbeByUUID.set(tbe.backendUUID, tbe);
        if (tbe.configRef) tbeByConfig.set(tbe.configRef, tbe);
    }
    const used = new Set<TridentBackend>();
    const pairs: { tbc: TridentBackendConfig | null; tbe: TridentBackend | null }[] = [];
    for (const tbc of lists.configs) {
        const uuid = tbc.status?.backendInfo?.backendUUID ?? '';
        const tbe = (uuid && tbeByUUID.get(uuid)) || (tbc.metadata.uid ? tbeByConfig.get(tbc.metadata.uid) : undefined) || null;
        if (tbe) used.add(tbe);
        pairs.push({ tbc, tbe });
    }
    // Backends made with tridentctl have no config. They are as real as the rest.
    for (const tbe of lists.backends) if (!used.has(tbe)) pairs.push({ tbc: null, tbe });

    const backends: BackendView[] = pairs.map(({ tbc, tbe }) => {
        const persisted = persistedConfig(tbe ?? undefined);
        const spec: BackendSpec = { ...persisted, ...(tbc?.spec ?? {}) };
        const driver = driverInfo(spec.storageDriverName);
        const name = tbe?.backendName || tbc?.status?.backendInfo?.backendName || spec.backendName || tbc?.metadata.name || tbe?.metadata.name || 'unnamed';
        const uuid = tbe?.backendUUID || tbc?.status?.backendInfo?.backendUUID || '';
        const status = backendTone(tbc, tbe);
        return {
            key: uuid || `tbc:${tbc?.metadata.namespace ?? ''}/${tbc?.metadata.name ?? name}`,
            name,
            uuid,
            tbc,
            tbe,
            spec,
            driver,
            protocol: wireProtocol(driver, spec),
            target: targetOf(spec, driver),
            svm: spec.svm ?? '',
            state: status.state,
            suspended: status.suspended,
            tone: status.tone,
            sentence: status.sentence,
            volumes: [],
            bytes: 0,
            snapshotBytes: 0,
            snapshots: 0,
            pools: [],
            limitVolumeSize: quantity(spec.limitVolumeSize),
            color: 0,
        };
    });
    backends.sort((a, b) => a.name.localeCompare(b.name));
    // Colour follows the backend, by name order, never by size: a new volume
    // must not repaint every chart.
    let slot = 0;
    for (const b of backends) b.color = b.tbe ? Math.min(slot++, 6) : 7;
    const byUUID = new Map(backends.filter((b) => b.uuid).map((b) => [b.uuid, b]));

    // --- the Kubernetes side: PV -> claim ------------------------------------
    const pvByName = new Map<string, PersistentVolume>();
    for (const pv of lists.pvs) if (isTridentPV(pv)) pvByName.set(pv.spec?.csi?.volumeHandle || pv.metadata.name, pv);
    const claimByKey = new Map(lists.claims.map((c) => [`${c.metadata.namespace}/${c.metadata.name}`, c]));

    // --- publications and snapshots, by volume ------------------------------
    const nodesOf = new Map<string, string[]>();
    for (const pub of lists.publications) {
        if (!pub.volumeID || !pub.nodeID) continue;
        const list = nodesOf.get(pub.volumeID) ?? [];
        if (!list.includes(pub.nodeID)) list.push(pub.nodeID);
        nodesOf.set(pub.volumeID, list);
    }
    const snapsOf = new Map<string, { count: number; bytes: number }>();
    let snapshotBytes = 0;
    for (const snap of lists.snapshots) {
        const volume = snap.spec?.volumeName ?? '';
        const bytes = quantity(snap.size_bytes);
        snapshotBytes += bytes;
        const entry = snapsOf.get(volume) ?? { count: 0, bytes: 0 };
        entry.count++;
        entry.bytes += bytes;
        snapsOf.set(volume, entry);
    }
    const mirrorOf = new Map<string, string>();
    for (const mirror of lists.mirrors) {
        for (const mapping of mirror.spec?.volumeMappings ?? []) {
            if (mapping.localPVCName) mirrorOf.set(`${mirror.metadata.namespace}/${mapping.localPVCName}`, mirror.spec?.state || 'mirrored');
        }
    }

    // --- volumes --------------------------------------------------------------
    const volumes: VolumeView[] = lists.volumes.map((tv) => {
        const name = tv.config?.name || tv.metadata.name;
        const backend = tv.backendUUID ? byUUID.get(tv.backendUUID) : undefined;
        const pv = pvByName.get(name);
        const ref = pv?.spec?.claimRef;
        const claim = ref?.namespace && ref.name ? { namespace: ref.namespace, name: ref.name } : null;
        const claimObject = claim ? claimByKey.get(`${claim.namespace}/${claim.name}`) : undefined;
        const snaps = snapsOf.get(name) ?? { count: 0, bytes: 0 };
        const view: VolumeView = {
            name,
            internalName: tv.config?.internalName ?? '',
            bytes: quantity(tv.config?.size) || quantity(pv?.spec?.capacity?.storage),
            protocol: backend ? wireProtocol(backend.driver, backend.spec, tv.config?.protocol) : tv.config?.protocol === 'block' ? 'block' : tv.config?.protocol === 'file' ? 'file' : '—',
            backendKey: backend?.key ?? '',
            backendName: backend?.name ?? '',
            pool: tv.pool ?? '',
            storageClass: tv.config?.storageClass || pv?.spec?.storageClassName || '',
            claim,
            claimPhase: claimObject?.status?.phase ?? '',
            pvName: pv?.metadata.name ?? '',
            accessMode: shortAccess(tv.config?.accessMode) || shortAccess(pv?.spec?.accessModes?.[0]),
            volumeMode: tv.config?.volumeMode || pv?.spec?.volumeMode || 'Filesystem',
            state: tv.orphaned ? 'orphaned' : (tv.state ?? 'online'),
            tone: volumeTone(tv, Boolean(backend)),
            orphaned: Boolean(tv.orphaned),
            nodes: (nodesOf.get(name) ?? []).sort(),
            snapshots: snaps.count,
            snapshotBytes: snaps.bytes,
            created: claimObject?.metadata.creationTimestamp || pv?.metadata.creationTimestamp || tv.metadata.creationTimestamp || '',
            clonedFrom: tv.config?.cloneSourceVolume ?? '',
            imported: Boolean(tv.config?.importOriginalName),
            mirrored: claim ? (mirrorOf.get(`${claim.namespace}/${claim.name}`) ?? '') : '',
        };
        if (backend) {
            backend.volumes.push(view);
            backend.bytes += view.bytes;
            backend.snapshots += view.snapshots;
            backend.snapshotBytes += view.snapshotBytes;
        }
        return view;
    });
    volumes.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));

    for (const backend of backends) {
        const pools = new Map<string, PoolView>();
        for (const volume of backend.volumes) {
            const key = volume.pool || 'default';
            const pool = pools.get(key) ?? { name: key, volumes: 0, bytes: 0 };
            pool.volumes++;
            pool.bytes += volume.bytes;
            pools.set(key, pool);
        }
        backend.pools = [...pools.values()].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    }

    // --- nodes ----------------------------------------------------------------
    const podOn = new Map<string, Pod>();
    for (const pod of lists.nodePods) if (pod.spec?.nodeName) podOn.set(pod.spec.nodeName, pod);
    const nodes: NodeView[] = lists.nodes
        .filter((n) => !n.deleted)
        .map((tn) => {
            const name = tn.name || tn.metadata.name;
            const mine = volumes.filter((v) => v.nodes.includes(name));
            const publication = tn.publicationState ?? 'clean';
            const pod = podOn.get(name) ?? null;
            const ready = pod ? podReady(pod) : false;
            const tone: Tone = publication === 'dirty' ? 'warn' : pod && !ready ? 'error' : publication === 'cleanable' ? 'info' : 'ok';
            const os = tn.hostInfo?.os;
            return {
                name,
                iqn: tn.iqn ?? '',
                nqn: tn.nqn ?? '',
                wwpns: Object.values(tn.hostWWPNMap ?? {}).reduce((n, list) => n + list.length, 0),
                os: os ? [os.distro, os.version].filter(Boolean).join(' ') : '',
                services: tn.hostInfo?.services ?? [],
                ips: tn.ips ?? [],
                publicationState: publication,
                tone,
                volumes: mine,
                bytes: mine.reduce((n, v) => n + v.bytes, 0),
                pod,
                podReady: ready,
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

    // --- storage classes ---------------------------------------------------
    const pending = lists.claims.filter((c) => c.status?.phase === 'Pending');
    const classes: ClassView[] = lists.classes
        .filter(isTridentClass)
        .map((sc) => {
            const mine = volumes.filter((v) => v.storageClass === sc.metadata.name);
            return {
                name: sc.metadata.name,
                sc,
                isDefault: sc.metadata.annotations?.[DEFAULT_CLASS] === 'true',
                backendType: sc.parameters?.['backendType'] ?? '',
                backends: classBackends(sc, backends.filter((b) => b.tbe)),
                volumes: mine.length,
                bytes: mine.reduce((n, v) => n + v.bytes, 0),
                pending: pending.filter((c) => c.spec?.storageClassName === sc.metadata.name).length,
            };
        })
        .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    const tridentClassNames = new Set(classes.map((c) => c.name));

    return {
        orchestrator: orchestratorView(lists),
        backends,
        volumes,
        nodes,
        classes,
        pendingClaims: pending.filter((c) => tridentClassNames.has(c.spec?.storageClassName ?? '')),
        totalBytes: volumes.reduce((n, v) => n + v.bytes, 0),
        snapshotCount: lists.snapshots.length,
        snapshotBytes,
        publications: lists.publications.length,
    };
}

function orchestratorView(lists: Lists): OrchestratorView | null {
    const torc = lists.orchestrators[0];
    const version = lists.versions[0];
    const anyPods = lists.controllerPods.length + lists.nodePods.length > 0;
    if (!torc && !version && !anyPods) return null;

    const status = torc?.status?.status ?? (anyPods ? 'Running' : 'Unknown');
    const controllerReady = lists.controllerPods.filter(podReady).length;
    const nodeReady = lists.nodePods.filter(podReady).length;
    let tone: Tone = 'ok';
    if (/fail|error/i.test(status)) tone = 'error';
    else if (/install(ing)?$|updat|uninstall/i.test(status) && status !== 'Installed') tone = 'warn';
    if (lists.controllerPods.length > 0 && controllerReady === 0) tone = 'error';
    else if (tone === 'ok' && nodeReady < lists.nodePods.length) tone = 'warn';

    return {
        name: torc?.metadata.name ?? 'trident',
        status,
        version: (torc?.status?.version || version?.trident_version || '').replace(/^v/, ''),
        namespace: torc?.status?.namespace || torc?.spec?.namespace || version?.metadata.namespace || lists.controllerPods[0]?.metadata.namespace || '',
        message: torc?.status?.message ?? '',
        tone,
        logLevel: torc?.spec?.logLevel || (torc?.spec?.debug ? 'debug' : 'info'),
        autosupport: torc ? !torc.spec?.silenceAutosupport : false,
        controllerReady,
        controllerTotal: lists.controllerPods.length,
        nodeReady,
        nodeTotal: lists.nodePods.length,
        operator: lists.operatorPods.length > 0 || Boolean(torc),
        operatorReady: lists.operatorPods.some(podReady),
    };
}

export { CSI_DRIVER };
