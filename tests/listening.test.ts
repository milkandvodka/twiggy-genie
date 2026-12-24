import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { untilQuiet } from '@/components/useListening';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('listening ends by itself soon after the last word', () => {
  const quiet = vi.fn();
  const words = untilQuiet(quiet);
  for (let i = 0; i < 5; i++) {
    vi.advanceTimersByTime(2000); // someone who keeps talking isn't cut off
    words.heard();
  }
  expect(quiet).not.toHaveBeenCalled();
  vi.advanceTimersByTime(3000);
  expect(quiet).toHaveBeenCalledExactlyOnceWith(true);
});
test('someone who hasn’t said anything yet gets longer, and is told', () => {
  const quiet = vi.fn();
  untilQuiet(quiet);
  vi.advanceTimersByTime(9000);
  expect(quiet).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(quiet).toHaveBeenCalledExactlyOnceWith(false);
});
test('nothing happens after it was stopped by hand', () => {
  const quiet = vi.fn();
  untilQuiet(quiet).cancel();
  vi.advanceTimersByTime(60_000);
  expect(quiet).not.toHaveBeenCalled();
});
