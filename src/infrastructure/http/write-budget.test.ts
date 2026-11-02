import { expect, it } from 'vitest';
import { WriteBudget } from './write-budget';

it('bounds writes per client and admits clients again after the window expires', () => {
  let now = 1000;
  const budget = new WriteBudget(2, () => now);
  expect(budget.consume('one')).toBe(0);
  expect(budget.consume('one')).toBe(0);
  expect(budget.consume('one')).toBe(60);
  expect(budget.consume('two')).toBe(0);
  now += 60_000;
  expect(budget.consume('one')).toBe(0);
});

it('bounds aggregate writes and refuses new clients without growing its client inventory', () => {
  const budget = new WriteBudget(2, () => 0, 3, 2);
  expect(budget.consume('one')).toBe(0);
  expect(budget.consume('two')).toBe(0);
  expect(budget.consume('three')).toBe(60);
  expect(budget.consume('one')).toBe(0);
  expect(budget.consume('two')).toBe(60);
});

it('supports an explicit disabled budget for isolated capacity measurements', () => {
  const budget = new WriteBudget(0);
  for (let i = 0; i < 5000; i++) {
    expect(budget.consume(String(i))).toBe(0);
  }
});
