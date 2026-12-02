// The things every page in this plugin does the same way.
//
//  1. `start` wraps the page in one try/catch, so a failure is a sentence on
//     the page rather than a blank frame -- the frame is sandboxed, and
//     nobody can open its console.
//  2. `loadLists` reads everything Trident writes in one go. Every list is
//     optional: an older Trident has no TridentVolumePublication, a cluster
//     without mirroring has no TridentMirrorRelationship kind at all, and a
//     page should draw what it has rather than die on what it lacks.
//  3. Nothing subscribes to the theme: the SDK writes the app's tokens onto
//     :root and rewrites them on a switch, and every colour here is a token.

import { emptyLists, type Lists } from '../model/inventory.js';
import {
    BACKEND_CONFIGS,
    BACKENDS,
    MIRRORS,
    NODES,
    ORCHESTRATORS,
    PODS,
    PUBLICATIONS,
    PVCS,
    PVS,
    SNAPSHOTS,
    STORAGE_CLASSES,
    VERSIONS,
    VOLUMES,
} from '../model/trident.js';
import { el, replace } from './dom.js';

/** Shows a failure where the user is looking, as a sentence. */
export function fail(host: HTMLElement, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    replace(host, el('div', { class: 'failure' }, el('strong', {}, 'That did not work. '), el('span', {}, message)));
}

export function start(hostId: string, body: (ctx: K8sDockside.Context) => Promise<void>): void {
    const run = async () => {
        const host = document.getElementById(hostId);
        try {
            const ctx = await k8sdockside.ready();
            await body(ctx);
        } catch (err) {
            if (host) fail(host, err);
        }
    };
    void run();
}

/** Runs `body` now and every `ms` after it; hands anything it throws to `onError`. */
export function every(ms: number, body: () => Promise<void>, onError: (err: unknown) => void): () => void {
    let stopped = false;
    let busy = false;
    const tick = async () => {
        if (stopped || busy) return;
        busy = true;
        try {
            await body();
        } catch (err) {
            onError(err);
        } finally {
            busy = false;
        }
    };
    void tick();
    const timer = setInterval(() => void tick(), ms);
    return () => {
        stopped = true;
        clearInterval(timer);
    };
}

/** A list of a kind the cluster may not serve: empty rather than a failure. */
export async function maybeList<T extends K8sDockside.KubeObject = K8sDockside.KubeObject>(query: K8sDockside.ListQuery): Promise<T[]> {
    try {
        return await k8sdockside.list<T>(query);
    } catch {
        return [];
    }
}

/** What follows the # in a focused page's address, as the app writes it. */
export function focused(): { namespace: string; name: string } {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    return { namespace: params.get('namespace') ?? '', name: params.get('name') ?? '' };
}

/**
 * Trident's pods, by the labels its installer stamps on: the controller
 * Deployment, the node DaemonSet, and the operator. Asked by selector so the
 * page never lists every pod in a big cluster.
 */
export const CONTROLLER_SELECTOR = 'app=controller.csi.trident.netapp.io';
export const NODE_SELECTOR = 'app=node.csi.trident.netapp.io';
export const OPERATOR_SELECTOR = 'app=operator.trident.netapp.io';

export type Want = keyof Lists;

/** Reads the lists a page needs -- all of them when `want` is left out. */
export async function loadLists(want?: Want[]): Promise<Lists> {
    const lists = emptyLists();
    const all = !want;
    const has = (key: Want) => all || want.includes(key);
    const jobs: Promise<void>[] = [];
    const add = <K extends Want>(key: K, query: K8sDockside.ListQuery) => {
        if (!has(key)) return;
        jobs.push(
            maybeList(query).then((items) => {
                lists[key] = items as unknown as Lists[K];
            }),
        );
    };
    add('orchestrators', { kind: ORCHESTRATORS });
    add('configs', { kind: BACKEND_CONFIGS });
    add('backends', { kind: BACKENDS });
    add('volumes', { kind: VOLUMES });
    add('publications', { kind: PUBLICATIONS });
    add('nodes', { kind: NODES });
    add('snapshots', { kind: SNAPSHOTS });
    add('versions', { kind: VERSIONS });
    add('mirrors', { kind: MIRRORS });
    add('pvs', { kind: PVS });
    add('claims', { kind: PVCS });
    add('classes', { kind: STORAGE_CLASSES });
    add('controllerPods', { kind: PODS, selector: CONTROLLER_SELECTOR });
    add('nodePods', { kind: PODS, selector: NODE_SELECTOR });
    add('operatorPods', { kind: PODS, selector: OPERATOR_SELECTOR });
    await Promise.all(jobs);
    return lists;
}

/** How long ago a timestamp was, in the app's shorthand. */
export function since(timestamp: string | undefined, now = Date.now()): string {
    if (!timestamp) return '—';
    const then = Date.parse(timestamp);
    if (Number.isNaN(then)) return '—';
    const seconds = Math.max(0, Math.round((now - then) / 1000));
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 48) return `${hours}h`;
    return `${Math.floor(hours / 24)}d`;
}

/** Remembers a small choice -- a range, a sort -- per plugin and cluster, when the app can. */
export async function remembered<T extends string>(key: string, fallback: T): Promise<T> {
    try {
        const value = await k8sdockside.storage?.get(key);
        return typeof value === 'string' && value ? (value as T) : fallback;
    } catch {
        return fallback;
    }
}

export function remember(key: string, value: string): void {
    try {
        void k8sdockside.storage?.set(key, value);
    } catch {
        /* an older app has no storage; the choice simply is not kept */
    }
}
