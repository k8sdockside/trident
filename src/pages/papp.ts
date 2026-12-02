// The Protection panel on a Trident Protect Application: the same card the
// Protection view draws for it, with its recovery points listed under it.

import { inventory } from '../model/inventory.js';
import { protectView, workloadsOf, type ProtectApplication } from '../model/protect.js';
import { byId, el, replace } from '../ui/dom.js';
import { every, loadLists, start } from '../ui/page.js';
import { nothing } from '../ui/parts.js';
import { activity, appCard, deletePoint, loadProtect, pointForm, restoreForm, scheduleForm, toggleSchedule, type Actions } from '../ui/protect.js';

start('panel', async () => {
    const host = byId('panel');
    const failure = el('p', { class: 'refresh-failure' });
    let namespaces: string[] = [];
    let current: ReturnType<typeof protectView> | null = null;

    const refresh = async () => {
        const self = (await k8sdockside.object()) as unknown as ProtectApplication;
        const [lists, protect] = await Promise.all([loadLists(['volumes', 'pvs', 'claims']), loadProtect()]);
        namespaces = await k8sdockside.namespaces().catch(() => []);
        current = protectView(protect, workloadsOf(inventory(lists).volumes));
        const app = current.apps.find((a) => a.name === self.metadata.name && a.namespace === (self.metadata.namespace ?? ''));
        if (!app) {
            replace(host, failure, nothing('Protect has not reported on this application yet.'));
            return;
        }
        const mine = { ...current, points: app.points, restores: current.restores.filter((r) => app.namespaces.includes(r.to) || r.namespace === app.namespace) };
        replace(
            host,
            failure,
            appCard(app, actions),
            el('h3', { style: 'margin-top:12px' }, 'Recovery points and restores'),
            activity(mine, (p) => void deletePoint(p).then((gone) => gone && soon()), 20),
        );
    };
    const soon = () => setTimeout(() => void refresh().catch(() => undefined), 800);
    const actions: Actions = {
        snapshot: (a) => current && pointForm('Snapshot', current, a, soon),
        backup: (a) => current && pointForm('Backup', current, a, soon),
        schedule: (a) => current && scheduleForm(current, a, soon),
        restore: (a) => restoreForm(a, namespaces, soon),
        toggle: (s) => void toggleSchedule(s).then(soon),
    };
    const stop = every(10_000, refresh, (err) => {
        failure.textContent = err instanceof Error ? err.message : String(err);
    });
    addEventListener('pagehide', stop);
});
