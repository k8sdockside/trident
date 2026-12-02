// Trident Protect, drawn: the loader, the recovery-point strip, an
// application's card, and the forms that make Protect's objects.
//
// Every change goes through k8sdockside.create, patch or run. The app shows
// the user the object it was handed and asks before anything is made, so a
// form here only has to build the object well and say plainly what it does.

import {
    applicationObject,
    backupObject,
    emptyProtect,
    P_APPS,
    P_BACKUPS,
    P_MIRRORS,
    P_SCHEDULES,
    P_SNAPSHOTS,
    P_VAULTS,
    PROTECT_SELECTOR,
    restoreObject,
    RESTORE_KINDS,
    scheduleObject,
    secretCommand,
    secretKeys,
    snapshotObject,
    SNAPSHOT_CLASSES,
    vaultObject,
    type AppView,
    type PointView,
    type Provider,
    type ProtectLists,
    type ProtectView,
    type RestoreKind,
    type ScheduleForm,
    type ScheduleView,
    type VaultForm,
} from '../model/protect.js';
import { plural, size } from '../model/units.js';
import { responsive } from './charts.js';
import { el, replace, svgEl } from './dom.js';
import { PODS } from '../model/trident.js';
import { maybeList } from './page.js';
import { clickable, icon, nothing, pill } from './parts.js';
import { check, dialog, field, input, need, needName, select } from './form.js';

// ----- reading ------------------------------------------------------------------

/** Every Protect list. `served` is false when the cluster has no Application kind. */
export async function loadProtect(): Promise<ProtectLists> {
    const lists = emptyProtect();
    try {
        lists.apps = (await k8sdockside.list({ kind: P_APPS })) as unknown as ProtectLists['apps'];
        lists.served = true;
    } catch {
        return lists;
    }
    const restore = (kind: RestoreKind) => maybeList({ kind: RESTORE_KINDS[kind] }).then((items) => items.map((item) => ({ kind, item })));
    const [vaults, snapshots, backups, schedules, r1, r2, r3, r4, mirrors, classes, pods] = await Promise.all([
        maybeList({ kind: P_VAULTS }),
        maybeList({ kind: P_SNAPSHOTS }),
        maybeList({ kind: P_BACKUPS }),
        maybeList({ kind: P_SCHEDULES }),
        restore('SnapshotRestore'),
        restore('BackupRestore'),
        restore('SnapshotInplaceRestore'),
        restore('BackupInplaceRestore'),
        maybeList({ kind: P_MIRRORS }),
        maybeList({ kind: SNAPSHOT_CLASSES }),
        maybeList({ kind: PODS, selector: PROTECT_SELECTOR }),
    ]);
    Object.assign(lists, {
        vaults,
        snapshots,
        backups,
        schedules,
        restores: [...r1, ...r2, ...r3, ...r4],
        mirrors,
        snapshotClasses: classes,
        controllerPods: pods,
    });
    return lists as ProtectLists;
}

// ----- small pieces ---------------------------------------------------------------

export function ago(ms: number, now = Date.now()): string {
    if (!ms) return '—';
    const s = Math.max(0, Math.round((now - ms) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.round(s / 60)}m ago`;
    if (s < 172_800) return `${Math.round(s / 3600)}h ago`;
    return `${Math.round(s / 86_400)}d ago`;
}

export function exposure(ms: number): string {
    if (!Number.isFinite(ms)) return 'none';
    const h = ms / 3_600_000;
    if (h < 1) return `${Math.max(1, Math.round(ms / 60_000))}m`;
    if (h < 48) return `${Math.round(h)}h`;
    return `${Math.round(h / 24)}d`;
}

const LEVEL_WORD: Record<AppView['level'], string> = {
    protected: 'Protected',
    'snapshots-only': 'Partly protected',
    unprotected: 'Not protected yet',
    failing: 'Failing',
};

export function levelPill(a: AppView): HTMLElement {
    return pill(LEVEL_WORD[a.level], a.tone, a.reported ? `Protect reports: ${a.reported}` : '');
}

function btn(label: string, onClick: () => void, primary = false, title = ''): HTMLButtonElement {
    const b = el('button', { type: 'button', class: primary ? 'btn btn-primary' : 'btn', ...(title ? { title } : {}) }, label);
    b.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
    });
    return b;
}

// ----- the recovery-point strip -----------------------------------------------------

/**
 * Two weeks of an application's recovery points on one line: snapshots as
 * dots above the line, backups as squares below it, each coloured by how it
 * went. The gap since the last one is shaded, so a schedule that stopped
 * shows as a growing empty stretch at the right.
 */
export function pointStrip(points: PointView[], opts: { days?: number; width?: number; now?: number } = {}): SVGElement {
    const days = opts.days ?? 14;
    const W = opts.width ?? 360;
    const H = 46;
    const now = opts.now ?? Date.now();
    const from = now - days * 86_400_000;
    const x = (t: number) => 6 + ((t - from) / (now - from)) * (W - 12);
    const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pstrip', role: 'img', 'aria-label': `${points.length} recovery points in the last ${days} days` });
    s.append(svgEl('line', { x1: 6, x2: W - 6, y1: H / 2, y2: H / 2, class: 'pstrip-axis' }));
    for (let d = 0; d <= days; d += 7) {
        const tx = x(now - d * 86_400_000);
        s.append(svgEl('line', { x1: tx, x2: tx, y1: H / 2 - 4, y2: H / 2 + 4, class: 'pstrip-tick' }));
    }
    const shown = points.filter((p) => p.at >= from);
    const newest = shown.find((p) => p.done);
    if (newest) s.append(svgEl('rect', { x: x(newest.at), y: H / 2 - 12, width: Math.max(0, x(now) - x(newest.at)), height: 24, class: 'pstrip-gap' }));
    for (const p of shown.slice().reverse()) {
        const cx = x(p.at);
        const title = svgEl('title', {}, `${p.kind} ${p.name} · ${p.state} · ${new Date(p.at).toLocaleString()}`);
        const mark =
            p.kind === 'Snapshot'
                ? svgEl('circle', { cx, cy: H / 2 - 9, r: 4, class: `pstrip-mark t-${p.tone || 'none'}` })
                : svgEl('rect', { x: cx - 4, y: H / 2 + 5, width: 8, height: 8, rx: 2, class: `pstrip-mark t-${p.tone || 'none'}` });
        mark.append(title);
        s.append(mark);
    }
    s.append(svgEl('text', { x: 6, y: H - 1, class: 'pstrip-label' }, `${days}d ago`), svgEl('text', { x: W - 6, y: H - 1, class: 'pstrip-label', 'text-anchor': 'end' }, 'now'));
    return s;
}

// ----- an application ----------------------------------------------------------------

export interface Actions {
    snapshot(a: AppView): void;
    backup(a: AppView): void;
    schedule(a: AppView): void;
    restore(a: AppView): void;
    toggle(s: ScheduleView): void;
}

export function scheduleChip(s: ScheduleView, onToggle?: (s: ScheduleView) => void): HTMLElement {
    const keep = [s.keepSnapshots ? `${s.keepSnapshots} snapshots` : '', s.keepBackups ? `${s.keepBackups} backups` : ''].filter(Boolean).join(', ');
    const chip = el(
        'span',
        { class: `sched${s.enabled ? '' : ' off'}${s.error ? ' failed' : ''}`, title: s.error || `${s.name}${keep ? ` · keeps ${keep}` : ''}${s.vault ? ` · to ${s.vault}` : ''}` },
        icon('clock'),
        el('span', {}, s.when),
        keep ? el('span', { class: 'faint' }, `· keep ${keep}`) : null,
    );
    if (onToggle) {
        const t = el('button', { type: 'button', class: 'sched-toggle', title: s.enabled ? 'Pause this schedule' : 'Turn this schedule back on' }, s.enabled ? 'Pause' : 'Resume');
        t.addEventListener('click', (e) => {
            e.stopPropagation();
            onToggle(s);
        });
        chip.append(t);
    }
    return chip;
}

export function appCard(a: AppView, actions: Actions, now = Date.now()): HTMLElement {
    const ref = { kind: P_APPS, namespace: a.namespace, name: a.name };
    const head = el(
        'div',
        { class: 'papp-head' },
        el('span', { class: `papp-icon t-${a.tone || 'none'}` }, icon('shield')),
        el(
            'div',
            { class: 'papp-title' },
            el('button', { type: 'button', class: 'link-name', title: `Open ${a.name}` }, a.name),
            el('div', { class: 'faint' }, a.namespaces.length ? `covers ${a.namespaces.join(', ')}` : `in ${a.namespace}`),
        ),
        levelPill(a),
    );
    head.querySelector('button')?.addEventListener('click', () => void k8sdockside.open(ref));

    const kv = el(
        'div',
        { class: 'kv' },
        el('div', {}, el('div', { class: `kv-value tone-${a.tone}` }, exposure(a.exposureMs)), el('div', { class: 'kv-label' }, 'since the last recovery point')),
        el('div', {}, el('div', { class: 'kv-value' }, a.lastBackup ? ago(a.lastBackup.at, now) : '—'), el('div', { class: 'kv-label' }, 'last backup')),
        el('div', {}, el('div', { class: 'kv-value' }, String(a.volumes)), el('div', { class: 'kv-label' }, a.bytes ? `volumes · ${size(a.bytes)}` : 'volumes')),
    );

    const running = a.points.filter((p) => !p.done && p.tone === 'info');
    const progress = running.length
        ? el(
              'div',
              { class: 'papp-running' },
              ...running.map((p) =>
                  el(
                      'div',
                      { class: 'run-row' },
                      el('span', { class: 'spin', 'aria-hidden': 'true' }),
                      el('span', {}, `${p.kind} ${p.name}`),
                      p.progress >= 0 ? el('span', { class: 'run-bar' }, el('span', { class: 'run-fill', style: `width:${Math.round(p.progress * 100)}%` })) : el('span', { class: 'faint' }, p.state.toLowerCase()),
                      p.progress >= 0 ? el('span', { class: 'faint' }, `${Math.round(p.progress * 100)}%`) : null,
                  ),
              ),
          )
        : null;

    const schedules = el('div', { class: 'scheds' }, ...a.schedules.map((s) => scheduleChip(s, actions.toggle)));
    if (!a.schedules.length) schedules.append(el('span', { class: 'faint' }, 'No schedule.'));

    const buttons = el(
        'div',
        { class: 'papp-buttons' },
        btn('Snapshot now', () => actions.snapshot(a), false, 'A snapshot on the same storage: quick, but it does not survive losing that storage.'),
        btn('Back up now', () => actions.backup(a), a.level !== 'protected', 'A copy in the vault: survives losing the cluster or the array.'),
        btn(a.schedules.length ? 'Add a schedule' : 'Schedule', () => actions.schedule(a), !a.schedules.length && a.level !== 'failing'),
        btn('Restore…', () => actions.restore(a), false, a.points.some((p) => p.done) ? '' : 'There is nothing to restore from yet'),
    );
    const restoreButton = buttons.lastElementChild as HTMLButtonElement;
    if (!a.points.some((p) => p.done)) restoreButton.disabled = true;

    return el(
        'section',
        { class: `card papp t-${a.tone || 'none'}` },
        head,
        el('p', { class: 'papp-sentence' }, a.sentence),
        kv,
        el(
            'div',
            { class: 'papp-strip' },
            responsive(el('div', { class: 'pstrip-host' }), (width) => pointStrip(a.points, { now, width })),
            el('div', { class: 'pstrip-key faint' }, el('span', { class: 'key-dot' }), 'snapshot', el('span', { class: 'key-sq' }), 'backup'),
        ),
        progress,
        schedules,
        buttons,
    );
}

async function create(kind: string, namespace: string, object: object): Promise<string> {
    const made = await k8sdockside.create({ kind, namespace, object });
    return made.name;
}

/** The vaults worth offering, the healthy ones first. */
function vaultChoice(view: ProtectView, preferred = ''): HTMLSelectElement {
    const vaults = view.vaults.slice().sort((a, b) => (a.tone === 'ok' ? 0 : 1) - (b.tone === 'ok' ? 0 : 1));
    const s = select(
        vaults.map((v) => ({ value: v.name, label: `${v.name} · ${v.provider}${v.bucket ? ` · ${v.bucket}` : ''}${v.tone === 'ok' ? '' : ` (${v.state.toLowerCase()})`}` })),
        preferred || vaults[0]?.name || '',
    );
    return s;
}

function noVault(view: ProtectView, then: () => void): boolean {
    if (view.vaults.length) return false;
    dialog(
        'A vault comes first',
        'Every snapshot and backup writes to an AppVault: backups keep their data there, and snapshots keep the record of what they captured. Add one, then come back to this.',
        [],
        {
            label: 'Add a vault',
            run: async () => {
                setTimeout(() => vaultForm(view, then), 0);
            },
        },
    );
    return true;
}

// ----- the forms -----------------------------------------------------------------------

export function vaultForm(view: ProtectView, done: () => void): void {
    const providers: { value: Provider; label: string }[] = [
        { value: 'OntapS3', label: 'ONTAP S3' },
        { value: 'StorageGridS3', label: 'StorageGRID' },
        { value: 'GenericS3', label: 'Generic S3 (MinIO, Ceph…)' },
        { value: 'AWS', label: 'Amazon S3' },
        { value: 'Azure', label: 'Azure Blob' },
        { value: 'GCP', label: 'Google Cloud Storage' },
    ];
    const name = input(view.vaults.length ? '' : 'backup-vault', { placeholder: 'backup-vault' });
    const provider = select(providers, 'OntapS3');
    const bucket = input('', { placeholder: 'trident-protect' });
    const endpoint = input('', { placeholder: 's3.example.com' });
    const account = input('', { placeholder: 'storage account' });
    const project = input('', { placeholder: 'my-project' });
    const secure = check('Use TLS', true);
    const skip = check('Skip certificate checks', false, 'For a self-signed endpoint in a lab. Not for production.');
    const secret = input('', { placeholder: 'backup-vault-credentials' });
    const command = el('pre', { class: 'cmd' });
    const keysNote = el('span', { class: 'fld-hint' });

    const form = (): VaultForm => ({
        name: name.value.trim(),
        namespace: view.namespace,
        provider: provider.value as Provider,
        bucket: bucket.value.trim(),
        endpoint: endpoint.value.trim(),
        account: account.value.trim(),
        project: project.value.trim(),
        secure: secure.box.checked,
        skipCertValidation: skip.box.checked,
        secret: secret.value.trim() || `${name.value.trim() || 'backup-vault'}-credentials`,
    });
    const rows = {
        endpoint: field('Endpoint', endpoint, 'Host and port of the S3 service, without https://'),
        account: field('Storage account', account),
        project: field('Project ID', project),
        tls: el('div', { class: 'fld-row' }, secure.node, skip.node),
    };
    const sync = () => {
        const f = form();
        const p = f.provider;
        rows.endpoint.hidden = p === 'GCP';
        rows.account.hidden = p !== 'Azure';
        rows.project.hidden = p !== 'GCP';
        rows.tls.hidden = p === 'Azure' || p === 'GCP';
        secret.placeholder = `${f.name || 'backup-vault'}-credentials`;
        keysNote.textContent = `It needs the key${secretKeys(p).length > 1 ? 's' : ''} ${secretKeys(p)
            .map((k) => k.key)
            .join(' and ')}.`;
        command.textContent = secretCommand(f);
    };
    for (const c of [name, provider, bucket, endpoint, secret, secure.box, skip.box]) c.addEventListener('input', sync);
    provider.addEventListener('change', sync);
    sync();

    dialog(
        'Add a vault',
        `An AppVault is the object-store bucket Protect writes backups and snapshot records to. It is kept in ${view.namespace}, beside Protect.`,
        [
            field('Name', name),
            field('Provider', provider),
            field('Bucket', bucket),
            rows.endpoint,
            rows.account,
            rows.project,
            rows.tls,
            el(
                'div',
                { class: 'fld' },
                el('span', { class: 'fld-label' }, 'Credentials'),
                secret,
                keysNote,
                el('span', { class: 'fld-hint' }, 'This page cannot read or write Secrets, so make this one yourself first:'),
                command,
            ),
        ],
        {
            label: 'Add the vault',
            run: async () => {
                const f = form();
                needName(f.name, 'A name');
                need(f.bucket, 'The bucket');
                if (f.provider !== 'GCP' && f.provider !== 'Azure') need(f.endpoint, 'The endpoint');
                if (f.provider === 'Azure') need(f.account, 'The storage account');
                if (f.provider === 'GCP') need(f.project, 'The project ID');
                needName(f.secret, 'The Secret’s name');
                await create(P_VAULTS, f.namespace, vaultObject(f));
                done();
            },
        },
    );
}

/** Protect a namespace: an Application for it, and if asked, a schedule and a first backup. */
export function protectForm(view: ProtectView, namespace: string, done: () => void): void {
    const name = input(namespace);
    const withSchedule = check('Back it up every night', view.vaults.length > 0, view.vaults.length ? 'A daily schedule: keeps 7 snapshots and 14 backups, and runs once now.' : 'Add a vault first to back up.');
    if (!view.vaults.length) withSchedule.box.disabled = true;
    const vault = view.vaults.length ? vaultChoice(view) : null;
    dialog(
        `Protect ${namespace}`,
        `An Application tells Protect what to capture: here, everything in ${namespace}, its volumes and its Kubernetes objects. It is kept in ${namespace} itself.`,
        [field('Application name', name), withSchedule.node, vault ? field('Vault', vault) : null].filter(Boolean) as Node[],
        {
            label: 'Protect it',
            run: async () => {
                const app = { name: needName(name.value, 'A name'), namespace };
                await create(P_APPS, namespace, applicationObject(app.name, namespace));
                if (withSchedule.box.checked && vault) {
                    const form: ScheduleForm = { granularity: 'Daily', minute: 0, hour: 2, dayOfWeek: 0, dayOfMonth: 1, keepSnapshots: 7, keepBackups: 14, dataMover: 'Kopia', runNow: true };
                    await create(P_SCHEDULES, namespace, scheduleObject(app, vault.value, form));
                }
                done();
            },
        },
    );
}

export function pointForm(kind: 'Snapshot' | 'Backup', view: ProtectView, a: AppView, done: () => void): void {
    if (noVault(view, done)) return;
    const preferred = a.schedules.find((s) => s.vault)?.vault ?? '';
    const vault = vaultChoice(view, preferred);
    const mover = select<'Kopia' | 'Restic'>(
        [
            { value: 'Kopia', label: 'Kopia (default)' },
            { value: 'Restic', label: 'Restic' },
        ],
        'Kopia',
    );
    dialog(
        kind === 'Snapshot' ? `Snapshot ${a.name}` : `Back up ${a.name}`,
        kind === 'Snapshot'
            ? `A snapshot of every volume in ${a.namespaces.join(', ') || a.namespace}, on the array itself, and a record of the Kubernetes objects in the vault. Quick, but it is lost with the array.`
            : `A snapshot, copied to the vault: the volumes’ data and the Kubernetes objects. It survives losing the cluster and the array. Large volumes take a while; the card shows how far it has got.`,
        [field('Vault', vault), kind === 'Backup' ? field('Data mover', mover, 'How the data is copied. Kopia is Protect’s default.') : null].filter(Boolean) as Node[],
        {
            label: kind === 'Snapshot' ? 'Take the snapshot' : 'Start the backup',
            run: async () => {
                const object = kind === 'Snapshot' ? snapshotObject(a, vault.value) : backupObject(a, vault.value, mover.value as 'Kopia' | 'Restic');
                await create(kind === 'Snapshot' ? P_SNAPSHOTS : P_BACKUPS, a.namespace, object);
                done();
            },
        },
    );
}

export function scheduleForm(view: ProtectView, a: AppView, done: () => void): void {
    if (noVault(view, done)) return;
    const granularity = select<ScheduleForm['granularity']>(
        [
            { value: 'Hourly', label: 'Every hour' },
            { value: 'Daily', label: 'Every day' },
            { value: 'Weekly', label: 'Every week' },
            { value: 'Monthly', label: 'Every month' },
        ],
        'Daily',
    );
    const time = input('02:00', { type: 'time' });
    const minute = input('0', { type: 'number', min: '0', max: '59' });
    const weekday = select(
        ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => ({ value: String(i), label: d })),
        '0',
    );
    const monthday = input('1', { type: 'number', min: '1', max: '31' });
    const snaps = input('7', { type: 'number', min: '0', max: '1000' });
    const backups = input('14', { type: 'number', min: '0', max: '1000' });
    const vault = vaultChoice(view);
    const runNow = check('Run once now as well', true);
    const rows = {
        time: field('At', time, 'In the cluster’s time zone (usually UTC).'),
        minute: field('Minute past the hour', minute),
        weekday: field('On', weekday),
        monthday: field('On day', monthday),
    };
    const sync = () => {
        const g = granularity.value;
        rows.time.hidden = g === 'Hourly';
        rows.minute.hidden = g !== 'Hourly';
        rows.weekday.hidden = g !== 'Weekly';
        rows.monthday.hidden = g !== 'Monthly';
    };
    granularity.addEventListener('change', sync);
    sync();
    dialog(
        `Schedule ${a.name}`,
        'Each run takes a snapshot and, if any are kept, a backup. Older ones are deleted beyond the number kept.',
        [field('How often', granularity), rows.time, rows.minute, rows.weekday, rows.monthday, el('div', { class: 'fld-row' }, field('Keep snapshots', snaps), field('Keep backups', backups)), field('Vault', vault), runNow.node],
        {
            label: 'Add the schedule',
            run: async () => {
                const [h, m] = time.value.split(':').map(Number);
                const form: ScheduleForm = {
                    granularity: granularity.value as ScheduleForm['granularity'],
                    hour: h || 0,
                    minute: granularity.value === 'Hourly' ? Number(minute.value) || 0 : m || 0,
                    dayOfWeek: Number(weekday.value),
                    dayOfMonth: Number(monthday.value) || 1,
                    keepSnapshots: Math.max(0, Number(snaps.value) || 0),
                    keepBackups: Math.max(0, Number(backups.value) || 0),
                    dataMover: 'Kopia',
                    runNow: runNow.box.checked,
                };
                if (!form.keepSnapshots && !form.keepBackups) throw new Error('Keep at least one snapshot or one backup, or the schedule makes nothing.');
                await create(P_SCHEDULES, a.namespace, scheduleObject(a, vault.value, form));
                done();
            },
        },
    );
}

export function restoreForm(a: AppView, namespaces: string[], done: () => void, now = Date.now()): void {
    const points = a.points.filter((p) => p.done && p.archivePath);
    if (!points.length) {
        dialog(`Restore ${a.name}`, 'There is nothing to restore from: no snapshot or backup of this application has completed yet.', [], { label: 'Close', run: async () => undefined });
        return;
    }
    let chosen = points[0] as PointView;
    const list = el('div', { class: 'points', role: 'radiogroup', 'aria-label': 'Recovery point' });
    points.slice(0, 30).forEach((p, i) => {
        const radio = el('input', { type: 'radio', name: 'point', value: String(i) });
        radio.checked = i === 0;
        radio.addEventListener('change', () => {
            chosen = p;
        });
        list.append(
            el(
                'label',
                { class: 'point' },
                radio,
                el('span', { class: `pkind ${p.kind === 'Backup' ? 'is-backup' : ''}` }, p.kind),
                el('span', { class: 'mono' }, p.name),
                el('span', { class: 'faint' }, `${new Date(p.at).toLocaleString()} · ${ago(p.at, now)}${p.bytes ? ` · ${size(p.bytes)}` : ''}`),
            ),
        );
    });
    const source = a.namespaces[0] ?? a.namespace;
    const mode = select<'copy' | 'inplace'>(
        [
            { value: 'copy', label: 'Into a new namespace, beside the original' },
            { value: 'inplace', label: 'In place, over the application as it is now' },
        ],
        'copy',
    );
    const target = input(`${source}-restore`);
    const confirm = input('', { placeholder: a.name });
    const warn = el('p', { class: 'dlg-warn' }, `This replaces what is in ${a.namespaces.join(', ') || a.namespace} now with the recovery point. Anything written since then is lost. Type ${a.name} to go on.`);
    const rows = { target: field('Namespace', target, 'Made for you if it does not exist.'), confirm: field('Type the application’s name', confirm) };
    const sync = () => {
        const inplace = mode.value === 'inplace';
        rows.target.hidden = inplace;
        rows.confirm.hidden = !inplace;
        warn.hidden = !inplace;
    };
    mode.addEventListener('change', sync);
    sync();
    dialog(`Restore ${a.name}`, 'Pick a recovery point, and where it should go.', [list, field('Restore', mode), rows.target, warn, rows.confirm], {
        label: 'Restore',
        danger: true,
        run: async () => {
            const inPlace = mode.value === 'inplace';
            if (inPlace && confirm.value.trim() !== a.name) throw new Error(`Type ${a.name} to restore over it.`);
            const ns = inPlace ? source : needName(target.value, 'The namespace');
            if (!inPlace && namespaces.length && !namespaces.includes(ns)) {
                await create('namespaces', '', { apiVersion: 'v1', kind: 'Namespace', metadata: { name: ns } });
            }
            const { kind, object } = restoreObject(chosen, { inPlace, namespace: ns });
            await create(RESTORE_KINDS[kind], ns, object);
            done();
        },
    });
}

/** Deletes a recovery point through the manifest's delete action: the user types its name. */
export async function deletePoint(p: PointView): Promise<boolean> {
    try {
        await k8sdockside.run(p.kind === 'Snapshot' ? 'delete-protect-snapshot' : 'delete-protect-backup', { namespace: p.namespace, name: p.name });
        return true;
    } catch (err) {
        if (err instanceof Error && /declined/.test(err.message)) return false;
        throw err;
    }
}

export async function toggleSchedule(s: ScheduleView): Promise<void> {
    try {
        await k8sdockside.patch({ kind: P_SCHEDULES, namespace: s.namespace, name: s.name, patch: { spec: { enabled: !s.enabled } } });
    } catch (err) {
        if (!(err instanceof Error && /declined/.test(err.message))) throw err;
    }
}

// ----- lists ----------------------------------------------------------------------------

/** Recent and running snapshots, backups and restores, newest first. */
export function activity(view: ProtectView, onDelete: ((p: PointView) => void) | null, limit = 12, now = Date.now()): HTMLElement {
    type Row = { at: number; node: HTMLElement };
    const rows: Row[] = [];
    for (const p of view.points.slice(0, limit * 2)) {
        const del = onDelete && p.done ? el('button', { type: 'button', class: 'icon-btn', title: `Delete ${p.name}`, 'aria-label': `Delete ${p.name}` }, '×') : null;
        del?.addEventListener('click', (e) => {
            e.stopPropagation();
            onDelete?.(p);
        });
        const row = el(
            'li',
            { class: 'act-row' },
            el('span', { class: `act-kind t-${p.tone || 'none'}` }, icon(p.kind === 'Snapshot' ? 'snapshot' : 'cloud')),
            el('div', { class: 'act-main' }, el('div', {}, el('strong', {}, p.app || p.namespace), ' ', el('span', { class: 'faint' }, `${p.kind.toLowerCase()} · ${p.namespace}`)), p.error ? el('div', { class: 'act-error' }, p.error) : el('div', { class: 'faint mono' }, p.name)),
            !p.done && p.progress >= 0 ? el('span', { class: 'run-bar' }, el('span', { class: 'run-fill', style: `width:${Math.round(p.progress * 100)}%` })) : null,
            pill(p.state, p.tone),
            el('span', { class: 'faint act-age' }, ago(p.at, now)),
            del,
        );
        clickable(row, () => void k8sdockside.open({ kind: p.kind === 'Snapshot' ? P_SNAPSHOTS : P_BACKUPS, namespace: p.namespace, name: p.name }), `${p.kind} ${p.name}`);
        rows.push({ at: p.at, node: row });
    }
    for (const r of view.restores.slice(0, limit)) {
        const row = el(
            'li',
            { class: 'act-row' },
            el('span', { class: `act-kind t-${r.tone || 'none'}` }, icon('mirror')),
            el('div', { class: 'act-main' }, el('div', {}, el('strong', {}, r.inPlace ? 'Restore in place' : `Restore into ${r.to}`), ' ', el('span', { class: 'faint' }, `from ${r.from}`)), r.error ? el('div', { class: 'act-error' }, r.error) : el('div', { class: 'faint mono' }, r.name)),
            pill(r.state, r.tone),
            el('span', { class: 'faint act-age' }, ago(r.at, now)),
        );
        clickable(row, () => void k8sdockside.open({ kind: RESTORE_KINDS[r.kind], namespace: r.namespace, name: r.name }), r.name);
        rows.push({ at: r.at, node: row });
    }
    rows.sort((x, y) => y.at - x.at);
    if (!rows.length) return nothing('Nothing yet. Snapshots, backups and restores appear here as they run.', 'clock');
    return el('ul', { class: 'act' }, ...rows.slice(0, limit).map((r) => r.node));
}

export function vaultCards(view: ProtectView): HTMLElement {
    if (!view.vaults.length) return nothing('No vault yet. Backups need one, and so does every snapshot’s record.', 'cloud');
    return el(
        'div',
        { class: 'vaults' },
        ...view.vaults.map((v) => {
            const c = el(
                'div',
                { class: `vault t-${v.tone || 'none'}` },
                el('span', { class: 'vault-icon' }, icon('cloud')),
                el(
                    'div',
                    { class: 'vault-main' },
                    el('div', {}, el('strong', {}, v.name), ' ', el('span', { class: 'faint' }, v.provider)),
                    el('div', { class: 'mono faint' }, [v.bucket, v.endpoint].filter(Boolean).join(' @ ')),
                    v.error ? el('div', { class: 'act-error' }, v.error) : el('div', { class: 'faint' }, `${plural(v.points, 'recovery point')}${v.secrets.length ? ` · credentials from ${v.secrets.join(', ')}` : ''}`),
                ),
                pill(v.state, v.tone),
            );
            return clickable(c, () => void k8sdockside.open({ kind: P_VAULTS, namespace: v.namespace, name: v.name }), v.name);
        }),
    );
}

export { dialog, replace };
