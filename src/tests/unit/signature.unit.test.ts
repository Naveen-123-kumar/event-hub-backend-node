import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  razorpayCheckoutSignature,
  signaturesMatch,
} from "../../integrations/razorpay/signature";

describe("razorpay signatures", () => {
  it("accepts the checkout signature for the same order and payment", () => {
    const signature = razorpayCheckoutSignature("order_1", "pay_1", "secret");
    assert.equal(signaturesMatch(signature, signature), true);
  });

  it("rejects a signature that was not produced with the secret", () => {
    const signature = razorpayCheckoutSignature("order_1", "pay_1", "secret");
    const other = razorpayCheckoutSignature("order_1", "pay_1", "other");
    assert.equal(signaturesMatch(signature, other), false);
    assert.equal(signaturesMatch(signature, "demo_ok"), false);
  });
});