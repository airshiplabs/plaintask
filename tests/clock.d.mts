export function pinnedInstant(): number | null;
export function freezeNow(): number;
export function clockAnchor(): number;
export function dayFromToday(days: number, at?: number): string;
export function applyFrozenDate(target: typeof globalThis, at: number): void;
export function pageClockSource(at: number): string;
