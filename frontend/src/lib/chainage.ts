const CHAINAGE_REGEX = /^(\d+)\+(\d{3})$/;

export function parseChainage(input: string): number {
  const match = CHAINAGE_REGEX.exec(input.trim());
  if (!match) {
    throw new Error(`Invalid chainage "${input}". Expected format km+mmm (e.g. 12+300)`);
  }
  return Number(match[1]) * 1000 + Number(match[2]);
}

export function formatChainage(metres: number): string {
  const km = Math.floor(metres / 1000);
  const m = metres % 1000;
  return `${km}+${String(m).padStart(3, '0')}`;
}

export function formatRange(startM: number, endM: number): string {
  return `${formatChainage(startM)} – ${formatChainage(endM)}`;
}

export function formatRfiNo(rfiNo: string, revision: number): string {
  return revision > 0 ? `${rfiNo}/R${revision}` : rfiNo;
}

export function formatIST(date: string | Date | null | undefined): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d) + ' IST'
  );
}
