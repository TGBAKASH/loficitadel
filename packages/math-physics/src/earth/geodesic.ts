/**
 * WGS84 geodesy, great-circle spherical navigation, elevated SLERP donation arcs,
 * and astronomical UTC solar terminator calculations (Julian Date, solar declination,
 * equation of time, Greenwich Hour Angle).
 */

import { clamp, vec3Cross, vec3Normalize, vec3Scale, vec3Slerp, vec3Sub, type Vec3 } from '../geometry/vec.js';

/** WGS84 equatorial semi-major axis in meters. */
export const WGS84_A = 6378137.0;
/** WGS84 ellipsoid flattening. */
export const WGS84_F = 1 / 298.257223563;
/** WGS84 polar semi-minor axis in meters. */
export const WGS84_B = WGS84_A * (1 - WGS84_F);
/** WGS84 first eccentricity squared `e^2 = f(2 - f)`. */
export const WGS84_E2 = WGS84_F * (2 - WGS84_F);
/** Mean spherical Earth radius in kilometers. */
export const EARTH_MEAN_RADIUS_KM = 6371.0088;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export interface GeoCoord {
  latDeg: number;
  lonDeg: number;
  altMeters?: number;
}

export interface DonationArcSample {
  position: Vec3;
  tangent: Vec3;
  progress: number;
  altitude: number;
}

export interface DonationArcResult {
  samples: DonationArcSample[];
  centralAngleRad: number;
  greatCircleDistanceKm: number;
  peakAltitude: number;
}

export interface SolarPosition {
  /** Astronomical Julian Date (UTC). */
  julianDate: number;
  /** Julian centuries since J2000.0 (`2451545.0`). */
  julianCenturies: number;
  /** Solar declination in degrees (`[-23.44°, +23.44°]`). */
  declinationDeg: number;
  /** Equation of time in minutes (`~[-14.3, +16.4]`). */
  equationOfTimeMin: number;
  /** Greenwich Hour Angle of the Sun in degrees (`[0, 360)`). */
  greenwichHourAngleDeg: number;
  /** Subsolar point latitude/longitude where the Sun sits directly at zenith. */
  subsolarPoint: { latDeg: number; lonDeg: number };
  /** Unit vector pointing toward the Sun in standard WGS84 ECEF (Z-up, +X = 0°E, +Y = 90°E). */
  sunDirectionEcef: Vec3;
  /** Unit vector pointing toward the Sun in Y-up globe coordinates (+Y = North, +X = 0°E, -Z = 90°E). */
  sunDirectionGlobe: Vec3;
}

function normalizeDeg360(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

function normalizeLonDeg(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/**
 * Converts geodetic WGS84 coordinates `(latDeg, lonDeg, altMeters)` to exact
 * ECEF Cartesian coordinates in meters (`+Z` = North Pole, `+X` = 0°E/0°N, `+Y` = 90°E/0°N).
 */
export function geodeticToEcef(latDeg: number, lonDeg: number, altMeters = 0): Vec3 {
  const lat = latDeg * DEG_TO_RAD;
  const lon = lonDeg * DEG_TO_RAD;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);

  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  const r = (n + altMeters) * cosLat;
  return {
    x: r * cosLon,
    y: r * sinLon,
    z: (n * (1 - WGS84_E2) + altMeters) * sinLat,
  };
}

/**
 * Inverse WGS84 conversion from ECEF meters back to `(latDeg, lonDeg, altMeters)`
 * using Bowring initialization followed by iterative refinement to sub-millimeter precision.
 */
export function ecefToGeodetic(x: number, y: number, z: number): Required<GeoCoord> {
  const p = Math.hypot(x, y);
  const lonRad = Math.atan2(y, x);

  if (p < 1e-9) {
    const latDeg = z >= 0 ? 90 : -90;
    const altMeters = Math.abs(z) - WGS84_B;
    return { latDeg, lonDeg: 0, altMeters };
  }

  const ep2 = (WGS84_A * WGS84_A - WGS84_B * WGS84_B) / (WGS84_B * WGS84_B);
  const theta = Math.atan2(z * WGS84_A, p * WGS84_B);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);

  let latRad = Math.atan2(
    z + ep2 * WGS84_B * sinT * sinT * sinT,
    p - WGS84_E2 * WGS84_A * cosT * cosT * cosT,
  );
  let altMeters = 0;

  for (let i = 0; i < 6; i++) {
    const sinLat = Math.sin(latRad);
    const cosLat = Math.cos(latRad);
    const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
    altMeters = p / Math.max(1e-12, cosLat) - n;
    const nextLat = Math.atan2(z, p * (1 - (WGS84_E2 * n) / (n + altMeters)));
    if (Math.abs(nextLat - latRad) < 1e-13) {
      latRad = nextLat;
      break;
    }
    latRad = nextLat;
  }

  return {
    latDeg: latRad * RAD_TO_DEG,
    lonDeg: lonRad * RAD_TO_DEG,
    altMeters,
  };
}

/**
 * Converts geodetic coordinates `(latDeg, lonDeg, altMeters)` to a right-handed
 * Y-up globe `Vec3` (`+Y` = North Pole, `+X` = 0°E equator, `-Z` = 90°E equator).
 */
export function latLonAltToVec3(
  latDeg: number,
  lonDeg: number,
  altMeters = 0,
  globeRadius = 1,
  altitudeScale = globeRadius / WGS84_A,
): Vec3 {
  const ecef = geodeticToEcef(latDeg, lonDeg, altMeters);
  const baseScale = globeRadius / WGS84_A;
  // Preserve exact WGS84 oblateness + amplified optional altitude overlay.
  const surfEcef = geodeticToEcef(latDeg, lonDeg, 0);
  const dx = ecef.x - surfEcef.x;
  const dy = ecef.y - surfEcef.y;
  const dz = ecef.z - surfEcef.z;

  const gx = surfEcef.x * baseScale + dx * altitudeScale;
  const gy = surfEcef.y * baseScale + dy * altitudeScale;
  const gz = surfEcef.z * baseScale + dz * altitudeScale;

  // Map right-handed Z-up ECEF -> right-handed Y-up globe: (x, y, z) -> (x, z, -y).
  return { x: gx, y: gz, z: -gy };
}

/**
 * Converts a Y-up globe `Vec3` back to geodetic `(latDeg, lonDeg, altMeters)`.
 */
export function vec3ToLatLon(
  v: Vec3,
  globeRadius = 1,
): { latDeg: number; lonDeg: number; altMeters: number } {
  const scale = WGS84_A / globeRadius;
  // Inverse axis swap: (gx, gy, gz) -> ECEF (gx, -gz, gy).
  return ecefToGeodetic(v.x * scale, -v.z * scale, v.y * scale);
}

/** Computes spherical central angle (radians) between two latitude/longitude points. */
export function haversineCentralAngle(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number,
): number {
  const lat1 = lat1Deg * DEG_TO_RAD;
  const lat2 = lat2Deg * DEG_TO_RAD;
  const dLat = (lat2Deg - lat1Deg) * DEG_TO_RAD;
  const dLon = (lon2Deg - lon1Deg) * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat * 0.5);
  const sinDLon = Math.sin(dLon * 0.5);
  const a = clamp(
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon,
    0,
    1,
  );
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Great-circle Haversine distance in kilometers. */
export function haversineDistanceKm(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number,
  radiusKm = EARTH_MEAN_RADIUS_KM,
): number {
  return radiusKm * haversineCentralAngle(lat1Deg, lon1Deg, lat2Deg, lon2Deg);
}

/** Initial forward azimuth bearing in degrees clockwise from true North `[0, 360)`. */
export function initialBearingDeg(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number,
): number {
  const lat1 = lat1Deg * DEG_TO_RAD;
  const lat2 = lat2Deg * DEG_TO_RAD;
  const dLon = (lon2Deg - lon1Deg) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return normalizeDeg360(Math.atan2(y, x) * RAD_TO_DEG);
}

/**
 * Samples a SLERP great-circle elevated donation arc on a Y-up globe with exact
 * tangent vectors and smooth parabolic/sine apex height scaled by arc distance.
 */
export function sampleDonationArc(
  from: GeoCoord,
  to: GeoCoord,
  options: {
    globeRadius?: number;
    segments?: number;
    minAltitude?: number;
    maxAltitude?: number;
    altitudeFraction?: number;
  } = {},
): DonationArcResult {
  const globeRadius = options.globeRadius ?? 1;
  const segments = Math.max(4, Math.floor(options.segments ?? 48));
  const centralAngleRad = haversineCentralAngle(from.latDeg, from.lonDeg, to.latDeg, to.lonDeg);
  const greatCircleDistanceKm = centralAngleRad * EARTH_MEAN_RADIUS_KM;

  const autoAlt = globeRadius * (centralAngleRad / Math.PI) * (options.altitudeFraction ?? 0.42);
  const minAlt = options.minAltitude ?? globeRadius * 0.05;
  const maxAlt = options.maxAltitude ?? globeRadius * 0.55;
  const peakAltitude = clamp(autoAlt, minAlt, maxAlt);

  const pStart = latLonAltToVec3(from.latDeg, from.lonDeg, 0, globeRadius);
  const pEnd = latLonAltToVec3(to.latDeg, to.lonDeg, 0, globeRadius);
  const dirA = vec3Normalize(pStart);
  const dirB = vec3Normalize(pEnd);

  const startAlt = (from.altMeters ?? 0) * (globeRadius / WGS84_A);
  const endAlt = (to.altMeters ?? 0) * (globeRadius / WGS84_A);

  const positions: Vec3[] = [];
  const altitudes: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const dir = vec3Slerp(dirA, dirB, t);
    const baseAlt = startAlt + (endAlt - startAlt) * t;
    const arcAlt = baseAlt + Math.sin(Math.PI * t) * peakAltitude;
    altitudes.push(arcAlt);
    positions.push(vec3Scale(dir, globeRadius + arcAlt));
  }

  const samples: DonationArcSample[] = [];
  for (let i = 0; i <= segments; i++) {
    const prev = positions[Math.max(0, i - 1)] ?? positions[0]!;
    const next = positions[Math.min(segments, i + 1)] ?? positions[segments]!;
    const pos = positions[i] ?? prev;
    samples.push({
      position: pos,
      tangent: vec3Normalize(vec3Sub(next, prev)),
      progress: i / segments,
      altitude: altitudes[i] ?? 0,
    });
  }

  return { samples, centralAngleRad, greatCircleDistanceKm, peakAltitude };
}

/**
 * Computes exact astronomical Julian Date from a UTC Unix timestamp in milliseconds
 * (Jean Meeus, *Astronomical Algorithms*).
 */
export function julianDateFromUnixMs(timestampMs: number): number {
  return timestampMs / 86400000 + 2440587.5;
}

/** Computes exact astronomical Julian Date from a `Date` instance (UTC). */
export function julianDateFromDate(date: Date): number {
  return julianDateFromUnixMs(date.getTime());
}

/**
 * Computes the UTC astronomical solar position and terminator Sun direction vector
 * using Julian Date, solar mean longitude/anomaly, equation of center, apparent
 * ecliptic obliquity, solar declination, equation of time, and Greenwich Hour Angle.
 */
export function computeSolarPosition(dateOrTimestampMs: Date | number): SolarPosition {
  const timestampMs =
    typeof dateOrTimestampMs === 'number' ? dateOrTimestampMs : dateOrTimestampMs.getTime();
  const jd = julianDateFromUnixMs(timestampMs);
  const T = (jd - 2451545.0) / 36525.0;

  // Geometric mean longitude of the Sun (deg).
  const L0 = normalizeDeg360(280.46646 + T * (36000.76983 + T * 0.0003032));
  // Mean anomaly of the Sun (deg).
  const M = normalizeDeg360(357.52911 + T * (35999.05029 - 0.0001537 * T));
  const Mrad = M * DEG_TO_RAD;

  // Eccentricity of Earth's orbit.
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);

  // Equation of the center (deg).
  const C =
    (1.914602 - T * (0.004817 + 0.000014 * T)) * Math.sin(Mrad) +
    (0.019993 - 0.000101 * T) * Math.sin(2 * Mrad) +
    0.000289 * Math.sin(3 * Mrad);

  const trueLonDeg = L0 + C;
  const omegaDeg = 125.04 - 1934.136 * T;
  const apparentLonDeg = trueLonDeg - 0.00569 - 0.00478 * Math.sin(omegaDeg * DEG_TO_RAD);
  const apparentLonRad = apparentLonDeg * DEG_TO_RAD;

  // Mean & corrected obliquity of the ecliptic (deg).
  const meanObliqDeg =
    23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const obliqCorrDeg = meanObliqDeg + 0.00256 * Math.cos(omegaDeg * DEG_TO_RAD);
  const obliqRad = obliqCorrDeg * DEG_TO_RAD;

  // Solar declination δ (rad -> deg).
  const sinDecl = clamp(Math.sin(obliqRad) * Math.sin(apparentLonRad), -1, 1);
  const declRad = Math.asin(sinDecl);
  const declinationDeg = declRad * RAD_TO_DEG;

  // Equation of time (minutes) — Meeus eq. 28.3.
  const y = Math.pow(Math.tan(obliqRad * 0.5), 2);
  const L0Rad = L0 * DEG_TO_RAD;
  const eqTimeRad =
    y * Math.sin(2 * L0Rad) -
    2 * e * Math.sin(Mrad) +
    4 * e * y * Math.sin(Mrad) * Math.cos(2 * L0Rad) -
    0.5 * y * y * Math.sin(4 * L0Rad) -
    1.25 * e * e * Math.sin(2 * Mrad);
  const equationOfTimeMin = eqTimeRad * RAD_TO_DEG * 4;

  // True solar time at Greenwich -> Greenwich Hour Angle (deg, 0° at solar noon, 15°/hr).
  const utcMinutes = ((((timestampMs / 60000) % 1440) + 1440) % 1440);
  const greenwichHourAngleDeg = normalizeDeg360((utcMinutes + equationOfTimeMin) * 0.25 - 180);

  // Subsolar longitude is `-GHA` wrapped to `[-180, 180]`.
  const subsolarLonDeg = normalizeLonDeg(-greenwichHourAngleDeg);
  const subsolarLatDeg = declinationDeg;

  const latRad = subsolarLatDeg * DEG_TO_RAD;
  const lonRad = subsolarLonDeg * DEG_TO_RAD;
  const sunDirectionEcef: Vec3 = vec3Normalize({
    x: Math.cos(latRad) * Math.cos(lonRad),
    y: Math.cos(latRad) * Math.sin(lonRad),
    z: Math.sin(latRad),
  });

  // Y-up globe frame matching `latLonAltToVec3`: (x, y, z)_ecef -> (x, z, -y)_globe.
  const sunDirectionGlobe: Vec3 = vec3Normalize({
    x: sunDirectionEcef.x,
    y: sunDirectionEcef.z,
    z: -sunDirectionEcef.y,
  });

  return {
    julianDate: jd,
    julianCenturies: T,
    declinationDeg,
    equationOfTimeMin,
    greenwichHourAngleDeg,
    subsolarPoint: { latDeg: subsolarLatDeg, lonDeg: subsolarLonDeg },
    sunDirectionEcef,
    sunDirectionGlobe,
  };
}

/** Computes solar altitude/elevation angle above the horizon in degrees at `(latDeg, lonDeg)`. */
export function solarElevationDeg(
  latDeg: number,
  lonDeg: number,
  dateOrTimestampMs: Date | number,
): number {
  const solar = computeSolarPosition(dateOrTimestampMs);
  const latRad = latDeg * DEG_TO_RAD;
  const declRad = solar.declinationDeg * DEG_TO_RAD;
  const localHourAngleRad = (solar.greenwichHourAngleDeg + lonDeg) * DEG_TO_RAD;
  const sinAlt = clamp(
    Math.sin(latRad) * Math.sin(declRad) +
      Math.cos(latRad) * Math.cos(declRad) * Math.cos(localHourAngleRad),
    -1,
    1,
  );
  return Math.asin(sinAlt) * RAD_TO_DEG;
}

/** Samples points along the great-circle solar terminator (day/night boundary) in globe Y-up coords. */
export function sampleTerminatorCircle(
  dateOrTimestampMs: Date | number,
  segments = 128,
  globeRadius = 1,
): Vec3[] {
  const { sunDirectionGlobe } = computeSolarPosition(dateOrTimestampMs);
  const ref = Math.abs(sunDirectionGlobe.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const u = vec3Normalize(vec3Cross(sunDirectionGlobe, ref));
  const v = vec3Normalize(vec3Cross(sunDirectionGlobe, u));
  const count = Math.max(8, Math.floor(segments));
  const out: Vec3[] = [];
  for (let i = 0; i <= count; i++) {
    const theta = (i / count) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    out.push({
      x: (u.x * c + v.x * s) * globeRadius,
      y: (u.y * c + v.y * s) * globeRadius,
      z: (u.z * c + v.z * s) * globeRadius,
    });
  }
  return out;
}
