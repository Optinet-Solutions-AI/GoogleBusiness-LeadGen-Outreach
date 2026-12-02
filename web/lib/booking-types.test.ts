import { describe, expect, it } from "vitest";
import { bookingType, isIndependent } from "./booking-types";

describe("bookingType", () => {
  it("maps everyday words to Booking.com property types", () => {
    expect(bookingType("B&B")).toBe("Bed and breakfasts");
    expect(bookingType("bed and breakfast")).toBe("Bed and breakfasts");
    expect(bookingType("inns")).toBe("Bed and breakfasts");
    expect(bookingType("guest houses")).toBe("Guest houses");
    expect(bookingType("vacation rentals")).toBe("Holiday homes");
    expect(bookingType("cabins")).toBe("Holiday homes");
    expect(bookingType("boutique hotel")).toBe("Hotels");
    expect(bookingType("Motels")).toBe("Motels");
  });
  it("is null for something Booking.com doesn't list", () => {
    expect(bookingType("plumber")).toBeNull();
    expect(bookingType("")).toBeNull();
  });
});

describe("isIndependent", () => {
  it("leaves out chains by name or head-office email (the Knoxville test run)", () => {
    expect(isIndependent({ name: "Marriott Knoxville Downtown", email: "customer.care@marriott.com" })).toBe(false);
    expect(isIndependent({ name: "Cumberland House Knoxville, Tapestry Collection", email: "hiltonhonors@hilton.com" })).toBe(false);
    expect(isIndependent({ name: "The Oliver Hotel", email: "reservations@redroof.com" })).toBe(false);
  });
  it("leaves out a management company with many listings", () => {
    expect(isIndependent({ name: "Loft in the Heart of Dtwn Knoxville", email: "travel@evolve.com", managed: 323 })).toBe(false);
    expect(isIndependent({ name: "Cozy Cabin", email: "host@gmail.com", managed: 12 })).toBe(false);
  });
  it("keeps a small independent place", () => {
    expect(isIndependent({ name: "Hibiscus Inn", email: "stay@hibiscusinn.com" })).toBe(true);
    expect(isIndependent({ name: "Maple Leaf Bed & Breakfast", email: "stay@mapleleafbnb.com", managed: 1 })).toBe(true);
    expect(isIndependent({ name: "Riverside Guest House", email: null, managed: null })).toBe(true);
  });
});
