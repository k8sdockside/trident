// Everything that needs a person, worst first.
//
// The order is the point. A dashboard with forty yellow rows and the one red
// row somewhere in the middle is a dashboard nobody reads; here a backend
// Trident cannot reach outranks a suspended one, which outranks a node with
// a stale publication.

import type { Inventory } from './inventory.js';
import { BACKEND_CONFIGS, BACKENDS, NODES, ORCHESTRATORS, PVCS, VOLUMES } from './trident.js';
import type { Tone } from './units.js';

export interface Issue {
    tone: Tone;
    title: string;
    detail: string;
    ref: K8sDockside.ObjectRef | null;
}

const RANK: Record<string, number> = { error: 0, warn: 1, info: 2, ok: 3, '': 4 };

export function issues(inv: Inventory): Issue[] {
    const out: Issue[] = [];
    const orc = inv.orchestrator;

    if (orc && orc.tone !== 'ok') {
        out.push({
            tone: orc.tone,
            title: /^(installed|running)$/i.test(orc.status) ? 'Not every Trident pod is ready' : `Trident is ${orc.status.toLowerCase()}`,
            detail: orc.message || `${orc.controllerReady} of ${orc.controllerTotal} controller pods ready, ${orc.nodeReady} of ${orc.nodeTotal} node pods ready.`,
            ref: { kind: ORCHESTRATORS, namespace: '', name: orc.name },
        });
    }
    if (orc && orc.controllerTotal > 0 && orc.controllerReady === 0) {
        out.push({
            tone: 'error',
            title: 'The Trident controller is not ready',
            detail: 'No volume can be created, deleted, resized or attached until it is.',
            ref: null,
        });
    }

    for (const b of inv.backends) {
        if (b.tone === 'ok') continue;
        const ref = b.tbc
            ? { kind: BACKEND_CONFIGS, namespace: b.tbc.metadata.namespace ?? '', name: b.tbc.metadata.name }
            : b.tbe
              ? { kind: BACKENDS, namespace: b.tbe.metadata.namespace ?? '', name: b.tbe.metadata.name }
              : null;
        const title = b.suspended ? `Backend ${b.name} is suspended` : b.tbe ? `Backend ${b.name} is ${b.state}` : `Backend config ${b.name} has no backend`;
        out.push({ tone: b.tone, title, detail: b.sentence, ref });
    }

    for (const v of inv.volumes) {
        if (v.tone === 'ok') continue;
        const why = v.orphaned
            ? 'Trident no longer finds it on the storage: it is orphaned.'
            : !v.backendKey
              ? 'The backend it was on is gone, so nothing can manage it.'
              : `Trident reports it ${v.state}.`;
        out.push({
            tone: v.tone,
            title: `Volume ${v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name}`,
            detail: why,
            ref: { kind: VOLUMES, namespace: inv.orchestrator?.namespace ?? '', name: v.name },
        });
    }

    for (const claim of inv.pendingClaims) {
        out.push({
            tone: 'warn',
            title: `Claim ${claim.metadata.namespace}/${claim.metadata.name} is pending`,
            detail: `Waiting on ${claim.spec?.storageClassName}. Usually no backend matches the class, or the backend refused the size.`,
            ref: { kind: PVCS, namespace: claim.metadata.namespace ?? '', name: claim.metadata.name },
        });
    }

    for (const n of inv.nodes) {
        if (n.pod && !n.podReady) {
            out.push({
                tone: 'error',
                title: `The Trident node pod on ${n.name} is not ready`,
                detail: `${n.volumes.length} volume(s) are published there; nothing new can mount on it.`,
                ref: { kind: 'pods', namespace: n.pod.metadata.namespace ?? '', name: n.pod.metadata.name },
            });
        }
        if (n.publicationState === 'dirty' || n.publicationState === 'cleanable') {
            out.push({
                tone: n.publicationState === 'dirty' ? 'warn' : 'info',
                title: `Node ${n.name} publications are ${n.publicationState}`,
                detail:
                    n.publicationState === 'dirty'
                        ? 'Trident force-detached volumes from it. No new volume is published there until it is marked clean.'
                        : 'The node is back; Trident will clean up its stale attachments and then trust it again.',
                ref: { kind: NODES, namespace: inv.orchestrator?.namespace ?? '', name: n.name },
            });
        }
    }

    return out.sort((a, b) => (RANK[a.tone] ?? 9) - (RANK[b.tone] ?? 9) || a.title.localeCompare(b.title));
}
