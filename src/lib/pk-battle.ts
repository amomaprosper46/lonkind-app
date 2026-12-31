/**
 * Lonkind Live 1v1 PK Battle Engine (Pure Logic)
 * ==============================================
 * Pure, deterministic helpers for real-time Firestore-synced 1v1 Live PK Battles
 * (tug-of-war bar percentages, 2X final-minute booster math, winner determination,
 * and synced countdown clocks across host & viewers).
 */

export type PkSide = 'host1' | 'host2';

export interface PkBattleState {
  active: boolean;
  battleId: string;
  host1Uid: string;
  host1Name: string;
  host1Avatar: string;
  host1Score: number;
  host2Uid: string;
  host2Name: string;
  host2Avatar: string;
  host2Score: number;
  durationSec: number;
  startedAtMs: number;
  endsAtMs: number;
  boosterForced?: boolean;
  winnerSide?: PkSide | 'draw' | null;
  penaltyText?: string | null;
}

export const PK_ROUND_PRESETS = [
  { id: 'blitz_3m', label: '3 Min Blitz', durationSec: 180 },
  { id: 'main_5m', label: '5 Min Main Event', durationSec: 300 },
] as const;

export function getPkRemainingSeconds(battle: PkBattleState | null | undefined, nowMs = Date.now()): number {
  if (!battle || !battle.active) return 0;
  return Math.max(0, Math.ceil((battle.endsAtMs - nowMs) / 1000));
}

export function isPkDoublePointsActive(battle: PkBattleState | null | undefined, nowMs = Date.now()): boolean {
  if (!battle || !battle.active) return false;
  const remaining = getPkRemainingSeconds(battle, nowMs);
  if (remaining <= 0) return false;
  return Boolean(battle.boosterForced) || remaining <= 60;
}

export function computePkPoints(baseCoins: number, doublePointsActive: boolean): number {
  const safeCoins = Math.max(0, Math.floor(Number(baseCoins) || 0));
  return doublePointsActive ? safeCoins * 2 : safeCoins;
}

export function computePkHost1BarPercent(host1Score: number, host2Score: number): number {
  const s1 = Math.max(0, Number(host1Score) || 0);
  const s2 = Math.max(0, Number(host2Score) || 0);
  const total = s1 + s2;
  if (total <= 0) return 50;
  return Math.max(10, Math.min(90, Math.round((s1 / total) * 100)));
}

export function determinePkWinner(host1Score: number, host2Score: number): PkSide | 'draw' {
  const s1 = Math.max(0, Number(host1Score) || 0);
  const s2 = Math.max(0, Number(host2Score) || 0);
  if (s1 > s2) return 'host1';
  if (s2 > s1) return 'host2';
  return 'draw';
}

export function formatPkClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}
