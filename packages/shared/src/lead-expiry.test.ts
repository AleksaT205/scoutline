import { describe, expect, it } from "vitest";
import { expiryReason } from "./lead-expiry";

const NOW = Date.parse("2026-12-15T08:00:00Z");
const d = (days: number) => new Date(NOW + days * 86_400_000);
const lead = (over: Partial<Parameters<typeof expiryReason>[0]> = {}) => ({ leadType: "project", source: "hn", deadline: null, postedAt: d(-3), createdAt: d(-3), ...over });

describe("istek leadova", () => {
  it("rok prošao → ne važi; rok u budućnosti → važi ma koliko star", () => {
    expect(expiryReason(lead({ leadType: "tender", deadline: d(-2) }), NOW)).toMatch(/^Deadline passed on 2026-12-13/);
    expect(expiryReason(lead({ leadType: "tender", deadline: d(-0.5) }), NOW)).toBeNull(); // dan rezerve
    expect(expiryReason(lead({ leadType: "tender", deadline: d(20), postedAt: d(-200) }), NOW)).toBeNull();
  });
  it("bez roka: granica zavisi od vrste i izvora", () => {
    expect(expiryReason(lead({ source: "freelancer", postedAt: d(-15) }), NOW)).toMatch(/Posted 15 days ago/);
    expect(expiryReason(lead({ source: "freelancer", postedAt: d(-10) }), NOW)).toBeNull();
    expect(expiryReason(lead({ postedAt: d(-20) }), NOW)).toBeNull();
    expect(expiryReason(lead({ postedAt: d(-31) }), NOW)).not.toBeNull();
    expect(expiryReason(lead({ leadType: "hiring_signal", postedAt: d(-31) }), NOW)).not.toBeNull();
    expect(expiryReason(lead({ leadType: "intent", postedAt: d(-40) }), NOW)).toBeNull();
    expect(expiryReason(lead({ leadType: "tender", postedAt: d(-50) }), NOW)).toBeNull();
    expect(expiryReason(lead({ leadType: "tender", postedAt: d(-61) }), NOW)).not.toBeNull();
  });
  it("bez datuma objave gleda kad smo ga videli", () => {
    expect(expiryReason(lead({ postedAt: null, createdAt: d(-40) }), NOW)).not.toBeNull();
  });
});
