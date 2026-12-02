// Protection: Trident Protect, for the person who has to answer "if this
// namespace were lost now, how much would we lose?".
//
//   the hero          a verdict, and how much of what Trident stores is covered
//   getting started   the five things protection needs, ticked off, each with
//                     the button that does it -- shown until all five are done
//   not protected     every namespace with Trident volumes and no Application
//   applications      one card each: how old the newest recovery point is, two
//                     weeks of them on a strip, schedules, and the buttons
//   activity          snapshots, backups and restores, running and recent
//   vaults            where the backups go
//
// Protect is a separate install. Without it the page says so and how to add it.

import { inventory } from '../model/inventory.js';
import { protectView, workloadsOf, type AppView, type ProtectView, type Step } from '../model/protect.js';
import { plural, size } from '../model/units.js';
import { byId, el, replace } from '../ui/dom.js';
import { every, loadLists, start } from '../ui/page.js';
import { card, gauge, heading, icon, nothing, pill, stat } from '../ui/parts.js';
import {
    activity,
    appCard,
    deletePoint,
    exposure,
    loadProtect,
    pointForm,
    protectForm,
    restoreForm,
    scheduleForm,
    toggleSchedule,
    vaultCards,
    vaultForm,
    type Actions,
} from '../ui/protect.js';

const REFRESH = 10_000;
const DOCS = 'https://docs.netapp.com/us-en/trident/trident-protect/learn-about-trident-protect.html';
const INSTALL = 'https://docs.netapp.com/us-en/trident/trident-protect/trident-protect-installation.html';

start('page', async (ctx) => {
    replace(byId('head'), heading('Protection', `Snapshots, backups and restores with Trident Protect, in ${ctx.contextName}`));
    const body = byId('body');
    const failure = el('p', { class: 'refresh-failure' });
    let view: ProtectView | null = null;
    let namespaces: string[] = [];

    const refresh = async () => {
        const [lists, protect] = await Promise.all([loadLists(['volumes', 'pvs', 'claims']), loadProtect()]);
        namespaces = await k8sdockside.namespaces().catch(() => []);
        failure.textContent = '';
        document.getElementById('first')?.remove();
        const inv = inventory(lists);
        view = protectView(protect, workloadsOf(inv.volumes));
        draw(view);
    };
    const soon = () => setTimeout(() => void refresh().catch(() => undefined), 800);

    const actions: Actions = {
        snapshot: (a) => view && pointForm('Snapshot', view, a, soon),
        backup: (a) => view && pointForm('Backup', view, a, soon),
        schedule: (a) => view && scheduleForm(view, a, soon),
        restore: (a) => restoreForm(a, namespaces, soon),
        toggle: (s) => void toggleSchedule(s).then(soon, (err: unknown) => (failure.textContent = String(err))),
    };

    const draw = (v: ProtectView) => {
        if (!v.installed) {
            replace(body, failure, notInstalled());
            return;
        }
        replace(
            body,
            failure,
            hero(v),
            tiles(v),
            v.steps.every((s) => s.done) ? null : gettingStarted(v, soon, actions),
            unprotected(v, soon),
            apps(v, actions),
            el(
                'div',
                { class: 'grid grid-wide' },
                card('Activity', 'Snapshots, backups and restores, newest first. Click one to open it.', [
                    activity(v, (p) =>
                        void deletePoint(p).then(
                            (gone) => gone && soon(),
                            (err: unknown) => (failure.textContent = String(err)),
                        ),
                    ),
                ], { icon: 'clock' }),
                card('Vaults', 'The object-store buckets recovery points are kept in.', [vaultCards(v)], {
                    icon: 'cloud',
                    actions: [button('Add a vault', () => vaultForm(v, soon))],
                }),
            ),
        );
    };

    const stop = every(REFRESH, refresh, (err) => {
        failure.textContent = err instanceof Error ? err.message : String(err);
    });
    addEventListener('pagehide', stop);
});

function button(label: string, onClick: () => void, primary = false): HTMLButtonElement {
    const b = el('button', { type: 'button', class: primary ? 'btn btn-primary' : 'btn' }, label);
    b.addEventListener('click', onClick);
    return b;
}

// ----- not installed --------------------------------------------------------------------

function notInstalled(): HTMLElement {
    return card(
        'Trident Protect is not installed here',
        'Protect is NetApp’s data protection for Kubernetes: it snapshots and backs up whole applications, their volumes and their Kubernetes objects, and restores them, in place or somewhere else. It is a separate Helm chart beside Trident.',
        [
            el('pre', { class: 'cmd' }, 'helm repo add netapp-trident-protect https://netapp.github.io/trident-protect-helm-chart\nhelm install trident-protect netapp-trident-protect/trident-protect \\\n  --set clusterName=<a name for this cluster> \\\n  --create-namespace --namespace trident-protect'),
            el(
                'div',
                { class: 'hero-meta' },
                button('How to install it', () => void k8sdockside.openUrl(INSTALL), true),
                button('What it does', () => void k8sdockside.openUrl(DOCS)),
            ),
        ],
        { icon: 'shield' },
    );
}

// ----- the hero ---------------------------------------------------------------------------

function verdict(v: ProtectView): { word: string; tone: 'ok' | 'warn' | 'error' | 'info'; sentence: string } {
    const failing = v.apps.filter((a) => a.level === 'failing');
    const total = v.workloads.length;
    if (failing.length) return { word: 'Failing', tone: 'error', sentence: `${plural(failing.length, 'application')} could not be snapshotted or backed up: ${failing.map((a) => a.name).join(', ')}.` };
    if (!v.apps.length) return { word: 'Not protected', tone: 'warn', sentence: total ? `Protect is installed, but nothing is protected yet. ${plural(total, 'namespace')} hold Trident volumes.` : 'Protect is installed, but nothing is protected yet.' };
    if (v.unprotected.length) return { word: 'Partly protected', tone: 'warn', sentence: `${v.covered} of ${total} namespaces with Trident volumes are covered. ${v.unprotected.map((w) => w.namespace).join(', ')} ${v.unprotected.length === 1 ? 'is' : 'are'} not.` };
    const weak = v.apps.filter((a) => a.level !== 'protected' || a.tone !== 'ok');
    if (weak.length) return { word: 'Needs attention', tone: 'warn', sentence: `Every namespace is covered, but ${weak.map((a) => a.name).join(', ')} ${weak.length === 1 ? 'is' : 'are'} not backed up on a schedule, or ${weak.length === 1 ? 'is' : 'are'} behind.` };
    return { word: 'Protected', tone: 'ok', sentence: `Every namespace with Trident volumes is backed up on a schedule. The oldest newest-recovery-point is ${exposure(Math.max(...v.apps.map((a) => a.exposureMs)))} old.` };
}

function hero(v: ProtectView): HTMLElement {
    const verdictNow = verdict(v);
    const coverage = v.workloads.length ? Math.round((v.covered / v.workloads.length) * 100) : 0;
    const scheduled = v.apps.length ? Math.round((v.apps.filter((a) => a.schedules.some((s) => s.enabled)).length / v.apps.length) * 100) : 0;
    const fresh = v.apps.length ? Math.round((v.apps.filter((a) => a.tone === 'ok').length / v.apps.length) * 100) : 0;
    return el(
        'section',
        { class: 'hero' },
        el(
            'div',
            { class: `hero-main t-${verdictNow.tone}` },
            el('div', { class: 'hero-verdict' }, el('span', { class: `hero-word tone-${verdictNow.tone}` }, verdictNow.word), pill(v.controllerReady ? 'controller ready' : 'controller not ready', v.controllerReady ? 'ok' : 'error')),
            el('p', { class: 'hero-sentence' }, verdictNow.sentence),
            el('div', { class: 'hero-meta' }, v.version ? pill(`Trident Protect ${v.version}`, 'info') : null, pill(`namespace ${v.namespace}`, ''), v.snapshotClass ? pill(`snapshot class ${v.snapshotClass}`, '') : pill('no Trident snapshot class', 'warn')),
        ),
        el(
            'div',
            { class: 'hero-cell' },
            gauge(coverage, coverage === 100 ? 'ok' : coverage ? 'warn' : 'error', `${v.covered}/${v.workloads.length}`, 'namespaces covered'),
            gauge(scheduled, scheduled === 100 ? 'ok' : 'warn', `${scheduled}%`, 'on a schedule'),
            gauge(fresh, fresh === 100 ? 'ok' : 'warn', `${fresh}%`, 'up to date'),
        ),
    );
}

function tiles(v: ProtectView): HTMLElement {
    const done = v.points.filter((p) => p.done);
    const day = Date.now() - 86_400_000;
    const recent = v.points.filter((p) => p.at >= day);
    const failed = recent.filter((p) => p.tone === 'error').length;
    const running = v.points.filter((p) => !p.done && p.tone === 'info').length + v.restores.filter((r) => r.tone === 'info').length;
    const worst = v.apps.length ? Math.max(...v.apps.map((a) => a.exposureMs)) : Infinity;
    const protectedBytes = v.apps.reduce((n, a) => n + a.bytes, 0);
    return el(
        'div',
        { class: 'stats' },
        stat({ icon: 'shield', label: 'Applications', value: String(v.apps.length), note: protectedBytes ? `${size(protectedBytes)} of Trident volumes` : 'none yet' }),
        stat({ icon: 'clock', label: 'Oldest exposure', value: v.apps.length ? exposure(worst) : '—', note: 'worst-off application', tone: !v.apps.length ? undefined : Number.isFinite(worst) && worst < 2 * 86_400_000 ? 'ok' : 'warn' }),
        stat({ icon: 'snapshot', label: 'Snapshots', value: String(done.filter((p) => p.kind === 'Snapshot').length), note: 'on the array' }),
        stat({ icon: 'cloud', label: 'Backups', value: String(done.filter((p) => p.kind === 'Backup').length), note: v.vaults.length ? `in ${plural(v.vaults.length, 'vault')}` : 'no vault yet' }),
        stat({ icon: 'chart', label: 'Last 24 hours', value: String(recent.length), note: failed ? `${failed} failed` : 'runs, none failed', tone: failed ? 'error' : undefined }),
        stat({ icon: 'gauge', label: 'Running now', value: String(running), note: running ? 'see Activity' : 'idle' }),
    );
}

// ----- getting started --------------------------------------------------------------------

function gettingStarted(v: ProtectView, done: () => void, actions: Actions): HTMLElement {
    const doIt: Partial<Record<Step['id'], HTMLElement>> = {
        vault: button('Add a vault', () => vaultForm(v, done), true),
        application: v.unprotected[0] ? button(`Protect ${v.unprotected[0].namespace}`, () => protectForm(v, v.unprotected[0]?.namespace ?? '', done), true) : undefined,
        schedule: v.apps[0] ? button(`Schedule ${v.apps[0].name}`, () => actions.schedule(v.apps[0] as AppView), true) : undefined,
        'snapshot-class': button('Read about snapshot classes', () => void k8sdockside.openUrl('https://docs.netapp.com/us-en/trident/trident-use/vol-snapshots.html')),
    };
    const next = v.steps.find((s) => !s.done);
    return card(
        'Getting started',
        'What protection needs, in order. Each step’s button does it; the page ticks it off once the cluster shows it is done.',
        [
            el(
                'ol',
                { class: 'steps' },
                ...v.steps.map((s, i) =>
                    el(
                        'li',
                        { class: `step${s.done ? ' done' : ''}${s === next ? ' next' : ''}` },
                        el('span', { class: 'step-mark' }, s.done ? icon('check') : String(i + 1)),
                        el('div', { class: 'step-main' }, el('strong', {}, s.title), el('div', { class: 'note' }, s.detail)),
                        !s.done ? (doIt[s.id] ?? null) : null,
                    ),
                ),
            ),
        ],
        { icon: 'check', className: 'getting-started' },
    );
}

// ----- not protected ------------------------------------------------------------------------

function unprotected(v: ProtectView, done: () => void): HTMLElement | null {
    if (!v.unprotected.length) return null;
    const max = Math.max(1, ...v.unprotected.map((w) => w.bytes));
    return card(
        'Not protected',
        'Namespaces with Trident volumes that no Application covers. Losing one of these loses its data.',
        [
            el(
                'ul',
                { class: 'unprot' },
                ...v.unprotected.map((w) => {
                    const bar = el('span', { class: 'unprot-bar' }, el('span', { class: 'unprot-fill', style: `width:${Math.max(3, (w.bytes / max) * 100)}%` }));
                    return el(
                        'li',
                        { class: 'unprot-row' },
                        el('span', { class: 'unprot-icon' }, icon('alert')),
                        el('div', { class: 'unprot-main' }, el('strong', {}, w.namespace), el('span', { class: 'faint' }, ` ${plural(w.volumes, 'volume')} · ${size(w.bytes)}`)),
                        bar,
                        button('Protect', () => protectForm(v, w.namespace, done), true),
                    );
                }),
            ),
        ],
        { icon: 'alert', className: 'unprot-card' },
    );
}

// ----- applications -----------------------------------------------------------------------

function apps(v: ProtectView, actions: Actions): HTMLElement {
    if (!v.apps.length) return card('Applications', '', [nothing('No application is protected yet. Protect a namespace above to make the first one.', 'shield')], { icon: 'shield' });
    return el('div', { class: 'papps' }, ...v.apps.map((a) => appCard(a, actions)));
}
