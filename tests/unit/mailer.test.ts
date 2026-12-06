import { describe, expect, it } from "vitest";
import { isDemoOrReservedEmail } from "@/lib/mail/mailer";

describe("isDemoOrReservedEmail", () => {
  it("blocks seeded demo @example.com and RFC 2606/6761 reserved domains", () => {
    expect(isDemoOrReservedEmail("admin@example.com")).toBe(true);
    expect(isDemoOrReservedEmail("SUPERVISOR1@EXAMPLE.COM")).toBe(true);
    expect(isDemoOrReservedEmail("employee1@example.org")).toBe(true);
    expect(isDemoOrReservedEmail("resident1@example.net")).toBe(true);
    expect(isDemoOrReservedEmail("user@company.test")).toBe(true);
    expect(isDemoOrReservedEmail("user@app.invalid")).toBe(true);
    expect(isDemoOrReservedEmail("user@sub.example")).toBe(true);
    expect(isDemoOrReservedEmail("user@localhost")).toBe(true);
  });

  it("allows real user email domains", () => {
    expect(isDemoOrReservedEmail("moaz@gmail.com")).toBe(false);
    expect(isDemoOrReservedEmail("hr@nezam-company.com")).toBe(false);
  });
});
