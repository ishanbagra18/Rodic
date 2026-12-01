export interface Clock {
  now(): Date;
}

let clockOffsetMs = 0;

const systemClock: Clock = {
  now: () => new Date(Date.now() + clockOffsetMs),
};

let currentClock: Clock = systemClock;

export function getClock(): Clock {
  return currentClock;
}

export function setClock(clock: Clock): void {
  currentClock = clock;
}

export function setClockOffsetMs(offsetMs: number): void {
  clockOffsetMs = offsetMs;
}

export function setSimulatedNow(targetDate: Date): void {
  clockOffsetMs = targetDate.getTime() - Date.now();
}

export function getClockOffsetMs(): number {
  return clockOffsetMs;
}

export function resetClock(): void {
  clockOffsetMs = 0;
  currentClock = systemClock;
}

export function now(): Date {
  return currentClock.now();
}

export function formatIST(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return `${formatted} IST`;
}

export function formatTimeIST(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return `${formatted} IST`;
}
