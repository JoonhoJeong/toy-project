const BUS_LENGTH_M = 12;

export function formatDiameter(minM: number, maxM: number): string {
  const digits = maxM < 10 ? 1 : 0;
  return `${minM.toFixed(digits)}–${maxM.toFixed(digits)} m`;
}

export function formatVelocity(kps: number): string {
  return `${kps.toFixed(2)} km/s`;
}

export function formatDistance(ld: number, km: number): string {
  const thousandKm = Math.round(km / 1000).toLocaleString("en-US");
  return `${ld.toFixed(2)} LD (${thousandKm}천 km)`;
}

export function formatUtc(iso: string | null): string {
  if (!iso) return "정보 없음";
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export function busComparison(minM: number, maxM: number): string {
  const ratio = (minM + maxM) / 2 / BUS_LENGTH_M;
  if (ratio >= 1) return `시내버스 약 ${ratio.toFixed(1)}대를 이은 길이`;
  return `시내버스 길이의 약 ${Math.round(ratio * 100)}%`;
}
