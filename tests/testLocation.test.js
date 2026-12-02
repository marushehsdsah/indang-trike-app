const test = require('node:test');
const assert = require('node:assert/strict');
const { TEST_LOCATION, testingFix } = require('../utils/testLocation');
const { isInIndangServiceArea } = require('../data/indangMap');

const manila = { latitude: 14.5995, longitude: 120.9842, accuracy: 6, timestamp: 1000, heading: 90, speed: 3 };
const cvsu = { latitude: 14.197805, longitude: 120.881639, accuracy: 6, timestamp: 1000, heading: null, speed: null };

test('while testing, a fix outside Indang stands in at the ICT Building and keeps its accuracy and time', () => {
  const fix = testingFix(manila, true);
  assert.deepEqual(fix, { ...manila, latitude: TEST_LOCATION.coordinate.latitude, longitude: TEST_LOCATION.coordinate.longitude, simulated: true });
  assert.equal(isInIndangServiceArea(fix), true);
  assert.equal(TEST_LOCATION.name, 'ICT Building');
});

test('a fix inside Indang, a missing fix, and every fix when not testing stay as they are', () => {
  assert.equal(testingFix(cvsu, true), cvsu);
  assert.equal(testingFix(null, true), null);
  assert.equal(testingFix(manila, false), manila);
  // The switch is off unless EXPO_PUBLIC_TEST_ANYWHERE=true.
  assert.equal(process.env.EXPO_PUBLIC_TEST_ANYWHERE === 'true' || testingFix(manila) === manila, true);
});

test('a release build ignores the switch even when .env turns it on', () => {
  const load = (dev) => {
    const path = require.resolve('../utils/testLocation');
    delete require.cache[path];
    const saved = { env: process.env.EXPO_PUBLIC_TEST_ANYWHERE, dev: global.__DEV__ };
    process.env.EXPO_PUBLIC_TEST_ANYWHERE = 'true'; global.__DEV__ = dev;
    try { return require('../utils/testLocation').TEST_ANYWHERE; }
    finally {
      if (saved.env === undefined) delete process.env.EXPO_PUBLIC_TEST_ANYWHERE; else process.env.EXPO_PUBLIC_TEST_ANYWHERE = saved.env;
      if (saved.dev === undefined) delete global.__DEV__; else global.__DEV__ = saved.dev;
      delete require.cache[path];
    }
  };
  assert.equal(load(true), true, 'development build');
  assert.equal(load(false), false, 'release build');
});

test("while testing, a driver waits at the University Mall terminal, or inside their own TODA's area if it cannot pick up there", () => {
  const { TODA_NAMES, findToda, getBarangayAt, todaCovers } = require('../data/todaZones');
  const { DRIVER_TEST_LOCATION, testLocationFor } = require('../utils/testLocation');
  assert.equal(getBarangayAt(DRIVER_TEST_LOCATION.coordinate), 'Kaytapos', 'the University Mall terminal is in Kaytapos');
  for (const name of ['BITODA', 'KAYITODA', 'ITODA']) assert.equal(testLocationFor(name), DRIVER_TEST_LOCATION, `${name} waits at the University Mall terminal`);
  assert.equal(testLocationFor('Some other TODA'), DRIVER_TEST_LOCATION, 'a TODA outside the list can pick up anywhere');
  assert.equal(testLocationFor(undefined), DRIVER_TEST_LOCATION);
  assert.notEqual(testLocationFor('BLIPTODA'), DRIVER_TEST_LOCATION, 'a TODA that cannot pick up there stands in its own area');
  for (const name of TODA_NAMES) {
    const fix = testingFix(manila, true, testLocationFor(name));
    assert.equal(isInIndangServiceArea(fix), true, `${name}: inside Indang`);
    assert.equal(todaCovers(findToda(name), fix), true, `${name}: its requests can reach the driver`);
  }
});

test('a test drive moves slowly along the road, faces where it goes, and stops at the end', () => {
  const { TEST_DRIVE_SPEED_MPS, createTestDrive, roadPath } = require('../utils/testDrive');
  const { haversineDistance } = require('../utils/pathfinding');
  const { getRoadGraph } = require('../data/roadNetwork');
  const { calculateRoute } = require('../utils/roadGraph');
  const { DRIVER_TEST_LOCATION } = require('../utils/testLocation');
  const pickup = TEST_LOCATION.coordinate;
  const path = roadPath(getRoadGraph(), DRIVER_TEST_LOCATION.coordinate, pickup, calculateRoute);
  assert.ok(path.length > 2, 'follows the road, not a straight line');
  assert.deepEqual(path[path.length - 1], pickup, 'ends exactly at the pickup');
  const drive = createTestDrive(path, 0);
  assert.deepEqual(drive(0).coordinate, DRIVER_TEST_LOCATION.coordinate);
  const after10s = drive(10000);
  const moved = haversineDistance(DRIVER_TEST_LOCATION.coordinate, after10s.coordinate);
  assert.ok(moved > 0 && moved <= 10 * TEST_DRIVE_SPEED_MPS + 0.5, `about ${TEST_DRIVE_SPEED_MPS} m/s (moved ${moved.toFixed(1)} m)`);
  assert.ok(after10s.heading >= 0 && after10s.heading < 360);
  assert.deepEqual(drive(60 * 60 * 1000).coordinate, pickup, 'stays at the pickup once there');
  const fix = testingFix(manila, true, drive);
  assert.equal(fix.simulated, true);
  assert.equal(isInIndangServiceArea(fix), true);
});

test('a test drive puts a driver on the road even inside Indang, and starts from their real fix', () => {
  const { drivingFix, driveStart, DRIVER_TEST_LOCATION } = require('../utils/testLocation');
  const inIndang = { latitude: 14.1953, longitude: 120.8768, accuracy: 5, timestamp: 1 };
  const onRoad = { coordinate: { latitude: 14.2, longitude: 120.88 }, heading: 90 };
  assert.equal(drivingFix(inIndang, () => onRoad, false), inIndang, 'off unless switched on');
  assert.deepEqual(drivingFix(inIndang, () => onRoad, true), { ...inIndang, ...onRoad.coordinate, heading: 90, simulated: true });
  assert.deepEqual(driveStart(inIndang, DRIVER_TEST_LOCATION), { latitude: inIndang.latitude, longitude: inIndang.longitude });
  assert.equal(driveStart({ latitude: 14.5995, longitude: 120.9842 }, DRIVER_TEST_LOCATION), DRIVER_TEST_LOCATION.coordinate, 'outside Indang: the terminal');
  assert.equal(driveStart(null, DRIVER_TEST_LOCATION), DRIVER_TEST_LOCATION.coordinate);
});
