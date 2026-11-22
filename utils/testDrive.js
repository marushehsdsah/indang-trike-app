const { haversineDistance } = require('./pathfinding');

// TESTING ONLY (utils/testLocation.js). A test driver's tricycle driving along
// a path at a slow, steady town speed, so a trip can be watched end to end
// from a phone outside Indang.
const TEST_DRIVE_SPEED_MPS = 10; // 36 km/h

function bearing(from, to) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const y = Math.sin(toRadians(to.longitude - from.longitude)) * Math.cos(toRadians(to.latitude));
  const x = Math.cos(toRadians(from.latitude)) * Math.sin(toRadians(to.latitude))
    - Math.sin(toRadians(from.latitude)) * Math.cos(toRadians(to.latitude)) * Math.cos(toRadians(to.longitude - from.longitude));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Where along `path` (coordinates) a vehicle stands after `meters`, facing
// along the road; the last point once the path is done.
function positionAlong(path, meters) {
  let left = Math.max(0, meters);
  for (let index = 1; index < path.length; index += 1) {
    const from = path[index - 1], to = path[index], length = haversineDistance(from, to);
    if (left <= length && length > 0) {
      const share = left / length;
      return {
        coordinate: { latitude: from.latitude + (to.latitude - from.latitude) * share, longitude: from.longitude + (to.longitude - from.longitude) * share },
        heading: bearing(from, to),
      };
    }
    left -= length;
  }
  const last = path[path.length - 1], before = path[path.length - 2];
  return { coordinate: { latitude: last.latitude, longitude: last.longitude }, heading: before ? bearing(before, last) : null };
}

// A function giving the driver's place at a moment: `startedAt` (ms) at the
// start of `path`, then on along it at `speed` metres a second.
function createTestDrive(path, startedAt, speed = TEST_DRIVE_SPEED_MPS) {
  const points = path.filter((point) => Number.isFinite(point?.latitude) && Number.isFinite(point?.longitude));
  if (points.length === 0) return null;
  return (now = Date.now()) => positionAlong(points, ((now - startedAt) / 1000) * speed);
}

// The road path from one point to another (A* over the offline road graph),
// ending exactly at `to`; a straight line when the graph has no route.
function roadPath(roadGraph, from, to, calculateRoute) {
  const result = roadGraph?.status === 'ready' ? calculateRoute(roadGraph.graph, from, to) : null;
  const coordinates = result?.status === 'ok' ? result.route.coordinates ?? [] : [];
  return [from, ...coordinates, to];
}

module.exports = { TEST_DRIVE_SPEED_MPS, createTestDrive, positionAlong, roadPath };
