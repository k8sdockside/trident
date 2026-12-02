// Numbers, the way storage needs them written.

export type Tone = 'ok' | 'warn' | 'error' | 'info' | '';

const BINARY: Record<string, number> = { Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, Pi: 1024 ** 5, Ei: 1024 ** 6 };
const DECIMAL: Record<string, number> = { k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18, m: 1e-3 };

/**
 * A Kubernetes quantity in bytes: `10Gi`, `500M`, `1073741824`. Trident's own
 * sizes are plain byte strings, which this reads too. Anything unreadable is
 * 0 -- never NaN, which would poison every sum it lands in.
 */
export function quantity(value: string | number | undefined | null): number {
    if (value === undefined || value === null || value === '') return 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    const match = /^\s*([0-9.]+(?:[eE][+-]?[0-9]+)?)\s*([A-Za-z]*)\s*$/.exec(value);
    if (!match) return 0;
    const n = Number(match[1]);
    if (!Number.isFinite(n)) return 0;
    const suffix = match[2] ?? '';
    if (suffix === '') return n;
    if (suffix in BINARY) return n * (BINARY[suffix] ?? 1);
    if (suffix in DECIMAL) return n * (DECIMAL[suffix] ?? 1);
    // Trident and ONTAP also write "100GB"/"1TB" in limitVolumeSize.
    const loose = suffix.replace(/B$/i, '');
    if (`${loose}i` in BINARY) return n * (BINARY[`${loose}i`] ?? 1);
    return 0;
}

/** Bytes, written binary the way Kubernetes and ONTAP both do: 1.5 TiB. */
export function size(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    const digits = value >= 100 || unit === 0 ? 0 : value >= 10 ? 1 : 2;
    return `${value.toFixed(digits).replace(/\.0+$/, '')} ${units[unit]}`;
}

/** A part of a whole, 0-100, and 0 rather than NaN for an empty whole. */
export function percent(part: number, whole: number): number {
    if (!(whole > 0)) return 0;
    return Math.max(0, Math.min(100, (part / whole) * 100));
}

/** "1 volume", "3 volumes". */
export function plural(n: number, word: string, many = `${word}s`): string {
    return `${n} ${n === 1 ? word : many}`;
}

/** A large count, shortened: 1.2k. */
export function compact(n: number): string {
    if (n < 1000) return String(n);
    if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}k`;
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}
