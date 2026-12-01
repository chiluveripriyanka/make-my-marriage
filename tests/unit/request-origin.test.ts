import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/server/database", () => ({ connectToDatabase: vi.fn() }));
vi.mock("@/server/auth/models", () => ({ LimitModel: {} }));
import { checkOrigin } from "@/server/auth/request";

afterEach(() => vi.unstubAllEnvs());
const request = (url: string, origin?: string, headers: Record<string, string> = {}) =>
  new Request(url, { method: "POST", headers: { ...headers, ...(origin === undefined ? {} : { origin }) } });

describe("request origin checks", () => {
  it("allows the configured origin in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://wedding.example");
    expect(() => checkOrigin(request("https://wedding.example/api/guests", "https://wedding.example"))).not.toThrow();
  });
  it.each(["localhost", "127.0.0.1", "[::1]"])("allows a same-origin alternate development port on %s", host => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    expect(() => checkOrigin(request(`http://${host}:3001/api/guests`, `http://${host}:3001`))).not.toThrow();
  });
  it.each([undefined, "null", "https://attacker.example", "http://localhost:3002"])("rejects missing or unrelated origins in development: %s", origin => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    expect(() => checkOrigin(request("http://localhost:3001/api/guests", origin))).toThrow("Request origin not allowed");
  });
  it("does not use the development exception in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    expect(() => checkOrigin(request("http://localhost:3001/api/guests", "http://localhost:3001"))).toThrow("Request origin not allowed");
  });
  it("rejects non-loopback and forged forwarded origins", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    expect(() => checkOrigin(request("https://attacker.example/api/guests", "https://attacker.example"))).toThrow();
    expect(() => checkOrigin(request("http://localhost:3001/api/guests", "https://attacker.example", { "x-forwarded-host": "attacker.example", "x-forwarded-proto": "https" }))).toThrow();
  });
});
