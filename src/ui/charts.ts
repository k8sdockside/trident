// The charts: time series, a treemap and a flow.
//
// Each is SVG drawn to the width it is given and redrawn when that changes,
// so text is never stretched by a viewBox. The rules they keep:
//
//  * the y axis starts at zero -- these are sizes and rates;
//  * colour follows the entity (a backend keeps its colour on every chart),
//    and the series name and value are always written beside it, because
//    the light theme's lighter hues fall under 3:1 against the page;
//  * every chart has a hover layer, and it works from the keyboard too.

import type { FlowLayout } from '../model/flows.js';
import { treemap, type Tile } from '../model/treemap.js';
import { compact, size } from '../model/units.js';
import { el, replace, svgEl } from './dom.js';
import { clickable, swatch } from './parts.js';

// ----- formatting ---------------------------------------------------------

export function formatter(unit: string): (n: number) => string {
    switch (unit) {
        case 'bytes':
            return size;
        case 'bytes/s':
            return (n) => `${size(n)}/s`;
        case 'ops/s':
            return (n) => `${n >= 100 ? Math.round(n) : n.toFixed(n >= 10 ? 1 : 2)}/s`;
        case 'percent':
            return (n) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;
        case 'seconds':
            return (n) => (n < 1 ? `${(n * 1000).toFixed(n < 0.01 ? 1 : 0)} ms` : `${n.toFixed(n < 10 ? 2 : 0)} s`);
        case 'count':
            return (n) => (Number.isInteger(n) ? compact(n) : n.toFixed(1));
        default:
            return (n) => (Math.abs(n) >= 1000 ? compact(Math.round(n)) : String(Math.round(n * 100) / 100));
    }
}

/** A "nice" axis maximum and step: 0, 250, 500, 750, 1000 rather than 0, 237, 474 … */
export function niceScale(max: number, ticks = 4, unit = ''): { max: number; step: number } {
    if (!(max > 0)) return { max: 1, step: 0.25 };
    if (unit === 'bytes' || unit === 'bytes/s') {
        // Binary steps read better for sizes: 256 GiB, 512 GiB, 768 GiB.
        const exp = Math.floor(Math.log(max) / Math.log(1024));
        const base = 1024 ** Math.max(0, exp);
        const raw = max / base / ticks;
        const nice = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024].find((n) => n >= raw) ?? raw;
        const step = nice * base;
        return { max: step * Math.ceil(max / step), step };
    }
    const raw = max / ticks;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const norm = raw / mag;
    const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    const step = nice * mag;
    return { max: step * Math.ceil(max / step), step };
}

function timeLabel(t: number, span: number): string {
    const d = new Date(t);
    if (span <= 2 * 86_400_000) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (span <= 120 * 86_400_000) return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

function fullTime(t: number, span: number): string {
    const d = new Date(t);
    return span <= 2 * 86_400_000 ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Draws `draw(width)` into `host`, and again whenever the host's width
 * changes. happy-dom and an unlaid-out frame report 0; 640 stands in.
 */
export function responsive(host: HTMLElement, draw: (width: number) => Node): HTMLElement {
    let last = -1;
    const paint = () => {
        const width = Math.round(host.clientWidth) || 640;
        if (width === last) return;
        last = width;
        replace(host, draw(width));
    };
    paint();
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => paint()).observe(host);
    else setTimeout(paint, 0);
    return host;
}

// ----- time series ----------------------------------------------------------

export interface Series {
    name: string;
    color: number;
    /** One per time; null is a gap -- a sample that could not be computed, which is not zero. */
    values: (number | null)[];
}

export interface TimeChartOptions {
    times: number[];
    series: Series[];
    unit: string;
    stacked?: boolean;
    height?: number;
    /** What the tooltip calls the sum, when stacked. */
    totalLabel?: string;
    empty?: string;
}

const PAD = { top: 12, right: 14, bottom: 26, left: 58 };

export function timeChart(opts: TimeChartOptions): HTMLElement {
    const host = el('div', { class: 'tchart' });
    const height = opts.height ?? 220;
    const fmt = formatter(opts.unit);
    const n = opts.times.length;
    if (n < 2 || opts.series.length === 0) {
        host.append(el('div', { class: 'chart-empty' }, opts.empty ?? 'Nothing to draw yet.'));
        return host;
    }

    // Stack: each series' top edge is the sum of those before it.
    const tops: (number | null)[][] = [];
    const bottoms: (number | null)[][] = [];
    const running = new Array<number>(n).fill(0);
    for (const s of opts.series) {
        if (opts.stacked) {
            bottoms.push([...running]);
            const top = s.values.map((v, i) => (running[i] = (running[i] ?? 0) + (v ?? 0)));
            tops.push(top);
        } else {
            bottoms.push(new Array(n).fill(0));
            tops.push(s.values);
        }
    }
    const peak = Math.max(0, ...tops.flat().filter((v): v is number => v !== null));
    const scale = niceScale(peak * 1.05, 4, opts.unit);
    const t0 = opts.times[0] ?? 0;
    const t1 = opts.times[n - 1] ?? 1;
    const span = Math.max(1, t1 - t0);

    const legend = opts.series.length > 1 ? el('ul', { class: 'chart-legend' }, ...opts.series.map((s) => el('li', {}, swatch(s.color), el('span', {}, s.name), el('strong', { class: 'legend-last' }, fmt(lastValue(s.values) ?? 0))))) : null;

    const plot = el('div', { class: 'tchart-plot' });
    plot.style.height = `${height}px`;
    host.append(plot);
    if (legend) host.append(legend);

    responsive(plot, (width) => {
        const W = width;
        const H = height;
        const iw = Math.max(10, W - PAD.left - PAD.right);
        const ih = H - PAD.top - PAD.bottom;
        const x = (t: number) => PAD.left + ((t - t0) / span) * iw;
        const y = (v: number) => PAD.top + ih - (v / scale.max) * ih;
        const root = svgEl('svg', { width: W, height: H, class: 'tchart-svg', role: 'img', 'aria-label': opts.series.map((s) => `${s.name} ${fmt(lastValue(s.values) ?? 0)}`).join(', ') });

        // Grid and y labels, recessive.
        for (let v = 0; v <= scale.max + scale.step / 2; v += scale.step) {
            root.append(svgEl('line', { x1: PAD.left, x2: W - PAD.right, y1: y(v), y2: y(v), class: v === 0 ? 'axis' : 'grid' }));
            root.append(svgEl('text', { x: PAD.left - 8, y: y(v) + 3.5, class: 'tick', 'text-anchor': 'end' }, fmt(v)));
        }
        const xticks = Math.max(2, Math.min(6, Math.floor(iw / 110)));
        for (let i = 0; i <= xticks; i++) {
            const t = t0 + (span * i) / xticks;
            root.append(svgEl('text', { x: x(t), y: H - 7, class: 'tick', 'text-anchor': i === 0 ? 'start' : i === xticks ? 'end' : 'middle' }, timeLabel(t, span)));
        }

        // Series: an area (stacked) or a 2px line with a faint wash (lines).
        opts.series.forEach((s, si) => {
            const top = tops[si] ?? [];
            const bottom = bottoms[si] ?? [];
            for (const run of runs(top)) {
                const line = run.map((i) => `${x(opts.times[i] ?? 0).toFixed(1)},${y(top[i] ?? 0).toFixed(1)}`);
                const base = [...run].reverse().map((i) => `${x(opts.times[i] ?? 0).toFixed(1)},${y(bottom[i] ?? 0).toFixed(1)}`);
                root.append(svgEl('path', { d: `M${line.join('L')}L${base.join('L')}Z`, class: `area c-${s.color}${opts.stacked ? ' stacked' : ''}` }));
                root.append(svgEl('path', { d: `M${line.join('L')}`, class: `line c-${s.color}`, fill: 'none' }));
            }
        });

        // The hover layer: a crosshair, a dot per series, and a readout.
        const cross = svgEl('line', { y1: PAD.top, y2: PAD.top + ih, class: 'cross', visibility: 'hidden' });
        root.append(cross);
        const marks = opts.series.map((s) => {
            const m = svgEl('circle', { r: 4.5, class: `mark c-${s.color}`, visibility: 'hidden' });
            root.append(m);
            return m;
        });
        const tip = el('div', { class: 'tip', hidden: true });
        const hit = svgEl('rect', { x: PAD.left, y: PAD.top, width: iw, height: ih, class: 'hit', tabindex: 0, 'aria-label': 'Chart: hover or use the arrow keys to read values' });
        root.append(hit);

        let index = n - 1;
        const show = (i: number) => {
            index = Math.max(0, Math.min(n - 1, i));
            const t = opts.times[index] ?? 0;
            const cx = x(t);
            cross.setAttribute('x1', String(cx));
            cross.setAttribute('x2', String(cx));
            cross.setAttribute('visibility', 'visible');
            let total = 0;
            const rows: Node[] = [];
            opts.series.forEach((s, si) => {
                const v = s.values[index];
                const top = tops[si]?.[index];
                const m = marks[si];
                if (m && top !== null && top !== undefined && v !== null && v !== undefined) {
                    m.setAttribute('cx', String(cx));
                    m.setAttribute('cy', String(y(top)));
                    m.setAttribute('visibility', 'visible');
                } else m?.setAttribute('visibility', 'hidden');
                total += v ?? 0;
                rows.push(el('div', { class: 'tip-row' }, swatch(s.color), el('span', { class: 'tip-name' }, s.name), el('strong', {}, v === null || v === undefined ? 'no data' : fmt(v))));
            });
            rows.reverse(); // top of the stack first, as it is drawn
            replace(
                tip,
                el('div', { class: 'tip-time' }, fullTime(t, span)),
                ...rows,
                opts.stacked && opts.series.length > 1 ? el('div', { class: 'tip-row tip-total' }, el('span', { class: 'tip-name' }, opts.totalLabel ?? 'Total'), el('strong', {}, fmt(total))) : null,
            );
            tip.hidden = false;
            const left = cx + 14;
            tip.style.left = `${left + 190 > W ? cx - 14 - 190 : left}px`;
            tip.style.top = `${PAD.top}px`;
        };
        const hide = () => {
            tip.hidden = true;
            cross.setAttribute('visibility', 'hidden');
            for (const m of marks) m.setAttribute('visibility', 'hidden');
        };
        hit.addEventListener('mousemove', (event) => {
            const box = (hit as SVGGraphicsElement).getBoundingClientRect?.();
            const px = (event as MouseEvent).clientX - (box?.left ?? 0);
            const t = t0 + (px / iw) * span;
            show(nearest(opts.times, t));
        });
        hit.addEventListener('mouseleave', hide);
        hit.addEventListener('focus', () => show(index));
        hit.addEventListener('blur', hide);
        hit.addEventListener('keydown', (event) => {
            const key = (event as KeyboardEvent).key;
            if (key === 'ArrowLeft' || key === 'ArrowRight') {
                event.preventDefault();
                show(index + (key === 'ArrowLeft' ? -1 : 1) * Math.max(1, Math.round(n / 48)));
            }
        });

        return el('div', { class: 'tchart-frame' }, root, tip);
    });
    return host;
}

function lastValue(values: (number | null)[]): number | null {
    for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null && values[i] !== undefined) return values[i] ?? null;
    return null;
}

/** Runs of indices with a value, so a gap is drawn as a gap. */
function runs(values: (number | null)[]): number[][] {
    const out: number[][] = [];
    let current: number[] = [];
    values.forEach((v, i) => {
        if (v === null || v === undefined) {
            if (current.length) out.push(current);
            current = [];
        } else current.push(i);
    });
    if (current.length) out.push(current);
    return out.filter((r) => r.length > 0);
}

function nearest(times: number[], t: number): number {
    let best = 0;
    let gap = Infinity;
    times.forEach((time, i) => {
        const d = Math.abs(time - t);
        if (d < gap) {
            gap = d;
            best = i;
        }
    });
    return best;
}

/**
 * A Prometheus chart from `charts()` as series on one time base. Series come
 * back with their own sample times; they are put on the union of them, with
 * a missing sample left as a gap.
 */
export function fromPrometheus(chart: K8sDockside.Chart): { times: number[]; series: Series[] } {
    const all = new Set<number>();
    for (const s of chart.series) for (const p of s.points) all.add(p.t);
    const times = [...all].sort((a, b) => a - b);
    const index = new Map(times.map((t, i) => [t, i]));
    const series = chart.series.slice(0, 8).map((s, si) => {
        const values: (number | null)[] = new Array(times.length).fill(null);
        for (const p of s.points) {
            const i = index.get(p.t);
            if (i !== undefined && Number.isFinite(p.v)) values[i] = p.v;
        }
        return { name: s.name || chart.label, color: si, values };
    });
    return { times: times.map((t) => t * 1000), series };
}

/** A tiny line for a tile: shape only, no axes. */
export function sparkline(values: number[], color: number, width = 120, height = 30): SVGElement {
    const root = svgEl('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'spark', 'aria-hidden': 'true', preserveAspectRatio: 'none' });
    if (values.length < 2) return root;
    const max = Math.max(...values, 1e-9);
    const pts = values.map((v, i) => `${((i / (values.length - 1)) * width).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`);
    root.append(svgEl('path', { d: `M0,${height}L${pts.join('L')}L${width},${height}Z`, class: `area c-${color}` }));
    root.append(svgEl('path', { d: `M${pts.join('L')}`, class: `line c-${color}`, fill: 'none' }));
    return root;
}

// ----- treemap ----------------------------------------------------------------

export interface TreeItem {
    id: string;
    label: string;
    sub: string;
    value: number;
    color: number;
    tone: string;
    tip: string;
    onPick?: () => void;
}

export function treemapChart(items: TreeItem[], height = 320): HTMLElement {
    const host = el('div', { class: 'treemap' });
    host.style.height = `${height}px`;
    return responsive(host, (width) => {
        const tiles = treemap(items, (i) => i.value, { x: 0, y: 0, w: width, h: height });
        const frame = el('div', { class: 'treemap-frame' });
        frame.style.height = `${height}px`;
        for (const tile of tiles) frame.append(tileNode(tile));
        return frame;
    });
}

function tileNode(tile: Tile<TreeItem>): HTMLElement {
    const big = tile.w > 70 && tile.h > 34;
    const node = el(
        'div',
        { class: `tile c-${tile.item.color}${tile.item.tone && tile.item.tone !== 'ok' ? ` tile-${tile.item.tone}` : ''}`, title: tile.item.tip },
        big ? el('span', { class: 'tile-label' }, tile.item.label) : null,
        big && tile.h > 50 ? el('span', { class: 'tile-sub' }, tile.item.sub) : null,
    );
    // A 2px gutter between tiles, taken from each tile's own box.
    node.style.left = `${tile.x + 1}px`;
    node.style.top = `${tile.y + 1}px`;
    node.style.width = `${Math.max(0, tile.w - 2)}px`;
    node.style.height = `${Math.max(0, tile.h - 2)}px`;
    if (tile.item.onPick) clickable(node, tile.item.onPick, tile.item.tip);
    return node;
}

// ----- flow -------------------------------------------------------------------

const COLUMN_TITLES = ['Storage classes', 'Backends', 'Namespaces'];

export function flowChart(layout: FlowLayout, fmt: (n: number) => string, onPick: (id: string) => void): HTMLElement {
    const host = el('div', { class: 'flow' });
    return responsive(host, (width) => {
        const H = layout.height + 34;
        const NODE = 14;
        const labelRoom = Math.min(190, Math.max(110, width * 0.2));
        const cols = [labelRoom, width / 2 - NODE / 2, width - labelRoom - NODE];
        const top = 28;
        const root = svgEl('svg', { width, height: H, class: 'flow-svg', role: 'img', 'aria-label': 'Storage classes to backends to namespaces' });

        COLUMN_TITLES.forEach((title, i) => {
            const x = (cols[i] ?? 0) + (i === 0 ? NODE : i === 2 ? 0 : NODE / 2);
            root.append(svgEl('text', { x, y: 14, class: 'flow-col', 'text-anchor': i === 0 ? 'end' : i === 2 ? 'start' : 'middle' }, title.toUpperCase()));
        });

        const linkGroup = svgEl('g', { class: 'flow-links' });
        root.append(linkGroup);
        const paths: { el: SVGElement; from: string; to: string; via: string }[] = [];
        const col = (id: string) => layout.nodes.find((n) => n.id === id)?.column ?? 0;
        for (const link of layout.links) {
            const a = col(link.from);
            const b = col(link.to);
            const x0 = (cols[a] ?? 0) + NODE;
            const x1 = cols[b] ?? 0;
            const mx = (x0 + x1) / 2;
            const y0 = link.sy + top;
            const y1 = link.ty + top;
            const path = svgEl('path', { d: `M${x0},${y0}C${mx},${y0} ${mx},${y1} ${x1},${y1}`, class: `flow-link c-${link.color < 0 ? 7 : link.color}`, 'stroke-width': link.w.toFixed(1), fill: 'none' });
            path.append(svgEl('title', {}, `${label(layout, link.from)} → ${label(layout, link.to)}: ${fmt(link.value)}`));
            linkGroup.append(path);
            paths.push({ el: path, from: link.from, to: link.to, via: link.via });
        }

        // Hovering a node lights the flows into and out of it and dims the rest.
        const highlight = (id: string | null) => {
            root.classList.toggle('focusing', id !== null);
            for (const p of paths) p.el.classList.toggle('lit', id !== null && (p.from === id || p.to === id));
        };

        for (const node of layout.nodes) {
            const x = cols[node.column] ?? 0;
            const y = node.y + top;
            const group = svgEl('g', { class: 'flow-node', tabindex: 0, role: 'button', 'aria-label': `${node.label}: ${fmt(node.value)}` });
            group.append(svgEl('rect', { x, y, width: NODE, height: Math.max(2, node.h), rx: 3, class: node.column === 1 ? `flow-bar c-${node.color < 0 ? 7 : node.color}` : 'flow-bar neutral' }));
            if (node.column === 1 && node.tone && node.tone !== 'ok') group.append(svgEl('circle', { cx: x - 7, cy: y + Math.min(6, node.h / 2), r: 3.5, class: `flow-alert t-${node.tone}` }));
            const tx = node.column === 0 ? x - 8 : node.column === 2 ? x + NODE + 8 : x + NODE + 8;
            const anchor = node.column === 0 ? 'end' : 'start';
            const cy = y + Math.max(2, node.h) / 2;
            const showValue = node.h >= 22;
            group.append(svgEl('text', { x: tx, y: showValue ? cy - 2 : cy + 4, class: 'flow-label', 'text-anchor': anchor }, truncate(node.label, 26)));
            if (showValue) group.append(svgEl('text', { x: tx, y: cy + 12, class: 'flow-value', 'text-anchor': anchor }, fmt(node.value)));
            group.addEventListener('mouseenter', () => highlight(node.id));
            group.addEventListener('mouseleave', () => highlight(null));
            group.addEventListener('focus', () => highlight(node.id));
            group.addEventListener('blur', () => highlight(null));
            group.addEventListener('click', () => onPick(node.id));
            group.addEventListener('keydown', (e) => {
                if ((e as KeyboardEvent).key === 'Enter') onPick(node.id);
            });
            root.append(group);
        }
        return root;
    });
}

function label(layout: FlowLayout, id: string): string {
    return layout.nodes.find((n) => n.id === id)?.label ?? id;
}

function truncate(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
