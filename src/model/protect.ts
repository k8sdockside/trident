// Trident Protect: what is protected, how recently, and what is not.
//
// Protect is a second install beside Trident, with its own custom resources in
// protect.trident.netapp.io. An Application names the namespaces it covers;
// Snapshots and Backups are recovery points of one Application; a Schedule
// makes them on a timetable; an AppVault is the bucket the backups go to; a
// restore is one of four kinds, depending on where from (snapshot or backup)
// and where to (a new namespace or in place).
//
// The question a person brings is "if this namespace were lost now, how much
// would I lose?". So the joins here end at the namespace: every namespace that
// holds a Trident volume, which Application covers it, and how old its newest
// recovery point is.

import type { Meta } from './trident.js';
import type { Tone } from './units.js';

export const PROTECT_GROUP = 'protect.trident.netapp.io';
export const PROTECT_API = `${PROTECT_GROUP}/v1`;

export const P_APPS = `crd:applications.${PROTECT_GROUP}`;
export const P_VAULTS = `crd:appvaults.${PROTECT_GROUP}`;
export const P_SNAPSHOTS = `crd:snapshots.${PROTECT_GROUP}`;
export const P_BACKUPS = `crd:backups.${PROTECT_GROUP}`;
export const P_SCHEDULES = `crd:schedules.${PROTECT_GROUP}`;
export const P_SNAPSHOT_RESTORES = `crd:snapshotrestores.${PROTECT_GROUP}`;
export const P_BACKUP_RESTORES = `crd:backuprestores.${PROTECT_GROUP}`;
export const P_SNAPSHOT_INPLACE = `crd:snapshotinplacerestores.${PROTECT_GROUP}`;
export const P_BACKUP_INPLACE = `crd:backupinplacerestores.${PROTECT_GROUP}`;
export const P_MIRRORS = `crd:appmirrorrelationships.${PROTECT_GROUP}`;
export const P_HOOKS = `crd:exechooks.${PROTECT_GROUP}`;
export const SNAPSHOT_CLASSES = 'crd:volumesnapshotclasses.snapshot.storage.k8s.io';

/** The label Protect's Helm chart puts on its controller's pods. */
export const PROTECT_SELECTOR = 'app.kubernetes.io/name=trident-protect';

// ----- what the cluster holds -------------------------------------------------

interface Condition {
    type: string;
    status: string;
    reason?: string;
    message?: string;
    lastTransitionTime?: string;
}

export interface ProtectApplication {
    metadata: Meta;
    spec?: { includedNamespaces?: { namespace: string; labelSelector?: unknown }[]; includedVirtualMachines?: unknown[] };
    status?: {
        conditions?: Condition[];
        protectionState?: string;
        protectionHealthState?: string;
        resourceCount?: number;
        storageCapacityBytes?: number;
        storageUsedCapacityBytes?: number;
    };
}

export interface AppVault {
    metadata: Meta;
    spec?: {
        providerType?: string;
        prefix?: string;
        providerConfig?: {
            s3?: { bucketName?: string; endpoint?: string; secure?: string; skipCertValidation?: string };
            azure?: { accountName?: string; bucketName?: string; endpoint?: string };
            gcp?: { bucketName?: string; projectID?: string };
        };
        providerCredentials?: Record<string, { valueFromSecret?: { name?: string; key?: string } }>;
    };
    status?: { state?: string; error?: string; message?: string };
}

export interface RecoveryObject {
    metadata: Meta;
    spec?: { applicationRef?: string; appVaultRef?: string; reclaimPolicy?: string; dataMover?: string; snapshotRef?: string };
    status?: {
        state?: string;
        error?: string;
        appArchivePath?: string;
        appVaultRef?: string;
        completionTimestamp?: string;
        restoreSize?: number;
        sourceSnapshotName?: string;
        conditions?: Condition[];
        progress?: { volumeBackups?: { progress?: { bytesCompleted?: number; bytesRemaining?: number; totalBytes?: number } }[] };
        volumeInfos?: { capacity?: { allocated?: number; used?: number } }[];
    };
}

export interface ProtectSchedule {
    metadata: Meta;
    spec?: {
        applicationRef?: string;
        appVaultRef?: string;
        enabled?: boolean;
        granularity?: string;
        minute?: string;
        hour?: string;
        dayOfWeek?: string;
        dayOfMonth?: string;
        snapshotRetention?: string;
        backupRetention?: string;
        recurrenceRule?: string;
        dataMover?: string;
    };
    status?: { state?: string; error?: string; lastScheduleTime?: string };
}

export interface RestoreObject {
    metadata: Meta;
    spec?: { appVaultRef?: string; appArchivePath?: string; namespaceMapping?: { source: string; destination: string }[] };
    status?: { state?: string; error?: string; completionTimestamp?: string; applicationRef?: string; sourceSnapshot?: { name?: string; namespace?: string }; sourceBackup?: { name?: string; namespace?: string } };
}

export interface MirrorObject {
    metadata: Meta;
    spec?: { desiredState?: string; sourceApplicationName?: string; sourceAppVaultRef?: string; destinationAppVaultRef?: string; recurrenceRule?: string };
    status?: { state?: string; error?: string; lastTransferredSnapshot?: { name?: string; completionTimestamp?: string } };
}

export interface SnapshotClass {
    metadata: Meta;
    driver?: string;
    deletionPolicy?: string;
}

export interface ProtectLists {
    /** False when the cluster does not serve the Application kind: Protect is not installed. */
    served: boolean;
    apps: ProtectApplication[];
    vaults: AppVault[];
    snapshots: RecoveryObject[];
    backups: RecoveryObject[];
    schedules: ProtectSchedule[];
    restores: { kind: RestoreKind; item: RestoreObject }[];
    mirrors: MirrorObject[];
    snapshotClasses: SnapshotClass[];
    controllerPods: { metadata: Meta; status?: { phase?: string; containerStatuses?: { ready?: boolean }[] } }[];
}

export type RestoreKind = 'SnapshotRestore' | 'BackupRestore' | 'SnapshotInplaceRestore' | 'BackupInplaceRestore';

export function emptyProtect(): ProtectLists {
    return { served: false, apps: [], vaults: [], snapshots: [], backups: [], schedules: [], restores: [], mirrors: [], snapshotClasses: [], controllerPods: [] };
}

// ----- what it means ------------------------------------------------------------

/** One namespace that holds Trident volumes. */
export interface Workload {
    namespace: string;
    volumes: number;
    bytes: number;
}

export interface PointView {
    kind: 'Snapshot' | 'Backup';
    name: string;
    namespace: string;
    app: string;
    vault: string;
    archivePath: string;
    state: string;
    tone: Tone;
    /** When it finished; when it started, if it has not. */
    at: number;
    done: boolean;
    error: string;
    bytes: number;
    /** 0..1 while a backup moves data; -1 when there is nothing to measure. */
    progress: number;
    scheduled: string;
    object: RecoveryObject;
}

export interface ScheduleView {
    name: string;
    namespace: string;
    app: string;
    vault: string;
    enabled: boolean;
    granularity: string;
    /** "Daily at 02:00", in words. */
    when: string;
    keepSnapshots: number;
    keepBackups: number;
    /** How often it runs, for judging whether the newest point is late. */
    periodMs: number;
    state: string;
    error: string;
    last: number;
    object: ProtectSchedule;
}

export interface AppView {
    name: string;
    namespace: string;
    namespaces: string[];
    /** The state Protect writes, as it writes it. */
    reported: string;
    /** What this page makes of it. */
    level: 'protected' | 'snapshots-only' | 'unprotected' | 'failing';
    tone: Tone;
    sentence: string;
    points: PointView[];
    lastSnapshot: PointView | null;
    lastBackup: PointView | null;
    /** How old the newest completed recovery point is, in ms; Infinity when there is none. */
    exposureMs: number;
    schedules: ScheduleView[];
    volumes: number;
    bytes: number;
    running: number;
    object: ProtectApplication;
}

export interface VaultView {
    name: string;
    namespace: string;
    provider: string;
    bucket: string;
    endpoint: string;
    state: string;
    tone: Tone;
    error: string;
    secrets: string[];
    points: number;
    object: AppVault;
}

export interface RestoreView {
    kind: RestoreKind;
    name: string;
    namespace: string;
    inPlace: boolean;
    from: string;
    to: string;
    state: string;
    tone: Tone;
    error: string;
    at: number;
    object: RestoreObject;
}

export interface Step {
    id: 'controller' | 'snapshot-class' | 'vault' | 'application' | 'schedule';
    done: boolean;
    title: string;
    detail: string;
}

export interface ProtectView {
    installed: boolean;
    namespace: string;
    version: string;
    controllerReady: boolean;
    apps: AppView[];
    vaults: VaultView[];
    schedules: ScheduleView[];
    points: PointView[];
    restores: RestoreView[];
    mirrors: MirrorObject[];
    workloads: Workload[];
    /** Namespaces with Trident volumes that no Application covers. */
    unprotected: Workload[];
    covered: number;
    steps: Step[];
    snapshotClass: string;
}

const DONE = /^(completed|available|ready|succeeded)$/i;
const FAILED = /^(failed|error)$/i;
const RUNNING = /^(running|pending|inprogress|in progress|removing|creating)$/i;

export function stateTone(state: string | undefined): Tone {
    const s = state ?? '';
    if (DONE.test(s)) return 'ok';
    if (FAILED.test(s)) return 'error';
    if (RUNNING.test(s)) return 'info';
    return s ? 'warn' : '';
}

function time(ts: string | undefined): number {
    const t = ts ? Date.parse(ts) : NaN;
    return Number.isNaN(t) ? 0 : t;
}

function point(kind: 'Snapshot' | 'Backup', o: RecoveryObject): PointView {
    const st = o.status ?? {};
    const state = st.state ?? '';
    const done = DONE.test(state);
    let progress = -1;
    if (kind === 'Backup' && !done) {
        let total = 0;
        let moved = 0;
        for (const v of st.progress?.volumeBackups ?? []) {
            const p = v.progress ?? {};
            const t = p.totalBytes ?? (p.bytesCompleted ?? 0) + (p.bytesRemaining ?? 0);
            total += t;
            moved += p.bytesCompleted ?? 0;
        }
        if (total > 0) progress = moved / total;
    }
    const bytes = st.restoreSize ?? (st.volumeInfos ?? []).reduce((n, v) => n + (v.capacity?.used ?? v.capacity?.allocated ?? 0), 0);
    return {
        kind,
        name: o.metadata.name,
        namespace: o.metadata.namespace ?? '',
        app: o.spec?.applicationRef ?? '',
        vault: st.appVaultRef ?? o.spec?.appVaultRef ?? '',
        archivePath: st.appArchivePath ?? '',
        state: state || 'Pending',
        tone: stateTone(state || 'Pending'),
        at: time(st.completionTimestamp) || time(o.metadata.creationTimestamp),
        done,
        error: st.error ?? '',
        bytes,
        progress,
        scheduled: o.metadata.labels?.['protect.trident.netapp.io/schedule'] ?? o.metadata.annotations?.['protect.trident.netapp.io/schedule'] ?? '',
        object: o,
    };
}

const DAY = 86_400_000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function pad(n: string | undefined): string {
    return String(n ?? '0').padStart(2, '0');
}

/** A schedule's timetable in words, and how often that is. */
export function describeSchedule(spec: ProtectSchedule['spec'] = {}): { when: string; periodMs: number } {
    const at = `${pad(spec.hour)}:${pad(spec.minute)}`;
    switch ((spec.granularity ?? '').toLowerCase()) {
        case 'hourly':
            return { when: `Hourly at :${pad(spec.minute)}`, periodMs: DAY / 24 };
        case 'daily':
            return { when: `Daily at ${at}`, periodMs: DAY };
        case 'weekly':
            return { when: `${WEEKDAYS[Number(spec.dayOfWeek ?? 0)] ?? 'Weekly'}s at ${at}`, periodMs: 7 * DAY };
        case 'monthly':
            return { when: `Monthly on day ${spec.dayOfMonth === '-1' ? 'last' : (spec.dayOfMonth ?? '1')} at ${at}`, periodMs: 31 * DAY };
        default: {
            const rule = spec.recurrenceRule ?? '';
            const freq = /FREQ=(\w+)/.exec(rule)?.[1] ?? '';
            const interval = Number(/INTERVAL=(\d+)/.exec(rule)?.[1] ?? 1);
            const unit = { MINUTELY: 60_000, HOURLY: DAY / 24, DAILY: DAY, WEEKLY: 7 * DAY }[freq] ?? DAY;
            const words = { MINUTELY: 'minute', HOURLY: 'hour', DAILY: 'day', WEEKLY: 'week' }[freq] ?? 'run';
            return { when: rule ? `Every ${interval > 1 ? `${interval} ${words}s` : words}` : 'Custom', periodMs: unit * interval };
        }
    }
}

function schedule(o: ProtectSchedule): ScheduleView {
    const spec = o.spec ?? {};
    const { when, periodMs } = describeSchedule(spec);
    return {
        name: o.metadata.name,
        namespace: o.metadata.namespace ?? '',
        app: spec.applicationRef ?? '',
        vault: spec.appVaultRef ?? '',
        // Protect treats a schedule with no `enabled` as enabled.
        enabled: spec.enabled !== false,
        granularity: spec.granularity ?? '',
        when,
        keepSnapshots: Number(spec.snapshotRetention ?? 0),
        keepBackups: Number(spec.backupRetention ?? 0),
        periodMs,
        state: o.status?.state ?? '',
        error: o.status?.error ?? '',
        last: time(o.status?.lastScheduleTime),
        object: o,
    };
}

function vault(o: AppVault, points: PointView[]): VaultView {
    const spec = o.spec ?? {};
    const cfg = spec.providerConfig ?? {};
    const bucket = cfg.s3?.bucketName ?? cfg.azure?.bucketName ?? cfg.gcp?.bucketName ?? '';
    const endpoint = cfg.s3?.endpoint ?? cfg.azure?.endpoint ?? (cfg.gcp?.projectID ? `project ${cfg.gcp.projectID}` : '');
    const secrets = new Set<string>();
    for (const ref of Object.values(spec.providerCredentials ?? {})) if (ref?.valueFromSecret?.name) secrets.add(ref.valueFromSecret.name);
    const state = o.status?.state ?? '';
    return {
        name: o.metadata.name,
        namespace: o.metadata.namespace ?? '',
        provider: spec.providerType ?? '',
        bucket,
        endpoint,
        state: state || 'Pending',
        tone: o.status?.error ? 'error' : stateTone(state || 'Pending'),
        error: o.status?.error ?? '',
        secrets: [...secrets],
        points: points.filter((p) => p.vault === o.metadata.name).length,
        object: o,
    };
}

function restore(kind: RestoreKind, o: RestoreObject): RestoreView {
    const st = o.status ?? {};
    const inPlace = kind.includes('Inplace');
    const source = st.sourceSnapshot ?? st.sourceBackup;
    const map = o.spec?.namespaceMapping ?? [];
    return {
        kind,
        name: o.metadata.name,
        namespace: o.metadata.namespace ?? '',
        inPlace,
        from: source?.name ? `${source.namespace ? `${source.namespace}/` : ''}${source.name}` : (o.spec?.appArchivePath ?? '').split('/').slice(-1)[0] ?? '',
        to: inPlace ? (o.metadata.namespace ?? '') : map.map((m) => m.destination).join(', ') || (o.metadata.namespace ?? ''),
        state: st.state || 'Pending',
        tone: stateTone(st.state || 'Pending'),
        error: st.error ?? '',
        at: time(st.completionTimestamp) || time(o.metadata.creationTimestamp),
        object: o,
    };
}

function age(ms: number): string {
    if (!Number.isFinite(ms)) return 'never';
    const h = ms / 3_600_000;
    if (h < 1) return `${Math.max(1, Math.round(ms / 60_000))} minutes`;
    if (h < 48) return `${Math.round(h)} hours`;
    return `${Math.round(h / 24)} days`;
}

/**
 * Puts Protect's objects together with the namespaces that hold Trident
 * volumes. `workloads` comes from Trident's own inventory, so a namespace
 * counts only when it has a volume Trident provisioned.
 */
export function protectView(lists: ProtectLists, workloads: Workload[], now = Date.now()): ProtectView {
    const points = [...lists.snapshots.map((o) => point('Snapshot', o)), ...lists.backups.map((o) => point('Backup', o))].sort((a, b) => b.at - a.at);
    const schedules = lists.schedules.map(schedule);
    const byNs = new Map(workloads.map((w) => [w.namespace, w]));

    const apps: AppView[] = lists.apps.map((o) => {
        const ns = o.metadata.namespace ?? '';
        const namespaces = (o.spec?.includedNamespaces ?? []).map((n) => n.namespace).filter(Boolean);
        const mine = points.filter((p) => p.namespace === ns && p.app === o.metadata.name);
        const done = mine.filter((p) => p.done);
        const lastSnapshot = done.find((p) => p.kind === 'Snapshot') ?? null;
        const lastBackup = done.find((p) => p.kind === 'Backup') ?? null;
        const newest = done[0];
        const exposureMs = newest ? Math.max(0, now - newest.at) : Infinity;
        const sched = schedules.filter((s) => s.namespace === ns && s.app === o.metadata.name);
        const active = sched.filter((s) => s.enabled);
        const lastFailed = mine.length > 0 && FAILED.test(mine[0]?.state ?? '');
        const shortest = Math.min(...active.map((s) => s.periodMs), Infinity);
        const late = Number.isFinite(shortest) && exposureMs > shortest * 2.5;

        let level: AppView['level'];
        let tone: Tone;
        let sentence: string;
        if (lastFailed || active.some((s) => s.error)) {
            level = 'failing';
            tone = 'error';
            sentence = `The last ${mine[0]?.kind.toLowerCase() ?? 'run'} failed${mine[0]?.error ? `: ${mine[0].error}` : '.'}`;
        } else if (lastBackup && active.length) {
            level = 'protected';
            tone = late ? 'warn' : 'ok';
            sentence = late ? `Backed up on a schedule, but the newest recovery point is ${age(exposureMs)} old.` : `Backed up on a schedule. The newest recovery point is ${age(exposureMs)} old.`;
        } else if (done.length) {
            level = 'snapshots-only';
            tone = 'warn';
            sentence = !lastBackup
                ? 'Snapshots only. A snapshot lives on the same storage as the data, so it does not survive losing that storage. Add a backup.'
                : 'Backed up, but by hand: nothing makes a new recovery point unless someone does. Add a schedule.';
        } else {
            level = 'unprotected';
            tone = 'warn';
            sentence = active.length ? 'A schedule exists, but it has not made a recovery point yet.' : 'Defined, but nothing has been snapshotted or backed up.';
        }
        let volumes = 0;
        let bytes = 0;
        for (const n of namespaces) {
            const w = byNs.get(n);
            if (w) {
                volumes += w.volumes;
                bytes += w.bytes;
            }
        }
        return {
            name: o.metadata.name,
            namespace: ns,
            namespaces,
            reported: o.status?.protectionState ?? '',
            level,
            tone,
            sentence,
            points: mine,
            lastSnapshot,
            lastBackup,
            exposureMs,
            schedules: sched,
            volumes,
            bytes,
            running: mine.filter((p) => !p.done && p.tone === 'info').length,
            object: o,
        };
    });

    const coveredNs = new Set(apps.flatMap((a) => a.namespaces));
    const unprotected = workloads.filter((w) => !coveredNs.has(w.namespace)).sort((a, b) => b.bytes - a.bytes || a.namespace.localeCompare(b.namespace));
    const vaults = lists.vaults.map((o) => vault(o, points));
    const restores = lists.restores.map((r) => restore(r.kind, r.item)).sort((a, b) => b.at - a.at);

    const pod = lists.controllerPods[0];
    const controllerReady = lists.controllerPods.some((p) => (p.status?.containerStatuses ?? []).length > 0 && (p.status?.containerStatuses ?? []).every((c) => c.ready));
    const tridentClasses = lists.snapshotClasses.filter((c) => c.driver === 'csi.trident.netapp.io');
    const snapshotClass = tridentClasses[0]?.metadata.name ?? '';

    const steps: Step[] = [
        {
            id: 'controller',
            done: controllerReady,
            title: 'Trident Protect is running',
            detail: controllerReady ? `Its controller is ready in ${pod?.metadata.namespace ?? 'its namespace'}.` : 'Its controller pod is not ready, so nothing will be snapshotted or backed up.',
        },
        {
            id: 'snapshot-class',
            done: tridentClasses.length > 0,
            title: 'Trident volumes can be snapshotted',
            detail: tridentClasses.length ? `VolumeSnapshotClass ${snapshotClass} uses Trident’s driver.` : 'No VolumeSnapshotClass uses csi.trident.netapp.io. Protect needs one to snapshot a volume.',
        },
        {
            id: 'vault',
            done: vaults.some((v) => v.tone === 'ok'),
            title: 'A vault to keep backups in',
            detail: vaults.length ? (vaults.some((v) => v.tone === 'ok') ? `${vaults.length} AppVault${vaults.length === 1 ? '' : 's'}.` : 'No AppVault is available yet. Check its credentials and endpoint.') : 'An AppVault is an object-store bucket. Backups go there, and so does every snapshot’s metadata.',
        },
        {
            id: 'application',
            done: apps.length > 0,
            title: 'Something to protect',
            detail: apps.length ? `${apps.length} application${apps.length === 1 ? '' : 's'} defined.` : 'An Application names the namespaces to protect, and is what snapshots and backups are taken of.',
        },
        {
            id: 'schedule',
            done: schedules.some((s) => s.enabled),
            title: 'Recovery points on a schedule',
            detail: schedules.some((s) => s.enabled) ? `${schedules.filter((s) => s.enabled).length} schedule${schedules.filter((s) => s.enabled).length === 1 ? '' : 's'} running.` : 'Without a schedule, a recovery point is only made when someone remembers to.',
        },
    ];

    return {
        installed: lists.served,
        namespace: pod?.metadata.namespace ?? lists.vaults[0]?.metadata.namespace ?? 'trident-protect',
        version: pod?.metadata.labels?.['app.kubernetes.io/version'] ?? '',
        controllerReady,
        apps: apps.sort((a, b) => toneRank(a.tone) - toneRank(b.tone) || a.name.localeCompare(b.name)),
        vaults,
        schedules,
        points,
        restores,
        mirrors: lists.mirrors,
        workloads,
        unprotected,
        covered: workloads.filter((w) => coveredNs.has(w.namespace)).length,
        steps,
        snapshotClass,
    };
}

function toneRank(t: Tone): number {
    return { error: 0, warn: 1, info: 2, ok: 3, '': 4 }[t];
}

/** Namespaces that hold Trident volumes, from Trident's own volume list. */
export function workloadsOf(volumes: { claim: { namespace: string } | null; bytes: number }[]): Workload[] {
    const map = new Map<string, Workload>();
    for (const v of volumes) {
        if (!v.claim) continue;
        const w = map.get(v.claim.namespace) ?? { namespace: v.claim.namespace, volumes: 0, bytes: 0 };
        w.volumes++;
        w.bytes += v.bytes;
        map.set(v.claim.namespace, w);
    }
    return [...map.values()];
}

// ----- what the forms make ------------------------------------------------------
//
// Each returns the object exactly as it will be shown to the user and sent to
// the API. Nothing here writes a Secret: a plugin cannot, so the vault form
// names one the user creates themselves.

export type Provider = 'GenericS3' | 'OntapS3' | 'StorageGridS3' | 'AWS' | 'Azure' | 'GCP';

export interface VaultForm {
    name: string;
    namespace: string;
    provider: Provider;
    bucket: string;
    endpoint: string;
    /** Azure only. */
    account: string;
    /** GCP only. */
    project: string;
    secure: boolean;
    skipCertValidation: boolean;
    secret: string;
}

/** The keys a provider's credentials are read from, in the Secret the user makes. */
export function secretKeys(provider: Provider): { field: string; key: string }[] {
    if (provider === 'Azure') return [{ field: 'accountKey', key: 'accountKey' }];
    if (provider === 'GCP') return [{ field: 'credentials', key: 'credentials' }];
    return [
        { field: 'accessKeyID', key: 'accessKeyID' },
        { field: 'secretAccessKey', key: 'secretAccessKey' },
    ];
}

/** The command that makes the Secret a vault reads, with placeholders for the values. */
export function secretCommand(form: VaultForm): string {
    const keys = secretKeys(form.provider);
    const values = keys.map((k) => (k.key === 'credentials' ? `--from-file=${k.key}=./service-account.json` : `--from-literal=${k.key}=<${k.key}>`));
    return `kubectl create secret generic ${form.secret || '<secret>'} -n ${form.namespace} ${values.join(' ')}`;
}

export function vaultObject(form: VaultForm): object {
    const credentials: Record<string, unknown> = {};
    for (const k of secretKeys(form.provider)) credentials[k.field] = { valueFromSecret: { name: form.secret, key: k.key } };
    let providerConfig: object;
    if (form.provider === 'Azure') providerConfig = { azure: { accountName: form.account, bucketName: form.bucket, endpoint: form.endpoint || 'core.windows.net' } };
    else if (form.provider === 'GCP') providerConfig = { gcp: { bucketName: form.bucket, projectID: form.project } };
    else
        providerConfig = {
            s3: {
                bucketName: form.bucket,
                endpoint: form.endpoint,
                ...(form.secure ? {} : { secure: 'false' }),
                ...(form.skipCertValidation ? { skipCertValidation: 'true' } : {}),
            },
        };
    return {
        apiVersion: PROTECT_API,
        kind: 'AppVault',
        metadata: { name: form.name, namespace: form.namespace },
        spec: { providerType: form.provider, providerConfig, providerCredentials: credentials },
    };
}

/** An Application covering one namespace, kept in that namespace. */
export function applicationObject(name: string, namespace: string): object {
    return {
        apiVersion: PROTECT_API,
        kind: 'Application',
        metadata: { name, namespace },
        spec: { includedNamespaces: [{ namespace }] },
    };
}

export function snapshotObject(app: { name: string; namespace: string }, vaultName: string): object {
    return {
        apiVersion: PROTECT_API,
        kind: 'Snapshot',
        metadata: { generateName: `${app.name}-snapshot-`, namespace: app.namespace },
        spec: { applicationRef: app.name, appVaultRef: vaultName, reclaimPolicy: 'Delete' },
    };
}

export function backupObject(app: { name: string; namespace: string }, vaultName: string, dataMover: 'Kopia' | 'Restic'): object {
    return {
        apiVersion: PROTECT_API,
        kind: 'Backup',
        metadata: { generateName: `${app.name}-backup-`, namespace: app.namespace },
        spec: { applicationRef: app.name, appVaultRef: vaultName, dataMover, reclaimPolicy: 'Retain' },
    };
}

export interface ScheduleForm {
    granularity: 'Hourly' | 'Daily' | 'Weekly' | 'Monthly';
    minute: number;
    hour: number;
    dayOfWeek: number;
    dayOfMonth: number;
    keepSnapshots: number;
    keepBackups: number;
    dataMover: 'Kopia' | 'Restic';
    runNow: boolean;
}

export function scheduleObject(app: { name: string; namespace: string }, vaultName: string, f: ScheduleForm): object {
    const spec: Record<string, unknown> = {
        applicationRef: app.name,
        appVaultRef: vaultName,
        enabled: true,
        granularity: f.granularity,
        minute: String(f.minute),
        snapshotRetention: String(f.keepSnapshots),
        backupRetention: String(f.keepBackups),
        dataMover: f.dataMover,
    };
    if (f.granularity !== 'Hourly') spec.hour = String(f.hour);
    if (f.granularity === 'Weekly') spec.dayOfWeek = String(f.dayOfWeek);
    if (f.granularity === 'Monthly') spec.dayOfMonth = String(f.dayOfMonth);
    if (f.runNow) spec.runImmediately = true;
    return {
        apiVersion: PROTECT_API,
        kind: 'Schedule',
        metadata: { name: `${app.name}-${f.granularity.toLowerCase()}`, namespace: app.namespace },
        spec,
    };
}

/**
 * A restore from a recovery point: in place, over the application as it is
 * now, or into a namespace of its own. The CR is made in the namespace it
 * restores into, which is where Protect looks for it.
 */
export function restoreObject(p: PointView, target: { inPlace: boolean; namespace: string }): { kind: RestoreKind; object: object } {
    const fromBackup = p.kind === 'Backup';
    const kind: RestoreKind = target.inPlace ? (fromBackup ? 'BackupInplaceRestore' : 'SnapshotInplaceRestore') : fromBackup ? 'BackupRestore' : 'SnapshotRestore';
    const spec: Record<string, unknown> = { appVaultRef: p.vault, appArchivePath: p.archivePath };
    if (!target.inPlace) spec.namespaceMapping = [{ source: p.namespace, destination: target.namespace }];
    return {
        kind,
        object: {
            apiVersion: PROTECT_API,
            kind,
            metadata: { generateName: `${p.app}-restore-`, namespace: target.inPlace ? p.namespace : target.namespace },
            spec,
        },
    };
}

/** The app kind for a restore kind, for `create`. */
export const RESTORE_KINDS: Record<RestoreKind, string> = {
    SnapshotRestore: P_SNAPSHOT_RESTORES,
    BackupRestore: P_BACKUP_RESTORES,
    SnapshotInplaceRestore: P_SNAPSHOT_INPLACE,
    BackupInplaceRestore: P_BACKUP_INPLACE,
};

/** A Kubernetes name: lowercase letters, digits and dashes, at most 63, starting and ending with a letter or digit. */
export function validName(name: string): boolean {
    return /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(name);
}
