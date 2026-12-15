import { afterEach, expect, it, vi } from "vitest";
import { createLocationSharing, locationFix, parseTrackingReport, trackingFreshness, trackingMapPoints, watchLocation, type LocationFix } from "@/lib/liveTracking";

const now = Date.parse("2026-12-16T12:00:00Z");
const position = (latitude = 45.5, longitude = -122.65, accuracy = 12, timestamp = now): GeolocationPosition => ({
  coords: { latitude, longitude, accuracy, altitude: null, altitudeAccuracy: null, heading: null, speed: null, toJSON: () => ({}) },
  timestamp, toJSON: () => ({}),
});
const fakeGps = () => {
  let fix!: PositionCallback;
  let fail!: PositionErrorCallback;
  const gps = {
    watchPosition: vi.fn((success: PositionCallback, error?: PositionErrorCallback | null) => { fix = success; fail = error!; return 7; }),
    clearWatch: vi.fn(),
  };
  return { gps, fix: (p = position()) => fix(p), fail: (code: number) => fail({ code, message: "device error", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }) };
};
afterEach(() => vi.restoreAllMocks());

it("validates coordinate, accuracy and device-time boundaries before publishing", () => {
  expect(locationFix(position(90, 180, 10000, now - 60000), now)).toEqual({
    latitude: 90, longitude: 180, accuracy_m: 10000, observed_at: "2026-12-16T11:59:00.000Z",
  });
  expect(() => locationFix(position(90.001), now)).toThrow("coordinates");
  expect(() => locationFix(position(0, 180.001), now)).toThrow("coordinates");
  for (const accuracy of [-1, 10001, NaN, Infinity]) expect(() => locationFix(position(0, 0, accuracy), now)).toThrow("accuracy");
  expect(() => locationFix(position(NaN), now)).toThrow("coordinates");
  for (const time of [now - 60001, now + 30001, NaN]) expect(() => locationFix(position(0, 0, 1, time), now)).toThrow("time");
});

it("uses exact stale/expiry thresholds and hides expired positions", () => {
  const point = { observed_at: new Date(now).toISOString(), expires_at: new Date(now + 300000).toISOString() };
  expect(trackingFreshness(point, now + 59999)).toBe("live");
  expect(trackingFreshness(point, now + 60000)).toBe("stale");
  expect(trackingFreshness(point, now + 299999)).toBe("stale");
  expect(trackingFreshness(point, now + 300000)).toBe("expired");
  expect(() => trackingFreshness({ ...point, observed_at: "bad" }, now)).toThrow("time");
});

it("throttles GPS to one update per ten seconds and clears the device watch", async () => {
  const fake = fakeGps(), publish = vi.fn(async () => {}), error = vi.fn();
  let clock = now;
  const stop = watchLocation(fake.gps, publish, error, () => clock);
  fake.fix(); await Promise.resolve();
  clock += 9999; fake.fix(position(45.6, -122.65, 12, clock));
  expect(publish).toHaveBeenCalledTimes(1);
  clock++; fake.fix(position(45.6, -122.65, 12, clock)); await Promise.resolve();
  expect(publish).toHaveBeenCalledTimes(2);
  stop(); stop(); fake.fix();
  expect(fake.gps.clearWatch).toHaveBeenCalledExactlyOnceWith(7);
  expect(publish).toHaveBeenCalledTimes(2);
  expect(error).not.toHaveBeenCalled();
});

it("never overlaps location writes and stops on an explicit backend failure", async () => {
  const fake = fakeGps(), error = vi.fn();
  let reject!: (e: Error) => void;
  const publish = vi.fn(() => new Promise<void>((_, fail) => { reject = fail; }));
  watchLocation(fake.gps, publish, error, () => now);
  fake.fix(); fake.fix();
  expect(publish).toHaveBeenCalledTimes(1);
  reject(new Error("tracking_session_inactive"));
  await vi.waitFor(() => expect(error).toHaveBeenCalledWith("tracking_session_inactive"));
  expect(fake.gps.clearWatch).toHaveBeenCalledExactlyOnceWith(7);
});

it.each([[1, "permission"], [2, "unavailable"], [3, "timed out"]])("surfaces GPS error %s and stops collecting", (code, message) => {
  const fake = fakeGps(), error = vi.fn(), publish = vi.fn(async () => {});
  watchLocation(fake.gps, publish, error, () => now);
  fake.fail(code); fake.fix();
  expect(error.mock.calls[0][0]).toContain(message);
  expect(fake.gps.clearWatch).toHaveBeenCalledExactlyOnceWith(7);
  expect(publish).not.toHaveBeenCalled();
});

it("stops invalid samples even during throttling and ignores late failures after cleanup", async () => {
  const fake = fakeGps(), error = vi.fn();
  const stop = watchLocation(fake.gps, async () => {}, error, () => now);
  fake.fix(); await Promise.resolve(); fake.fix(position(NaN));
  expect(error.mock.calls[0][0]).toContain("coordinates");
  stop(); fake.fail(1);
  expect(error).toHaveBeenCalledTimes(1);
});

it("cleans up a watch even when the device reports a synchronous registration error", () => {
  const gps = { watchPosition: vi.fn((_ok: PositionCallback, fail?: PositionErrorCallback | null) => {
    fail!({ code: 1, message: "", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }); return 9;
  }), clearWatch: vi.fn() };
  watchLocation(gps, async () => {}, vi.fn(), () => now);
  expect(gps.clearWatch).toHaveBeenCalledExactlyOnceWith(9);
});

it("fits real-world, coincident, polar and dateline pins without external maps", () => {
  for (const points of [
    [[77.2, 28.6], [77.21, 28.61], [77.22, 28.62]],
    [[0, 0], [0, 0], [0, 0]],
    [[179.99, 90], [-179.99, 89.99], [180, 90]],
  ] as const) {
    const mapped = trackingMapPoints(points);
    expect(mapped).toHaveLength(3);
    for (const [x, y] of mapped) {
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(24); expect(x).toBeLessThanOrEqual(376);
      expect(y).toBeGreaterThanOrEqual(24); expect(y).toBeLessThanOrEqual(216);
    }
  }
});

const sharingFixture = () => {
  const fake = fakeGps();
  const api = { start: vi.fn(async () => "session-a"), publish: vi.fn<(session: string, fix: LocationFix) => Promise<number>>(async () => now + 300000),
    stop: vi.fn<(session: string | null) => Promise<boolean>>(async () => true) };
  const changed = vi.fn(), error = vi.fn();
  let clock = now;
  const sharing = createLocationSharing(fake.gps, api, changed, error, () => clock);
  return { ...fake, api, changed, error, sharing, advance: (ms: number) => { clock += ms; } };
};
it("acquires GPS only after Start, revokes on Stop and never starts automatically again", async () => {
  const f = sharingFixture();
  expect(f.gps.watchPosition).not.toHaveBeenCalled();
  await f.sharing.start(); expect(f.changed).toHaveBeenLastCalledWith(true);
  f.fix(); await Promise.resolve();
  expect(f.api.publish.mock.calls[0][0]).toBe("session-a");
  await f.sharing.stop();
  expect(f.api.stop).toHaveBeenCalledExactlyOnceWith("session-a");
  expect(f.gps.clearWatch).toHaveBeenCalledExactlyOnceWith(7);
  f.fix(); expect(f.api.publish).toHaveBeenCalledTimes(1);
});
it("revokes a delayed Start response without creating a watch after hide/unmount", async () => {
  const f = sharingFixture();
  let resolve!: (s: string) => void;
  f.api.start.mockImplementation(() => new Promise((done) => { resolve = done; }));
  const pending = f.sharing.start();
  await f.sharing.stop();
  resolve("late-session"); await pending;
  expect(f.api.stop).toHaveBeenCalledExactlyOnceWith("late-session");
  expect(f.gps.watchPosition).not.toHaveBeenCalled();
});
it("always clears hardware before attempting server revocation and permits an explicit retry", async () => {
  const f = sharingFixture(); await f.sharing.start();
  f.api.stop.mockImplementationOnce(async () => {
    expect(f.gps.clearWatch).toHaveBeenCalledExactlyOnceWith(7);
    throw new Error("backend unavailable");
  });
  await expect(f.sharing.stop()).rejects.toThrow("backend unavailable");
  await f.sharing.stop(true);
  expect(f.api.stop).toHaveBeenLastCalledWith(null);
});
it("does not claim server Stop succeeded when a newer tab owns sharing", async () => {
  const f = sharingFixture(); await f.sharing.start();
  f.api.stop.mockResolvedValue(false);
  await expect(f.sharing.stop()).rejects.toThrow("newer sharing session");
  expect(f.gps.clearWatch).toHaveBeenCalledExactlyOnceWith(7);
});
it("stops hardware and revokes consent after GPS permission failure or inactivity expiry", async () => {
  const f = sharingFixture(); await f.sharing.start();
  f.advance(299999); await f.sharing.expire();
  expect(f.gps.clearWatch).not.toHaveBeenCalled();
  f.advance(1); await f.sharing.expire();
  expect(f.error.mock.calls[0][0]).toContain("expired");
  expect(f.api.stop).toHaveBeenCalledExactlyOnceWith("session-a");
  const denied = sharingFixture(); await denied.sharing.start(); denied.fail(1);
  await vi.waitFor(() => expect(denied.api.stop).toHaveBeenCalledExactlyOnceWith("session-a"));
  expect(denied.error.mock.calls[0][0]).toContain("permission");
});
it("revokes consent if registering the browser watch throws", async () => {
  const f = sharingFixture();
  f.gps.watchPosition.mockImplementation(() => { throw new Error("device blocked"); });
  await expect(f.sharing.start()).rejects.toThrow("device blocked");
  expect(f.api.stop).toHaveBeenCalledExactlyOnceWith("session-a");
});
it("rejects malformed backend reports rather than rendering invalid coordinates or false success", () => {
  expect(parseTrackingReport({ active: true, position: null })).toEqual({ active: true, position: null });
  for (const value of [null, [], {}, { active: "true", position: null }, { active: true }, { active: true, position: [] }]) {
    expect(() => parseTrackingReport(value)).toThrow("status");
  }
  const point = { latitude: 45.5, longitude: -122.6, accuracy_m: 12, observed_at: new Date(now).toISOString(),
    recorded_at: new Date(now).toISOString(), expires_at: new Date(now + 300000).toISOString(),
    pickup_latitude: 45.5, pickup_longitude: -122.68, dropoff_latitude: 45.51, dropoff_longitude: -122.62 };
  expect(parseTrackingReport({ active: true, position: point }).position).toEqual(point);
  expect(() => parseTrackingReport({ active: false, position: point })).toThrow("Inactive");
  expect(() => parseTrackingReport({ active: true, position: { ...point, longitude: NaN } })).toThrow("coordinates");
  expect(() => parseTrackingReport({ active: true, position: { ...point, accuracy_m: "12" } })).toThrow("accuracy");
  expect(() => parseTrackingReport({ active: true, position: { ...point, recorded_at: undefined } })).toThrow("time");
});
