// Trident-shaped pieces more than one page draws: a backend's badge, refs to
// open things by, the attention list, and the Prometheus panel.

import type { Issue } from '../model/attention.js';
import type { BackendView, Inventory, VolumeView } from '../model/inventory.js';
import { BACKEND_CONFIGS, BACKENDS, PVCS, VOLUMES } from '../model/trident.js';
import { plural, type Tone } from '../model/units.js';
import { formatter, fromPrometheus, timeChart } from './charts.js';
import { el, replace } from './dom.js';
import type { IconName } from './icons.js';
import { card, clickable, icon, nothing, segmented } from './parts.js';
import { remember, remembered } from './page.js';

export function familyIcon(b: BackendView): IconName {
    return b.driver.family === 'Cloud' ? 'cloud' : b.driver.kind === 'block' ? 'volume' : 'backend';
}

export function badge(b: BackendView): HTMLElement {
    return el('span', { class: `badge c-${b.color}`, 'aria-hidden': 'true' }, icon(familyIcon(b)));
}

/** The object to open for a backend: its config when it has one, which is what people edit. */
export function backendRef(b: BackendView): K8sDockside.ObjectRef | null {
    if (b.tbc) return { kind: BACKEND_CONFIGS, namespace: b.tbc.metadata.namespace ?? '', name: b.tbc.metadata.name };
    if (b.tbe) return { kind: BACKENDS, namespace: b.tbe.metadata.namespace ?? '', name: b.tbe.metadata.name };
    return null;
}

/** The object to open for a volume: its claim, which is what the workload knows it by. */
export function volumeRef(v: VolumeView, inv: Inventory): K8sDockside.ObjectRef {
    if (v.claim) return { kind: PVCS, namespace: v.claim.namespace, name: v.claim.name };
    return { kind: VOLUMES, namespace: inv.orchestrator?.namespace ?? 'trident', name: v.name };
}

export function verdict(inv: Inventory, problems: Issue[]): { word: string; tone: Tone; sentence: string } {
    const errors = problems.filter((p) => p.tone === 'error').length;
    const warns = problems.filter((p) => p.tone === 'warn').length;
    const online = inv.backends.filter((b) => b.tone === 'ok' || b.tone === 'info').length;
    const base = `${plural(inv.volumes.length, 'volume')} on ${plural(inv.backends.length, 'backend')}, ${online} of them serving.`;
    if (errors > 0) return { word: 'Degraded', tone: 'error', sentence: `${plural(errors, 'problem')} need${errors === 1 ? 's' : ''} you now. ${base}` };
    if (warns > 0) return { word: 'Needs attention', tone: 'warn', sentence: `${plural(warns, 'thing')} to look at. ${base}` };
    return { word: 'Healthy', tone: 'ok', sentence: `Every backend is online and every volume is where Trident expects it. ${base}` };
}

const TONE_ICON: Record<string, IconName> = { error: 'alert', warn: 'alert', info: 'info', ok: 'check', '': 'info' };

export function attention(problems: Issue[], limit = 12): HTMLElement {
    if (problems.length === 0) {
        return card('Needs attention', '', [el('div', { class: 'all-clear' }, icon('check'), el('span', {}, 'Nothing needs you. Every backend is reachable, every volume is accounted for, and every node is clean.'))], { icon: 'shield' });
    }
    const list = el('ul', { class: 'issues' });
    for (const issue of problems.slice(0, limit)) {
        const row = el('li', { class: `issue t-${issue.tone || 'none'}` }, icon(TONE_ICON[issue.tone] ?? 'info'), el('span', { class: 'issue-title' }, issue.title), el('span', { class: 'issue-detail' }, issue.detail));
        if (issue.ref) {
            const ref = issue.ref;
            clickable(row, () => void k8sdockside.open(ref), issue.title);
        }
        list.append(row);
    }
    const note = problems.length > limit ? `The worst ${limit} of ${problems.length}. Each row opens the object.` : 'Worst first. Each row opens the object.';
    return card('Needs attention', note, [list], { icon: 'alert' });
}

// ----- Prometheus --------------------------------------------------------------

const RANGES = [
    { value: '60', label: '1h' },
    { value: '360', label: '6h' },
    { value: '1440', label: '24h' },
    { value: '10080', label: '7d' },
] as const;

type Range = (typeof RANGES)[number]['value'];

/**
 * The plugin's overview charts from the cluster's Prometheus, drawn as a grid
 * of small charts under one range control -- charts with different windows
 * cannot be compared, and comparing them is why they are side by side.
 */
export async function metricsCard(): Promise<{ node: HTMLElement; refresh: () => Promise<void> }> {
    const body = el('div', {});
    let range: Range = await remembered<Range>('metrics-range', '360');
    const draw = async () => {
        let panel: K8sDockside.ChartsPanel;
        try {
            panel = await k8sdockside.charts({ minutes: Number(range) });
        } catch (err) {
            replace(body, nothing(err instanceof Error ? err.message : String(err), 'alert'));
            return;
        }
        if (!panel.source.available) {
            replace(
                body,
                nothing(
                    panel.source.error
                        ? `Could not look for a Prometheus: ${panel.source.error}`
                        : 'No Prometheus found in this cluster. Everything above is worked out from Trident’s own objects; with a Prometheus scraping Trident’s metrics port (8001) these charts fill in.',
                    'chart',
                ),
            );
            return;
        }
        const grid = el('div', { class: 'metrics' });
        for (const chart of panel.charts) {
            const fmt = formatter(chart.unit);
            const data = fromPrometheus(chart);
            // The headline is the latest value: summed for things that add
            // up (bytes, counts, rates), the worst for things that do not --
            // three latencies do not make one longer latency.
            const latest = data.series.map((s) => {
                for (let i = s.values.length - 1; i >= 0; i--) if (s.values[i] !== null) return s.values[i] ?? 0;
                return 0;
            });
            const additive = chart.unit !== 'seconds' && chart.unit !== 'percent';
            const total = additive ? latest.reduce((a, b) => a + b, 0) : Math.max(0, ...latest);
            grid.append(
                el(
                    'div',
                    { class: 'metric' },
                    el('div', { class: 'metric-head' }, el('span', { class: 'metric-title' }, chart.label), data.series.length > 0 ? el('span', { class: 'metric-now', title: additive ? 'Latest, all series together' : 'Latest, the highest series' }, additive ? fmt(total) : `max ${fmt(total)}`) : null),
                    chart.description ? el('p', { class: 'metric-desc' }, chart.description) : null,
                    timeChart({
                        times: data.times,
                        series: data.series,
                        unit: chart.unit,
                        height: 150,
                        empty: chart.error || 'Prometheus has no samples for this yet. Is it scraping Trident?',
                    }),
                ),
            );
        }
        replace(body, grid, el('p', { class: 'foot' }, icon('chart'), `From ${panel.source.describe}, over the last ${RANGES.find((r) => r.value === range)?.label ?? range}.`));
    };
    const control = segmented(
        RANGES.map((r) => ({ value: r.value as Range, label: r.label })),
        range,
        (value) => {
            range = value;
            remember('metrics-range', value);
            void draw();
        },
        'Time range',
    );
    await draw();
    return { node: card('Live metrics', 'Straight from Trident’s Prometheus endpoint: what it has provisioned, how its operations perform, and whether any fail.', [body], { actions: [control], icon: 'chart' }), refresh: draw };
}

/** The plugin's links, for the foot of a page. */
export function footer(ctx: K8sDockside.Context): HTMLElement | null {
    const links = ctx.plugin?.links ?? [];
    if (links.length === 0) return null;
    const foot = el('div', { class: 'foot' });
    for (const link of links) {
        const b = el('button', { type: 'button', class: 'link-btn' }, link.label);
        b.addEventListener('click', () => void k8sdockside.openUrl(link.url));
        foot.append(b);
    }
    return foot;
}
