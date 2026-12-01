import { EventEmitter } from 'node:events';

export interface RfiChangeEvent {
  type: 'rfi_changed';
  rfiId: number;
  packageId: number;
  status: string;
}

class AppEventBus extends EventEmitter {}

export const eventBus = new AppEventBus();
eventBus.setMaxListeners(100);

export function emitRfiChanged(payload: Omit<RfiChangeEvent, 'type'>): void {
  eventBus.emit('rfi_changed', {
    type: 'rfi_changed',
    ...payload,
  } satisfies RfiChangeEvent);
}

