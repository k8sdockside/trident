// The pieces a form is built from, and the dialog it is shown in. The app asks
// again before anything is made: the form is where the choices are made, the
// app's question is where the object is shown and agreed to.

import { validName } from '../model/protect.js';
import { el } from './dom.js';

// ----- the dialog -----------------------------------------------------------------------

/**
 * A form over the page. The app asks again before anything is made -- this is
 * where the choices are made, that is where the object is shown and agreed to.
 */
export function dialog(title: string, intro: string, body: Node[], submit: { label: string; danger?: boolean; run: () => Promise<boolean | void> }): void {
    const error = el('p', { class: 'dlg-error', role: 'alert' });
    const go = el('button', { type: 'submit', class: `btn btn-primary${submit.danger ? ' btn-danger' : ''}` }, submit.label);
    const cancel = el('button', { type: 'button', class: 'btn' }, 'Cancel');
    const form = el(
        'form',
        { class: 'dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        el('h2', {}, title),
        intro ? el('p', { class: 'note' }, intro) : null,
        ...body,
        error,
        el('div', { class: 'dlg-buttons' }, cancel, go),
    );
    const scrim = el('div', { class: 'scrim' }, form);
    const close = () => {
        scrim.remove();
        removeEventListener('keydown', onKey);
    };
    const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') close();
    };
    cancel.addEventListener('click', close);
    scrim.addEventListener('click', (e) => {
        if (e.target === scrim) close();
    });
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        error.textContent = '';
        go.disabled = true;
        submit
            .run()
            .then((keepOpen) => {
                if (keepOpen !== true) close();
            })
            .catch((err: unknown) => {
                const message = err instanceof Error ? err.message : String(err);
                // Saying no in the app's own question is not a failure.
                if (!/declined/.test(message)) error.textContent = message;
            })
            .finally(() => {
                go.disabled = false;
            });
    });
    addEventListener('keydown', onKey);
    document.body.append(scrim);
    (form.querySelector('input, select') as HTMLElement | null)?.focus();
}

export function field(label: string, control: HTMLElement, hint = ''): HTMLElement {
    return el('label', { class: 'fld' }, el('span', { class: 'fld-label' }, label), control, hint ? el('span', { class: 'fld-hint' }, hint) : null);
}

export function input(value: string, attrs: Record<string, string> = {}): HTMLInputElement {
    const i = el('input', { type: 'text', value, spellcheck: 'false', autocomplete: 'off', ...attrs });
    return i;
}

export function select<T extends string>(options: { value: T; label: string }[], value: T): HTMLSelectElement {
    const s = el('select', {});
    for (const o of options) {
        const opt = el('option', { value: o.value }, o.label);
        if (o.value === value) opt.selected = true;
        s.append(opt);
    }
    return s;
}

export function check(label: string, on: boolean, hint = ''): { node: HTMLElement; box: HTMLInputElement } {
    const box = el('input', { type: 'checkbox' });
    box.checked = on;
    return { node: el('label', { class: 'fld fld-check' }, box, el('span', {}, label), hint ? el('span', { class: 'fld-hint' }, hint) : null), box };
}

export function need(value: string, what: string): string {
    const v = value.trim();
    if (!v) throw new Error(`${what} is needed.`);
    return v;
}

export function needName(value: string, what: string): string {
    const v = need(value, what);
    if (!validName(v)) throw new Error(`${what} must be lowercase letters, digits and dashes, and start and end with a letter or digit.`);
    return v;
}
