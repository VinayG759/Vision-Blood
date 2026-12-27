export function wakeSound(): void;
export function beep(frequency: number, seconds?: number, after?: number, volume?: number): void;
export function ring(tones: () => void, everyMs: number): void;
export function stopRinging(): void;
