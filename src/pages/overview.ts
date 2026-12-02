// The dashboard: is Trident healthy, how much has it handed out, where to,
// and is anything wrong?
//
//   the hero        a verdict word, and three gauges: backends, controller, nodes
//   the tiles       the six numbers people ask for
//   the growth      provisioned capacity over time, stacked by backend
//   the split       capacity by backend; volumes by protocol and access mode
//   the map         every volume as a tile, sized by capacity
//   the metrics     Trident's own Prometheus charts, when there is a Prometheus
//   the problems    worst first, each opening its object

import { issues } from '../model/attention.js';
import { addedSince, growth } from '../model/growth.js';
import { inventory, type Inventory } from '../model/inventory.js';
import { ORCHESTRATORS } from '../model/trident.js';
import { compact, percent, plural, size } from '../model/units.js';
import { sparkline, timeChart, treemapChart } from '../ui/charts.js';
import { byId, el, replace } from '../ui/dom.js';
import { every, loadLists, start } from '../ui/page.js';
import { barList, card, donut, gauge, heading, nothing, pill, segments, stat, type Part } from '../ui/parts.js';
import { attention, backendRef, footer, metricsCard, verdict, volumeRef } from '../ui/widgets.js';
import { protectView, workloadsOf, type ProtectView } from '../model/protect.js';
import { exposure, loadProtect } from '../ui/protect.js';

const REFRESH = 15_000;

start('page', async (ctx) => {
    replace(byId('head'), heading('NetApp Trident', `Storage orchestration in ${ctx.contextName}`));
    const body = byId('body');
    const failure = el('p', { class: 'refresh-failure' });
    // The metrics card is built once and kept: it has its own range and its
    // own pace, and redrawing it every 15 seconds would reset the hover.
    let tridentNs = 'trident';
    const metrics = await metricsCard(() => tridentNs);
    let ticks = 0;

    const stop = every(
        REFRESH,
        async () => {
            const lists = await loadLists();
            failure.textContent = '';
            document.getElementById('first')?.remove();
            const inv = inventory(lists);
            if (inv.orchestrator?.namespace) tridentNs = inv.orchestrator.namespace;
            if (!inv.orchestrator && inv.backends.length === 0 && inv.volumes.length === 0) {
                replace(body, failure, await notInstalled(ctx));
                return;
            }
            const protect = await loadProtect();
            const shield = protect.served ? protectionCard(protectView(protect, workloadsOf(inv.volumes))) : null;
            replace(body, failure, ...dashboard(inv), shield, metrics.node, attention(issues(inv)), footer(ctx));
            if (++ticks % 4 === 0) void metrics.refresh();
        },
        (err) => {
            failure.textContent = err instanceof Error ? err.message : String(err);
        },
    );
    addEventListener('pagehide', stop);
});

function dashboard(inv: Inventory): (Node | null)[] {
    const problems = issues(inv);
    return [hero(inv, problems), tiles(inv), growthAndSplit(inv), mix(inv), capacityMap(inv)];
}

// ----- hero -----------------------------------------------------------------

function hero(inv: Inventory, problems: ReturnType<typeof issues>): HTMLElement {
    const orc = inv.orchestrator;
    const v = verdict(inv, problems);
    const main = el(
        'div',
        { class: `hero-main t-${v.tone}` },
        el('div', { class: 'hero-verdict' }, el('span', { class: `hero-word tone-${v.tone}` }, v.word), orc ? pill(orc.status, orc.tone, 'What the operator reports') : null),
        el('p', { class: 'hero-sentence' }, v.sentence),
        el(
            'div',
            { class: 'hero-meta' },
            orc?.version ? pill(`Trident ${orc.version}`, 'info') : null,
            orc?.namespace ? pill(`namespace ${orc.namespace}`, '') : null,
            orc ? pill(orc.operator ? 'operator-managed' : 'installed without the operator', '') : null,
            orc && orc.logLevel !== 'info' ? pill(`log level ${orc.logLevel}`, 'warn') : null,
        ),
    );
    if (orc) {
        main.classList.add('pick');
        main.title = 'Open the TridentOrchestrator';
        main.addEventListener('click', () => void k8sdockside.open({ kind: ORCHESTRATORS, namespace: '', name: orc.name }));
    }

    const serving = inv.backends.filter((b) => b.tone === 'ok' || b.tone === 'info').length;
    const backendPct = percent(serving, inv.backends.length);
    const cells = [
        gauge(backendPct, inv.backends.length === 0 ? '' : serving === inv.backends.length ? 'ok' : serving === 0 ? 'error' : 'warn', inv.backends.length ? `${serving}/${inv.backends.length}` : '—', 'backends serving'),
        gauge(
            orc ? percent(orc.controllerReady, orc.controllerTotal) : 0,
            !orc || orc.controllerTotal === 0 ? '' : orc.controllerReady === orc.controllerTotal ? 'ok' : orc.controllerReady === 0 ? 'error' : 'warn',
            orc && orc.controllerTotal ? `${orc.controllerReady}/${orc.controllerTotal}` : '—',
            'controller ready',
        ),
        gauge(
            orc ? percent(orc.nodeReady, orc.nodeTotal) : 0,
            !orc || orc.nodeTotal === 0 ? '' : orc.nodeReady === orc.nodeTotal ? 'ok' : 'warn',
            orc && orc.nodeTotal ? `${orc.nodeReady}/${orc.nodeTotal}` : '—',
            'node pods ready',
        ),
    ];
    return el('div', { class: 'hero' }, main, ...cells.map((c) => el('div', { class: 'hero-cell' }, c)));
}

// ----- tiles ------------------------------------------------------------------

function tiles(inv: Inventory): HTMLElement {
    const recent = addedSince(inv.volumes, 30);
    const g = growth(inv.volumes, inv.backends, Date.now(), 40);
    const totals = g.times.map((_, i) => g.series.reduce((n, s) => n + (s.values[i] ?? 0), 0));
    const attached = inv.volumes.filter((v) => v.nodes.length > 0).length;
    const states: Part[] = [
        { label: 'online', value: inv.backends.filter((b) => b.tone === 'ok').length, tone: 'ok' },
        { label: 'suspended', value: inv.backends.filter((b) => b.tone === 'info').length, tone: 'info' },
        { label: 'pending', value: inv.backends.filter((b) => b.tone === 'warn').length, tone: 'warn' },
        { label: 'failing', value: inv.backends.filter((b) => b.tone === 'error').length, tone: 'error' },
    ];
    const failing = states[3]?.value ?? 0;
    const defaultClass = inv.classes.find((c) => c.isDefault);
    const cleanNodes = inv.nodes.filter((n) => n.publicationState === 'clean').length;

    return el(
        'div',
        { class: 'stats' },
        stat({
            icon: 'capacity',
            label: 'Provisioned',
            value: size(inv.totalBytes),
            note: recent.count > 0 ? `+${size(recent.bytes)} in the last 30 days` : 'nothing new in 30 days',
            color: 0,
            extra: totals.length > 1 ? sparkline(totals, 0) : null,
            onPick: () => void k8sdockside.openView('volumes'),
        }),
        stat({
            icon: 'volume',
            label: 'Volumes',
            value: compact(inv.volumes.length),
            note: `${attached} attached · ${inv.volumes.length - attached} idle`,
            color: 1,
            extra: segments([
                { label: `${attached} attached to a node`, value: attached, color: 1 },
                { label: `${inv.volumes.length - attached} not attached`, value: inv.volumes.length - attached, tone: '' },
            ]),
            onPick: () => void k8sdockside.openView('volumes'),
        }),
        stat({
            icon: 'backend',
            label: 'Backends',
            value: String(inv.backends.length),
            note: states.filter((s) => s.value > 0).map((s) => `${s.value} ${s.label}`).join(' · ') || 'none configured',
            tone: failing > 0 ? 'error' : '',
            color: 2,
            extra: segments(states.map((s) => ({ ...s, title: `${s.value} ${s.label}` }))),
            onPick: () => void k8sdockside.openView('backends'),
        }),
        stat({
            icon: 'snapshot',
            label: 'Snapshots',
            value: compact(inv.snapshotCount),
            note: inv.snapshotBytes > 0 ? `${size(inv.snapshotBytes)} held` : `${inv.volumes.filter((v) => v.snapshots > 0).length} volumes with one`,
            color: 3,
            onPick: () => void k8sdockside.openView('volumes'),
        }),
        stat({
            icon: 'layers',
            label: 'Storage classes',
            value: String(inv.classes.length),
            note: defaultClass ? `${defaultClass.name} is the default` : 'none is the cluster default',
            color: 4,
            onPick: () => void k8sdockside.openView('topology'),
        }),
        stat({
            icon: 'node',
            label: 'CSI nodes',
            value: String(inv.nodes.length),
            note: `${inv.publications} attachments · ${cleanNodes === inv.nodes.length ? 'all clean' : `${inv.nodes.length - cleanNodes} not clean`}`,
            tone: cleanNodes < inv.nodes.length ? 'warn' : '',
            color: 5,
            onPick: () => void k8sdockside.openView('nodes'),
        }),
    );
}

// ----- growth and split ---------------------------------------------------

function growthAndSplit(inv: Inventory): HTMLElement {
    const g = growth(inv.volumes, inv.backends);
    const chart = timeChart({
        times: g.times,
        series: g.series.map((s) => ({ name: s.name, color: s.color, values: s.values })),
        unit: 'bytes',
        stacked: true,
        height: 230,
        totalLabel: 'All backends',
        empty: 'No volume has a creation time yet.',
    });
    const growthCard = card('Provisioned capacity over time', 'What exists today, stacked by backend in the order it was claimed. Volumes since deleted are not in it. Hover, or focus and use the arrow keys, to read a moment.', [chart], { icon: 'chart' });

    const rows = inv.backends
        .filter((b) => b.volumes.length > 0 || b.tone !== 'ok')
        .sort((a, b) => b.bytes - a.bytes)
        .map((b) => ({
            label: b.name,
            value: b.bytes,
            color: b.color,
            note: `${b.volumes.length} vol`,
            onPick: () => {
                const ref = backendRef(b);
                if (ref) void k8sdockside.open(ref);
            },
        }));
    const split = card(
        'Capacity by backend',
        'What Trident has provisioned on each. The colour of a backend is the same on every chart.',
        [rows.length ? barList(rows, size) : nothing('No backend has a volume yet.')],
        { icon: 'backend' },
    );
    return el('div', { class: 'grid grid-wide' }, growthCard, split);
}

function mix(inv: Inventory): HTMLElement {
    const count = (key: (v: Inventory['volumes'][number]) => string) => {
        const map = new Map<string, number>();
        for (const v of inv.volumes) map.set(key(v) || 'unknown', (map.get(key(v) || 'unknown') ?? 0) + 1);
        return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    };
    const protocols = count((v) => v.protocol);
    const modes = count((v) => v.accessMode);
    const protocolParts: Part[] = protocols.map(([label, value], i) => ({ label, value, color: Math.min(i, 7) }));
    const modeParts: Part[] = modes.map(([label, value], i) => ({ label: MODE_WORDS[label] ?? label, value, color: Math.min(i, 7) }));

    const byNs = new Map<string, number>();
    for (const v of inv.volumes) byNs.set(v.claim?.namespace ?? '(unclaimed)', (byNs.get(v.claim?.namespace ?? '(unclaimed)') ?? 0) + v.bytes);
    const ns = [...byNs.entries()].sort((a, b) => b[1] - a[1]);
    const top = ns.slice(0, 6).map(([label, value]) => ({ label, value, tone: 'info' as const }));
    const rest = ns.slice(6).reduce((n, [, v]) => n + v, 0);
    if (rest > 0) top.push({ label: `${ns.length - 6} more namespaces`, value: rest, tone: 'info' });

    return el(
        'div',
        { class: 'grid grid-3' },
        card('Volumes by protocol', 'What a node needs ready to mount them.', [inv.volumes.length ? donut(protocolParts, { centre: String(inv.volumes.length), unit: 'volumes' }) : nothing('No volumes yet.')], { icon: 'link' }),
        card('Volumes by access mode', 'Single-node disks against shared filesystems.', [inv.volumes.length ? donut(modeParts, { centre: String(inv.volumes.length), unit: 'volumes' }) : nothing('No volumes yet.')], { icon: 'node' }),
        card('Top namespaces', 'Who has claimed the most.', [top.length ? barList(top, size) : nothing('No claims yet.')], { icon: 'layers' }),
    );
}

const MODE_WORDS: Record<string, string> = { RWO: 'ReadWriteOnce', RWX: 'ReadWriteMany', ROX: 'ReadOnlyMany', RWOP: 'ReadWriteOncePod' };

function capacityMap(inv: Inventory): HTMLElement {
    const items = inv.volumes.map((v) => {
        const backend = inv.backends.find((b) => b.key === v.backendKey);
        const who = v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name;
        return {
            id: v.name,
            label: v.claim?.name ?? v.name,
            sub: `${size(v.bytes)} · ${v.protocol}`,
            value: v.bytes,
            color: backend?.color ?? 7,
            tone: v.tone,
            tip: `${who}\n${size(v.bytes)} on ${v.backendName || 'no backend'}${v.pool ? ` (${v.pool})` : ''}\n${v.protocol} · ${v.accessMode}${v.nodes.length ? ` · on ${v.nodes.join(', ')}` : ''}`,
            onPick: () => void k8sdockside.open(volumeRef(v, inv)),
        };
    });
    const legend = el(
        'div',
        { class: 'chart-legend' },
        ...inv.backends
            .filter((b) => b.volumes.length > 0)
            .map((b) => el('span', { style: 'display:inline-flex;gap:6px;align-items:center' }, el('span', { class: `swatch c-${b.color}` }), `${b.name} · ${plural(b.volumes.length, 'volume')}`)),
    );
    return card(
        'Where the capacity is',
        'Every Trident volume as a tile, its area its size, coloured by backend. A red outline is a volume Trident cannot account for. Click one to open its claim.',
        [items.length ? treemapChart(items, 300) : nothing('No volumes yet.'), items.length ? legend : null],
        { icon: 'grid' },
    );
}

// ----- not installed -----------------------------------------------------------

async function notInstalled(ctx: K8sDockside.Context): Promise<HTMLElement> {
    let missing = '';
    try {
        const summary = await k8sdockside.summary();
        if (summary.checked) {
            const absent = summary.requirements.filter((r) => !r.served && !r.optional).map((r) => r.label);
            if (absent.length) missing = ` The cluster does not serve ${absent.join(', ')}.`;
        }
    } catch {
        /* the sentence without it is still true */
    }
    const install = el('button', { type: 'button', class: 'btn' }, 'How to install Trident');
    install.addEventListener('click', () => void k8sdockside.openUrl('https://docs.netapp.com/us-en/trident/trident-install/kubernetes-deploy.html'));
    return card('Trident is not running in this cluster', `${ctx.contextName} has no TridentOrchestrator, no Trident controller and no Trident backends.${missing} The plugin fills in as soon as it has one.`, [el('div', { class: 'foot' }, install)], {
        icon: 'trident',
    });
}

// ----- protection -------------------------------------------------------------

/** What Trident Protect covers, when it is installed: one line and a bar per namespace. */
function protectionCard(v: ProtectView): HTMLElement {
    const open = el('button', { type: 'button', class: 'btn btn-primary' }, v.apps.length ? 'Open Protection' : 'Set up protection');
    open.addEventListener('click', () => void k8sdockside.openView('protect'));
    const byNs = new Map(v.apps.flatMap((a) => a.namespaces.map((n) => [n, a] as const)));
    const rows = v.workloads
        .slice()
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 8)
        .map((w) => {
            const app = byNs.get(w.namespace);
            return {
                label: w.namespace,
                value: w.bytes,
                tone: (app ? app.tone || 'ok' : 'error') as 'ok' | 'warn' | 'error',
                note: app ? `${app.name} · ${exposure(app.exposureMs)}` : 'not protected',
            };
        });
    const covered = v.workloads.length ? Math.round((v.covered / v.workloads.length) * 100) : 0;
    return card(
        'Protection',
        v.apps.length
            ? `${v.covered} of ${v.workloads.length} namespaces with Trident volumes are covered by Trident Protect. Each bar is a namespace’s volumes; red is unprotected, and the note says how old its newest recovery point is.`
            : 'Trident Protect is installed, but nothing is protected yet.',
        [rows.length ? barList(rows, size) : nothing('No namespace holds a Trident volume yet.'), el('div', { class: 'faint', style: 'margin-top:8px' }, `${covered}% covered`)],
        { icon: 'shield', actions: [open] },
    );
}
