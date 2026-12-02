// The shapes Trident writes, and the kinds the pages read them as.
//
// Field names are the JSON tags from Trident's own types:
// persistent_store/crd/apis/netapp/v1/types.go for the trident.netapp.io
// resources, and operator/crd/apis/netapp/v1 for TridentOrchestrator. Two
// things about them are easy to get wrong and are the reason this file exists:
//
//  * TridentBackend, TridentVolume, TridentNode and TridentVolumePublication
//    have no spec/status. Their fields sit at the top level of the object,
//    beside metadata -- `tbe.state`, not `tbe.status.state`.
//  * Sizes are strings of bytes ("10737418240"), not Kubernetes quantities.
//
// Everything is optional on purpose: a backend Trident has not finished
// bootstrapping, or an object written by an older release, is missing half
// of these, and a page must draw it anyway.

export const ORCHESTRATORS = 'crd:tridentorchestrators.trident.netapp.io';
export const BACKEND_CONFIGS = 'crd:tridentbackendconfigs.trident.netapp.io';
export const BACKENDS = 'crd:tridentbackends.trident.netapp.io';
export const VOLUMES = 'crd:tridentvolumes.trident.netapp.io';
export const PUBLICATIONS = 'crd:tridentvolumepublications.trident.netapp.io';
export const NODES = 'crd:tridentnodes.trident.netapp.io';
export const SNAPSHOTS = 'crd:tridentsnapshots.trident.netapp.io';
export const VERSIONS = 'crd:tridentversions.trident.netapp.io';
export const MIRRORS = 'crd:tridentmirrorrelationships.trident.netapp.io';

export const PODS = 'pods';
export const PVS = 'persistentvolumes';
export const PVCS = 'persistentvolumeclaims';
export const STORAGE_CLASSES = 'storageclasses';
export const K8S_NODES = 'nodes';

/** The CSI driver name Trident registers. Every Trident PV and class names it. */
export const CSI_DRIVER = 'csi.trident.netapp.io';

export interface Meta {
    name: string;
    namespace?: string;
    uid?: string;
    creationTimestamp?: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
    deletionTimestamp?: string;
    [key: string]: unknown;
}

export interface TridentOrchestrator {
    metadata: Meta;
    spec?: {
        namespace?: string;
        debug?: boolean;
        logLevel?: string;
        autosupportImage?: string;
        silenceAutosupport?: boolean;
        windows?: boolean;
        cloudProvider?: string;
        enableForceDetach?: boolean;
        IPv6?: boolean;
    };
    status?: {
        /** Installed, Installing, Updating, Failed, Uninstalling, Uninstalled, Error. */
        status?: string;
        version?: string;
        namespace?: string;
        message?: string;
        currentInstallationParams?: Record<string, string | boolean | undefined>;
    };
}

/** What a backend config says to connect to. Driver-specific fields are optional. */
export interface BackendSpec {
    version?: number;
    storageDriverName?: string;
    backendName?: string;
    managementLIF?: string;
    dataLIF?: string;
    svm?: string;
    sanType?: string;
    nasType?: string;
    storagePrefix?: string;
    limitVolumeSize?: string;
    limitAggregateUsage?: string;
    autoExportPolicy?: boolean;
    credentials?: { name?: string; type?: string };
    deletionPolicy?: string;
    userState?: string;
    /** Azure NetApp Files / Google Cloud NetApp Volumes. */
    location?: string;
    serviceLevel?: string;
    subscriptionID?: string;
    projectNumber?: string;
    /** SolidFire. */
    Endpoint?: string;
    SVIP?: string;
    TenantName?: string;
    labels?: Record<string, string>;
    defaults?: Record<string, string>;
    /** Virtual pools: each a set of attributes a storage class can select by. */
    storage?: { labels?: Record<string, string>; zone?: string; defaults?: Record<string, string>; serviceLevel?: string; [k: string]: unknown }[];
    [key: string]: unknown;
}

export interface TridentBackendConfig {
    metadata: Meta;
    spec?: BackendSpec;
    status?: {
        backendInfo?: { backendName?: string; backendUUID?: string };
        deletionPolicy?: string;
        /** Success, Failed, Processing. */
        lastOperationStatus?: string;
        message?: string;
        /** Bound, Unbound, Deleting, Lost, Unknown. */
        phase?: string;
    };
}

export interface TridentBackend {
    metadata: Meta;
    backendName?: string;
    backendUUID?: string;
    /**
     * The persisted config, wrapped by driver family: `{ ontap_config: {...} }`,
     * `{ solidfire_config: {...} }`, `{ azure_config: {...} }` …
     */
    config?: Record<string, unknown>;
    online?: boolean;
    /** online, offline, failed, deleting, unknown. */
    state?: string;
    /** normal or suspended -- the admin's switch, as opposed to Trident's view. */
    userState?: string;
    stateReason?: string;
    version?: string;
    /** The uid of the TridentBackendConfig this came from; empty for tridentctl-made backends. */
    configRef?: string;
}

export interface TridentVolume {
    metadata: Meta;
    config?: {
        name?: string;
        internalName?: string;
        /** Bytes, as a string. */
        size?: string;
        /** file or block. */
        protocol?: string;
        storageClass?: string;
        accessMode?: string;
        volumeMode?: string;
        snapshotPolicy?: string;
        snapshotReserve?: string;
        exportPolicy?: string;
        encryption?: string;
        cloneSourceVolume?: string;
        cloneSourceSnapshot?: string;
        importOriginalName?: string;
        importNotManaged?: boolean;
        namespace?: string;
        requestName?: string;
        accessInfo?: Record<string, unknown>;
        [key: string]: unknown;
    };
    backendUUID?: string;
    pool?: string;
    orphaned?: boolean;
    /** online, deleting, upgrading, missing_backend, … */
    state?: string;
}

export interface TridentVolumePublication {
    metadata: Meta;
    volumeID?: string;
    nodeID?: string;
    readOnly?: boolean;
    accessMode?: number;
}

export interface TridentNode {
    metadata: Meta;
    name?: string;
    iqn?: string;
    nqn?: string;
    ips?: string[];
    hostWWPNMap?: Record<string, string[]>;
    hostInfo?: { os?: { distro?: string; version?: string; release?: string }; services?: string[] };
    deleted?: boolean;
    /** clean, cleanable, dirty -- whether Trident trusts what is published here. */
    publicationState?: string;
}

export interface TridentSnapshot {
    metadata: Meta;
    spec?: { name?: string; internalName?: string; volumeName?: string; volumeInternalName?: string };
    created?: string;
    size_bytes?: string | number;
    state?: string;
}

export interface TridentVersion {
    metadata: Meta;
    trident_version?: string;
    trident_api_version?: string;
    go_version?: string;
}

export interface TridentMirrorRelationship {
    metadata: Meta;
    spec?: {
        state?: string;
        replicationPolicy?: string;
        replicationSchedule?: string;
        volumeMappings?: { localPVCName?: string; remoteVolumeHandle?: string }[];
    };
    status?: {
        conditions?: { state?: string; localPVCName?: string; remoteVolumeHandle?: string; message?: string; lastTransitionTime?: string }[];
    };
}

export interface Pod {
    metadata: Meta;
    spec?: { nodeName?: string; containers?: { name: string; image?: string }[] };
    status?: {
        phase?: string;
        containerStatuses?: { name: string; ready?: boolean; restartCount?: number; state?: { waiting?: { reason?: string } } }[];
    };
}

export interface PersistentVolume {
    metadata: Meta;
    spec?: {
        capacity?: { storage?: string };
        storageClassName?: string;
        claimRef?: { namespace?: string; name?: string };
        csi?: { driver?: string; volumeHandle?: string; volumeAttributes?: Record<string, string> };
        persistentVolumeReclaimPolicy?: string;
        accessModes?: string[];
        volumeMode?: string;
    };
    status?: { phase?: string };
}

export interface PersistentVolumeClaim {
    metadata: Meta;
    spec?: { storageClassName?: string; volumeName?: string; resources?: { requests?: { storage?: string } }; accessModes?: string[]; volumeMode?: string };
    status?: { phase?: string; capacity?: { storage?: string } };
}

export interface StorageClass {
    metadata: Meta;
    provisioner?: string;
    parameters?: Record<string, string>;
    reclaimPolicy?: string;
    volumeBindingMode?: string;
    allowVolumeExpansion?: boolean;
}

/** Whether a PV or StorageClass belongs to Trident. */
export function isTridentClass(sc: StorageClass): boolean {
    return sc.provisioner === CSI_DRIVER || sc.provisioner === 'netapp.io/trident';
}

export function isTridentPV(pv: PersistentVolume): boolean {
    return pv.spec?.csi?.driver === CSI_DRIVER;
}
