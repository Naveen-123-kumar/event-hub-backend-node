import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyCouponDiscount } from "../../customer/customer.service";

describe("applyCouponDiscount", () => {
  it("applies 10% with a ₹500 cap", () => {
    const small = applyCouponDiscount(1000, { percentOff: 10, maxDiscountAmount: 500 });
    assert.equal(small.discount, 100);
    assert.equal(small.finalAmount, 900);

    const large = applyCouponDiscount(10_000, { percentOff: 10, maxDiscountAmount: 500 });
    assert.equal(large.discount, 500);
    assert.equal(large.finalAmount, 9500);
  });

  it("never discounts below zero", () => {
    const result = applyCouponDiscount(50, { percentOff: 100, maxDiscountAmount: 500 });
    assert.equal(result.discount, 50);
    assert.equal(result.finalAmount, 0);
  });
});
