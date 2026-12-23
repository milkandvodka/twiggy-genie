import { expect, test } from 'vitest';
import { schedule, statusAt } from '@/lib/simulator';

const placed = new Date('2026-12-24T12:00:00Z');
const plan = schedule(placed, { prep: 20, travel: 15 }, 1);
const at = (minutes: number) => new Date(placed.getTime() + minutes * 60_000);

test.each([
  [0, 'PLACED'], [0.99, 'PLACED'], [1, 'ACCEPTED'], [2, 'PREPARING'], [19.9, 'PREPARING'],
  [20, 'OUT_FOR_DELIVERY'], [34.9, 'OUT_FOR_DELIVERY'], [35, 'DELIVERED'], [10_000, 'DELIVERED'],
])('after %d minutes the order is %s', (minutes, status) => {
  expect(statusAt({ ...plan, cancelled_at: null }, at(minutes))).toBe(status);
});

test('delivery happens exactly at the promised ETA', () => {
  expect(plan.delivered_at).toEqual(at(35));
});

test('speed divides every wait', () => {
  const fast = schedule(placed, { prep: 20, travel: 15 }, 15);
  expect(fast.delivered_at.getTime() - placed.getTime()).toBe((35 * 60_000) / 15);
});

test('a cancelled order stays cancelled', () => {
  expect(statusAt({ ...plan, cancelled_at: at(3) }, at(100))).toBe('CANCELLED');
});
