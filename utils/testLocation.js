const { isInIndangServiceArea } = require('../data/indangMap');
const { findToda, todaCovers, todaTestPoint } = require('../data/todaZones');

// TESTING ONLY. With EXPO_PUBLIC_TEST_ANYWHERE=true in .env, a development
// build reports a GPS fix outside Indang as if the phone stood at a test
// location, so passengers and drivers anywhere can book, match and run trips:
// the ICT Building at CvSU for passengers; for a driver, the tricycle terminal at the
// 7-Eleven by U-Mall, or a point inside their own TODA's area when the
// terminal is outside it (todaTestPoint), so they receive that TODA's
// requests. While a test driver has a trip, utils/testDrive.js moves them
// along the road instead. Everything else about the fix (accuracy, time)
// stays real, and a fix inside Indang is never changed. A release build
// (__DEV__ false) ignores the switch, so an APK built on a PC whose .env still
// has it cannot ship it to riders.
const isDevelopmentBuild = typeof __DEV__ === 'undefined' || __DEV__;
const TEST_ANYWHERE = process.env.EXPO_PUBLIC_TEST_ANYWHERE === 'true' && isDevelopmentBuild;
// TESTING ONLY. With EXPO_PUBLIC_TEST_DRIVE=true (or the switch above), a
// development build moves a driver with a trip along the road by itself
// (utils/testDrive.js), wherever the phone really is; with no trip the phone's
// real GPS is used. Release builds ignore it too.
const TEST_DRIVE = (process.env.EXPO_PUBLIC_TEST_DRIVE === 'true' || process.env.EXPO_PUBLIC_TEST_ANYWHERE === 'true') && isDevelopmentBuild;
// The ICT Building on the CvSU Main Campus (OpenStreetMap relation 9348002).
const TEST_LOCATION = { name: 'ICT Building', coordinate: { latitude: 14.199651, longitude: 120.880681 } };
// The 7-Eleven at U-Mall, on the north side of R. Jeciel Road (402-1) just
// south of CvSU: a tricycle terminal for rides into the campus (OpenStreetMap
// node 7413564197, in Kaytapos).
const DRIVER_TEST_LOCATION = { name: '7-Eleven (U-Mall)', coordinate: { latitude: 14.195927, longitude: 120.882086 } };

// The test location for a driver of the TODA named `toda`: the U-Mall
// terminal when their TODA picks up there (BITODA, ITODA, KAYITODA) or is not
// one of Indang's, else a point inside their TODA's area.
function testLocationFor(toda) {
  const found = findToda(toda);
  if (!found || todaCovers(found, DRIVER_TEST_LOCATION.coordinate)) return DRIVER_TEST_LOCATION;
  return todaTestPoint(found) ?? DRIVER_TEST_LOCATION;
}

// `location` is a place ({ coordinate }) or, while a test drive runs, a
// function giving the current one (with an optional heading).
function testingFix(fix, enabled = TEST_ANYWHERE, location = TEST_LOCATION) {
  if (!enabled || !fix || isInIndangServiceArea(fix)) return fix;
  const place = typeof location === 'function' ? location() : location;
  const heading = Number.isFinite(place.heading) ? { heading: place.heading } : {};
  return { ...fix, latitude: place.coordinate.latitude, longitude: place.coordinate.longitude, ...heading, simulated: true };
}

// While a test drive runs (`drive`, a function giving the driver's place), the
// fix stands on the road wherever the phone is, inside Indang or not.
function drivingFix(fix, drive, enabled = TEST_DRIVE) {
  if (!enabled || !fix || typeof drive !== 'function') return fix;
  const place = drive();
  const heading = Number.isFinite(place.heading) ? { heading: place.heading } : {};
  return { ...fix, latitude: place.coordinate.latitude, longitude: place.coordinate.longitude, ...heading, simulated: true };
}

// Where a test drive to the pickup starts: the driver's real (not test) GPS
// fix when it is inside Indang, else their test location.
function driveStart(fix, restingPlace) {
  if (fix && !fix.simulated && isInIndangServiceArea(fix)) return { latitude: fix.latitude, longitude: fix.longitude };
  return restingPlace.coordinate;
}

module.exports = { TEST_ANYWHERE, TEST_DRIVE, drivingFix, driveStart, TEST_LOCATION, DRIVER_TEST_LOCATION, testLocationFor, testingFix };
