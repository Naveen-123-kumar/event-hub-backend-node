import { connectDatabase } from "../config/database";
import { Coupon } from "../customer/customer.model";

async function seedPromoCodes() {
  await connectDatabase();

  const code = "EH_TEST10";
  const coupon = await Coupon.findOneAndUpdate(
    { code },
    {
      $set: {
        code,
        description: "EventHub test promo — 10% off (max ₹500). Dev/staging only.",
        percentOff: 10,
        amountOff: undefined,
        active: true,
        maxRedemptions: 100,
        perCustomerLimit: 2,
        minOrderAmount: 100,
        maxDiscountAmount: 500,
        expiresAt: new Date("2027-12-31T23:59:59.000Z"),
        environments: ["development", "staging"],
        organizationId: undefined,
      },
      $setOnInsert: {
        redeemedCount: 0,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  console.log("Seeded promo code:", {
    code: coupon.code,
    percentOff: coupon.percentOff,
    minOrderAmount: coupon.minOrderAmount,
    maxDiscountAmount: coupon.maxDiscountAmount,
    maxRedemptions: coupon.maxRedemptions,
    perCustomerLimit: coupon.perCustomerLimit,
    expiresAt: coupon.expiresAt,
    environments: coupon.environments,
    active: coupon.active,
    redeemedCount: coupon.redeemedCount,
  });

  process.exit(0);
}

seedPromoCodes().catch((error) => {
  console.error(error);
  process.exit(1);
});
