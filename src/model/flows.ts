// The topology as a flow: storage class -> backend -> namespace.
//
// It answers the question a storage admin is asked most -- "who is using this
// array, and through which class?" -- as one drawing. Laid out here, as plain
// numbers, so the layout is testable and the page only draws rectangles.

import type { Inventory } from './inventory.js';

export type Measure = 'bytes' | 'count';

export interface FlowNode {
    id: string;
    column: 0 | 1 | 2;
    label: string;
    value: number;
    /** --chart-N slot for backends; -1 for the neutral columns. */
    color: number;
    tone: string;
    y: number;
    h: number;
}

export interface FlowLink {
    from: string;
    to: string;
    value: number;
    /** The backend this flow passes through, so it can be coloured by it. */
    via: string;
    color: number;
    sy: number;
    ty: number;
    w: number;
}

export interface FlowLayout {
    nodes: FlowNode[];
    links: FlowLink[];
    height: number;
    total: number;
}

const GAP = 10;

/**
 * Lays the three columns out to `height`, each node as tall as its share.
 * Nodes are ordered by value within a column, biggest first; a column with
 * many small nodes gets a minimum height so each stays clickable and labelled.
 */
export function flows(inv: Inventory, measure: Measure, height = 420, minNode = 6): FlowLayout {
    const weight = (bytes: number) => (measure === 'bytes' ? bytes : 1);
    const left = new Map<string, number>();
    const mid = new Map<string, number>();
    const right = new Map<string, number>();
    const linkA = new Map<string, number>();
    const linkB = new Map<string, number>();
    const backendOf = new Map(inv.backends.map((b) => [b.key, b]));

    for (const v of inv.volumes) {
        const w = weight(v.bytes);
        if (w <= 0) continue;
        const sc = `sc:${v.storageClass || '(no class)'}`;
        const be = `be:${v.backendKey || '(no backend)'}`;
        const ns = `ns:${v.claim?.namespace || '(unclaimed)'}`;
        left.set(sc, (left.get(sc) ?? 0) + w);
        mid.set(be, (mid.get(be) ?? 0) + w);
        right.set(ns, (right.get(ns) ?? 0) + w);
        linkA.set(`${sc}|${be}`, (linkA.get(`${sc}|${be}`) ?? 0) + w);
        linkB.set(`${be}|${ns}`, (linkB.get(`${be}|${ns}`) ?? 0) + w);
    }
    const total = [...mid.values()].reduce((a, b) => a + b, 0);
    if (total === 0) return { nodes: [], links: [], height, total: 0 };

    const nodes: FlowNode[] = [];
    const place = (column: 0 | 1 | 2, values: Map<string, number>) => {
        const sorted = [...values.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        const usable = height - GAP * Math.max(0, sorted.length - 1);
        // Minimum heights are taken off the top first, then the rest is shared by value.
        const raw = sorted.map(([, v]) => (v / total) * usable);
        const short = raw.filter((h) => h < minNode).length;
        const spare = usable - short * minNode;
        const big = raw.filter((h) => h >= minNode).reduce((a, b) => a + b, 0);
        let y = 0;
        sorted.forEach(([id, value], i) => {
            const r = raw[i] ?? 0;
            const h = r < minNode ? minNode : big > 0 ? (r / big) * spare : minNode;
            const backend = column === 1 ? backendOf.get(id.slice(3)) : undefined;
            nodes.push({
                id,
                column,
                label: column === 1 ? (backend?.name ?? 'no backend') : id.slice(3),
                value,
                color: backend ? backend.color : -1,
                tone: backend ? backend.tone : '',
                y,
                h,
            });
            y += h + GAP;
        });
    };
    place(0, left);
    place(1, mid);
    place(2, right);

    const byId = new Map(nodes.map((n) => [n.id, n]));
    const outCursor = new Map<string, number>();
    const inCursor = new Map<string, number>();
    const links: FlowLink[] = [];
    const build = (map: Map<string, number>, viaSide: 'from' | 'to') => {
        // Ordered by the target's position so links do not cross more than they must.
        const entries = [...map.entries()].map(([key, value]) => {
            const [from = '', to = ''] = key.split('|');
            return { from, to, value };
        });
        entries.sort((a, b) => (byId.get(a.from)?.y ?? 0) - (byId.get(b.from)?.y ?? 0) || (byId.get(a.to)?.y ?? 0) - (byId.get(b.to)?.y ?? 0));
        for (const e of entries) {
            const a = byId.get(e.from);
            const b = byId.get(e.to);
            if (!a || !b) continue;
            const wa = (e.value / a.value) * a.h;
            const wb = (e.value / b.value) * b.h;
            const w = Math.min(wa, wb);
            const sy = a.y + (outCursor.get(a.id) ?? 0) + wa / 2;
            const ty = b.y + (inCursor.get(b.id) ?? 0) + wb / 2;
            outCursor.set(a.id, (outCursor.get(a.id) ?? 0) + wa);
            inCursor.set(b.id, (inCursor.get(b.id) ?? 0) + wb);
            const via = viaSide === 'to' ? b : a;
            links.push({ from: e.from, to: e.to, value: e.value, via: via.id, color: via.color, sy, ty, w: Math.max(1, w) });
        }
    };
    build(linkA, 'to');
    build(linkB, 'from');

    const tallest = Math.max(...[0, 1, 2].map((c) => nodes.filter((n) => n.column === c).reduce((m, n) => Math.max(m, n.y + n.h), 0)));
    return { nodes, links, height: Math.max(height, tallest), total };
}
