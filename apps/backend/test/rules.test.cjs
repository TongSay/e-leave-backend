const { grant, rollover } = require("../dist/benefits.js");
test("monthly accrual never grants beyond entitlement", () => {
  expect(grant(18, true, 3)).toBe(4.5);
  expect(grant(18, true, 12)).toBe(18);
  expect(grant(15, false, 1)).toBe(15);
});
test("rollover capped and unused amount expires", () => {
  expect(rollover(10, 4, 3, 3, 2)).toBe(4);
  expect(rollover(10, 4, 3, 4, 2)).toBe(2);
  expect(rollover(-1, 4, 3, 2, 0)).toBe(0);
});
