// Provisioned capacity over time, from the creation stamps alone.
//
// Without a Prometheus there is still a history in the cluster: every volume
// knows when its claim was made. Summing sizes in creation order gives the
// growth curve of what exists today -- not a record of what was deleted along
// the way, which the chart says in words.

import type { BackendView, VolumeView } from './inventory.js';

export interface GrowthSeries {
    key: string;
    name: string;
    color: number;
    /** Cumulative bytes at each sample. */
    values: number[];
}

export interface Growth {
    /** Sample times, ms since the epoch, oldest first. */
    times: number[];
    series: GrowthSeries[];
    total: number;
}

/**
 * Stacked cumulative capacity, one series per backend, sampled evenly from
 * the first volume to `now`. More than `max` backends fold into "Other" --
 * a ninth colour would have to be invented, and two that look alike are
 * worse than one honest "Other".
 */
export function growth(volumes: VolumeView[], backends: BackendView[], now = Date.now(), samples = 72, max = 7): Growth {
    const dated = volumes
        .map((v) => ({ v, t: Date.parse(v.created) }))
        .filter((d) => Number.isFinite(d.t))
        .sort((a, b) => a.t - b.t);
    if (dated.length === 0) return { times: [], series: [], total: 0 };

    const start = dated[0]?.t ?? now;
    const span = Math.max(now - start, 60_000);
    // A little air before the first volume, so the curve does not start on the axis edge.
    const from = start - span * 0.02;
    const times = Array.from({ length: samples }, (_, i) => from + ((now - from) * i) / (samples - 1));

    const ranked = [...backends].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    const kept = new Set(ranked.slice(0, backends.length > max ? max - 1 : max).map((b) => b.key));
    const series = new Map<string, GrowthSeries>();
    for (const b of backends) {
        if (kept.has(b.key) && b.volumes.length > 0) series.set(b.key, { key: b.key, name: b.name, color: b.color, values: new Array(samples).fill(0) });
    }
    const other: GrowthSeries = { key: 'other', name: 'Other backends', color: 7, values: new Array(samples).fill(0) };
    const orphan: GrowthSeries = { key: 'none', name: 'No backend', color: 7, values: new Array(samples).fill(0) };

    for (const { v, t } of dated) {
        const target = series.get(v.backendKey) ?? (v.backendKey ? other : orphan);
        for (let i = 0; i < samples; i++) if ((times[i] ?? 0) >= t) target.values[i] = (target.values[i] ?? 0) + v.bytes;
    }

    const list = [...series.values()].sort((a, b) => a.color - b.color);
    if (other.values.some((x) => x > 0)) list.push(other);
    if (orphan.values.some((x) => x > 0)) list.push(orphan);
    return { times, series: list, total: dated.reduce((n, d) => n + d.v.bytes, 0) };
}

/** How much was added in the last `days` days, of what exists now. */
export function addedSince(volumes: VolumeView[], days: number, now = Date.now()): { bytes: number; count: number } {
    const cut = now - days * 86_400_000;
    let bytes = 0;
    let count = 0;
    for (const v of volumes) {
        const t = Date.parse(v.created);
        if (Number.isFinite(t) && t >= cut) {
            bytes += v.bytes;
            count++;
        }
    }
    return { bytes, count };
}
