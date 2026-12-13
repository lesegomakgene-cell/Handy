import { describe, expect, it } from "vitest";
import {
  internationalZa,
  smsLink,
  whatsappLink,
} from "../../src/lib/messaging";

describe("internationalZa", () => {
  it("turns local numbers into the international form", () => {
    expect(internationalZa("082 123 4567")).toBe("27821234567");
    expect(internationalZa("+27 82 123 4567")).toBe("27821234567");
    expect(internationalZa("0027821234567")).toBe("27821234567");
    expect(internationalZa("(071) 555-0199")).toBe("27715550199");
  });
  it("rejects numbers that aren't phone numbers", () => {
    expect(internationalZa("")).toBeNull();
    expect(internationalZa(undefined)).toBeNull();
    expect(internationalZa("082 123")).toBeNull();
    expect(internationalZa("+27 82 123 45678")).toBeNull();
  });
  it("keeps other countries' numbers", () => {
    expect(internationalZa("+263 77 123 4567")).toBe("263771234567");
  });
});

describe("message links", () => {
  it("prefills WhatsApp and SMS", () => {
    expect(whatsappLink("0821234567", "Sawubona, unjani?")).toBe(
      "https://wa.me/27821234567?text=Sawubona%2C%20unjani%3F",
    );
    expect(smsLink("0821234567", "Hamba kahle")).toBe(
      "sms:+27821234567?body=Hamba%20kahle",
    );
  });
  it("still opens the app without a number", () => {
    expect(whatsappLink(undefined, "a")).toBe("https://wa.me/?text=a");
    expect(smsLink("bad", "a")).toBe("sms:?body=a");
  });
});
