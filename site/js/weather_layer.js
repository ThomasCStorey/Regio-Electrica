/**
 * Subtle, toggleable Open-Meteo 100 m hub-height wind streamline & solar/cloud
 * WebGL layers rendered strictly beneath all GB transmission lines and stations.
 *
 * - Keyless, CORS-enabled Open-Meteo API (batched 9x9 GB + North/Irish Sea grid)
 * - Lazy-loaded only when the user enables a Weather mode (default: "off")
 * - Remains crisp at every zoom level (GB overview through zoomed-in wind farms)
 * - Soft feathered edges, whisper-low opacity, and prefers-reduced-motion support
 */

const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const WEATHER_CACHE_TTL_MS = 20 * 60 * 1000; // 20 min

// Regular 9x9 grid covering GB, Ireland, North Sea, Dogger Bank, Shetland, Channel
const LAT_MIN = 49.0;
const LAT_MAX = 61.0;
const LON_MIN = -9.0;
const LON_MAX = 3.0;
const GRID_ROWS = 9;
const GRID_COLS = 9;
const LAT_STEP = (LAT_MAX - LAT_MIN) / (GRID_ROWS - 1); // 1.5 deg
const LON_STEP = (LON_MAX - LON_MIN) / (GRID_COLS - 1); // 1.5 deg

const LAYER_SOLAR_CLOUD_ID = "weather-solar-cloud-webgl";
const LAYER_WIND_STREAMS_ID = "weather-wind-streams-webgl";
const BEFORE_GRID_LAYER_ID = "grid-132kv-ug-cones";

// Streamline particle parameters (delicate, semi-opaque, clearly readable below grid)
const PARTICLE_COUNT = 1250;
const TRAIL_STEPS = 13; // number of vertices per particle (TRAIL_STEPS - 1 line segments)
const VERTS_PER_PARTICLE = (TRAIL_STEPS - 1) * 2;
const FLOATS_PER_VERT = 6; // x, y, r, g, b, a

let weatherGrid = null; // { u, v, speed, rad, cloud, fetchedAt, updatedUtc }
let fetchPromise = null;
let currentMode = "off"; // "off" | "wind" | "solar" | "both"
let currentGbActive = true;
let currentAnimate = true;
let mapRef = null;
let solarLayer = null;
let windLayer = null;
let rafId = null;
let lastFrameMs = 0;

function lonToMercX(lon) {
  return (lon + 180.0) / 360.0;
}

function latToMercY(lat) {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180.0;
  return (1.0 - Math.log(Math.tan(rad) + 1.0 / Math.cos(rad)) / Math.PI) / 2.0;
}

function mercXToLon(x) {
  return x * 360.0 - 180.0;
}

function mercYToLat(y) {
  const n = Math.PI - 2.0 * Math.PI * y;
  return (180.0 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

const DOMAIN_MIN_X = lonToMercX(LON_MIN);
const DOMAIN_MAX_X = lonToMercX(LON_MAX);
const DOMAIN_MIN_Y = latToMercY(LAT_MAX); // North = smaller Mercator Y
const DOMAIN_MAX_Y = latToMercY(LAT_MIN);

function buildQueryCoords() {
  const lats = [];
  const lons = [];
  for (let r = 0; r < GRID_ROWS; r += 1) {
    const lat = LAT_MIN + r * LAT_STEP;
    for (let c = 0; c < GRID_COLS; c += 1) {
      const lon = LON_MIN + c * LON_STEP;
      lats.push(lat.toFixed(2));
      lons.push(lon.toFixed(2));
    }
  }
  return { lats: lats.join(","), lons: lons.join(",") };
}

export async function ensureWeatherField(force = false) {
  const now = Date.now();
  if (!force && weatherGrid && now - weatherGrid.fetchedAt < WEATHER_CACHE_TTL_MS) {
    return weatherGrid;
  }
  if (fetchPromise) return fetchPromise;

  const { lats, lons } = buildQueryCoords();
  const params = new URLSearchParams({
    latitude: lats,
    longitude: lons,
    current: "wind_speed_100m,wind_direction_100m,shortwave_radiation,cloud_cover",
    wind_speed_unit: "ms",
    timezone: "UTC",
  });

  fetchPromise = fetch(`${OPEN_METEO_URL}?${params.toString()}`, {
    cache: "no-store",
  })
    .then((res) => {
      if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
      return res.json();
    })
    .then((payload) => {
      const list = Array.isArray(payload) ? payload : [payload];
      const total = GRID_ROWS * GRID_COLS;
      const u = new Float32Array(total);
      const v = new Float32Array(total);
      const speed = new Float32Array(total);
      const rad = new Float32Array(total);
      const cloud = new Float32Array(total);
      let updatedUtc = null;

      for (let i = 0; i < Math.min(total, list.length); i += 1) {
        const cur = list[i]?.current || {};
        const spd = Number(cur.wind_speed_100m);
        const dir = Number(cur.wind_direction_100m);
        const sw = Number(cur.shortwave_radiation);
        const cld = Number(cur.cloud_cover);
        if (!updatedUtc && cur.time) updatedUtc = String(cur.time);

        if (Number.isFinite(spd) && Number.isFinite(dir)) {
          // Meteorological direction = direction wind blows FROM (deg clockwise from N).
          // Velocity vector in (East +, North +) m/s:
          const radAng = (dir * Math.PI) / 180.0;
          u[i] = -spd * Math.sin(radAng);
          v[i] = -spd * Math.cos(radAng);
          speed[i] = Math.max(0, spd);
        }
        rad[i] = Number.isFinite(sw) ? Math.max(0, sw) : 0;
        cloud[i] = Number.isFinite(cld) ? Math.max(0, Math.min(100, cld)) : 0;
      }

      weatherGrid = { u, v, speed, rad, cloud, fetchedAt: Date.now(), updatedUtc };
      if (solarLayer) solarLayer.markDirty();
      if (windLayer) windLayer.resetParticles();
      if (mapRef) mapRef.triggerRepaint();
      return weatherGrid;
    })
    .catch((err) => {
      console.warn("Open-Meteo weather fetch failed:", err);
      return weatherGrid;
    })
    .finally(() => {
      fetchPromise = null;
    });

  return fetchPromise;
}

/**
 * Bilinearly sample the cached 100 m wind + solar/cloud field at (lat, lon).
 * Returns null if weather data has not been fetched or point is outside GB domain.
 */
export function sampleWeatherAt(lat, lon) {
  if (!weatherGrid) return null;
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  if (la < LAT_MIN || la > LAT_MAX || lo < LON_MIN || lo > LON_MAX) return null;

  const fy = (la - LAT_MIN) / LAT_STEP;
  const fx = (lo - LON_MIN) / LON_STEP;
  const r0 = Math.max(0, Math.min(GRID_ROWS - 2, Math.floor(fy)));
  const c0 = Math.max(0, Math.min(GRID_COLS - 2, Math.floor(fx)));
  const ty = Math.max(0, Math.min(1, fy - r0));
  const tx = Math.max(0, Math.min(1, fx - c0));

  const i00 = r0 * GRID_COLS + c0;
  const i10 = i00 + 1;
  const i01 = (r0 + 1) * GRID_COLS + c0;
  const i11 = i01 + 1;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  const u =
    weatherGrid.u[i00] * w00 +
    weatherGrid.u[i10] * w10 +
    weatherGrid.u[i01] * w01 +
    weatherGrid.u[i11] * w11;
  const v =
    weatherGrid.v[i00] * w00 +
    weatherGrid.v[i10] * w10 +
    weatherGrid.v[i01] * w01 +
    weatherGrid.v[i11] * w11;
  const rad =
    weatherGrid.rad[i00] * w00 +
    weatherGrid.rad[i10] * w10 +
    weatherGrid.rad[i01] * w01 +
    weatherGrid.rad[i11] * w11;
  const cloud =
    weatherGrid.cloud[i00] * w00 +
    weatherGrid.cloud[i10] * w10 +
    weatherGrid.cloud[i01] * w01 +
    weatherGrid.cloud[i11] * w11;
  const speed = Math.hypot(u, v);

  // Convert back to meteorological compass bearing (FROM direction)
  const fromDeg = (Math.atan2(-u, -v) * (180 / Math.PI) + 360) % 360;
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const compass = dirs[Math.round(fromDeg / 22.5) % 16];

  return {
    u,
    v,
    speed_ms: Math.round(speed * 10) / 10,
    dir_deg: Math.round(fromDeg),
    compass,
    irradiance_wm2: Math.round(rad),
    cloud_pct: Math.round(cloud),
  };
}

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn("Weather WebGL shader compile error:", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn("Weather WebGL program link error:", gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function extractMainMatrix(renderArgs) {
  const raw = renderArgs?.defaultProjectionData?.mainMatrix || renderArgs;
  if (!raw) return null;
  return raw instanceof Float32Array ? raw : new Float32Array(raw);
}

/**
 * Subtle feathered WebGL solar irradiance + whisper cloud veil layer.
 * Uses bilinear GPU texture filtering over the 9x9 Open-Meteo grid with soft edge feathering.
 */
function createSolarCloudLayer() {
  let program = null;
  let quadBuf = null;
  let tex = null;
  let uMatrixLoc = null;
  let uTexLoc = null;
  let aPosLoc = -1;
  let aUvLoc = -1;
  let texDirty = true;

  const vsSrc = `
    uniform mat4 u_matrix;
    attribute vec2 a_pos;
    attribute vec2 a_uv;
    varying vec2 v_uv;
    void main() {
      v_uv = a_uv;
      gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
    }
  `;

  const fsSrc = `
    precision mediump float;
    uniform sampler2D u_tex;
    varying vec2 v_uv;
    void main() {
      vec4 sampleVal = texture2D(u_tex, v_uv);
      float solar = sampleVal.r; // 0..1 (0..700 W/m2)
      float cloud = sampleVal.g; // 0..1 (0..100%)

      // Smooth feathering around GB bounding box so there is never a harsh rectangle edge
      float edgeX = smoothstep(0.0, 0.14, v_uv.x) * smoothstep(1.0, 0.86, v_uv.x);
      float edgeY = smoothstep(0.0, 0.12, v_uv.y) * smoothstep(1.0, 0.88, v_uv.y);
      float mask = edgeX * edgeY;

      // Subtle warm golden glow for solar irradiance; whisper cool slate haze for dense cloud cover
      vec3 sunCol = vec3(0.98, 0.80, 0.22);
      vec3 cldCol = vec3(0.62, 0.70, 0.82);

      float sunAlpha = smoothstep(0.05, 0.85, solar) * 0.15;
      float cldAlpha = smoothstep(0.45, 1.0, cloud) * 0.08 * (1.0 - solar * 0.65);

      float totalAlpha = (sunAlpha + cldAlpha) * mask;
      if (totalAlpha < 0.002) discard;

      vec3 col = (sunCol * sunAlpha + cldCol * cldAlpha) / max(0.0001, sunAlpha + cldAlpha);
      gl_FragColor = vec4(col * totalAlpha, totalAlpha);
    }
  `;

  return {
    id: LAYER_SOLAR_CLOUD_ID,
    type: "custom",
    renderingMode: "2d",

    markDirty() {
      texDirty = true;
    },

    onAdd(map, gl) {
      program = createProgram(gl, vsSrc, fsSrc);
      if (!program) return;
      uMatrixLoc = gl.getUniformLocation(program, "u_matrix");
      uTexLoc = gl.getUniformLocation(program, "u_tex");
      aPosLoc = gl.getAttribLocation(program, "a_pos");
      aUvLoc = gl.getAttribLocation(program, "a_uv");

      // Build subdivided Mercator quad (8x8 strips) so latitude->Mercator Y aligns accurately
      const verts = [];
      for (let r = 0; r < GRID_ROWS - 1; r += 1) {
        const lat0 = LAT_MIN + r * LAT_STEP;
        const lat1 = LAT_MIN + (r + 1) * LAT_STEP;
        const y0 = latToMercY(lat0);
        const y1 = latToMercY(lat1);
        const v0 = r / (GRID_ROWS - 1);
        const v1 = (r + 1) / (GRID_ROWS - 1);
        for (let c = 0; c < GRID_COLS - 1; c += 1) {
          const lon0 = LON_MIN + c * LON_STEP;
          const lon1 = LON_MIN + (c + 1) * LON_STEP;
          const x0 = lonToMercX(lon0);
          const x1 = lonToMercX(lon1);
          const u0 = c / (GRID_COLS - 1);
          const u1 = (c + 1) / (GRID_COLS - 1);
          // 2 triangles
          verts.push(
            x0, y0, u0, v0,
            x1, y0, u1, v0,
            x0, y1, u0, v1,
            x0, y1, u0, v1,
            x1, y0, u1, v0,
            x1, y1, u1, v1
          );
        }
      }

      quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);

      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      texDirty = true;
    },

    onRemove(map, gl) {
      if (quadBuf) gl.deleteBuffer(quadBuf);
      if (tex) gl.deleteTexture(tex);
      if (program) gl.deleteProgram(program);
      quadBuf = null;
      tex = null;
      program = null;
    },

    render(gl, renderArgs) {
      const active = currentGbActive && (currentMode === "solar" || currentMode === "both");
      if (!active || !program || !weatherGrid || !quadBuf || !tex) return;
      const matrix = extractMainMatrix(renderArgs);
      if (!matrix) return;

      if (texDirty) {
        const pixels = new Uint8Array(GRID_ROWS * GRID_COLS * 4);
        for (let i = 0; i < GRID_ROWS * GRID_COLS; i += 1) {
          const sNorm = Math.max(0, Math.min(255, Math.round((weatherGrid.rad[i] / 700.0) * 255)));
          const cNorm = Math.max(0, Math.min(255, Math.round((weatherGrid.cloud[i] / 100.0) * 255)));
          pixels[i * 4] = sNorm;
          pixels[i * 4 + 1] = cNorm;
          pixels[i * 4 + 2] = 0;
          pixels[i * 4 + 3] = 255;
        }
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          GRID_COLS,
          GRID_ROWS,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          pixels
        );
        texDirty = false;
      }

      gl.useProgram(program);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.uniformMatrix4fv(uMatrixLoc, false, matrix);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(uTexLoc, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.enableVertexAttribArray(aPosLoc);
      gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(aUvLoc);
      gl.vertexAttribPointer(aUvLoc, 2, gl.FLOAT, false, 16, 8);

      const vertCount = (GRID_ROWS - 1) * (GRID_COLS - 1) * 6;
      gl.drawArrays(gl.TRIANGLES, 0, vertCount);

      gl.disableVertexAttribArray(aPosLoc);
      gl.disableVertexAttribArray(aUvLoc);
    },
  };
}

/**
 * Whisper-subtle 100 m hub-height wind streamline particle layer.
 * Advects tapered curved streamlines in Mercator coordinates across the current
 * viewport (clamped to the GB domain) so they remain razor-sharp at ALL zoom levels,
 * including zoomed-in wind farm inspection.
 */
function createWindStreamlineLayer() {
  let program = null;
  let vbo = null;
  let uMatrixLoc = null;
  let aPosLoc = -1;
  let aColorLoc = -1;

  // Per-particle state
  const particles = [];
  const vertexData = new Float32Array(PARTICLE_COUNT * VERTS_PER_PARTICLE * FLOATS_PER_VERT);
  let lastViewSpan = 0;

  const vsSrc = `
    uniform mat4 u_matrix;
    attribute vec2 a_pos;
    attribute vec4 a_color;
    varying vec4 v_color;
    void main() {
      v_color = a_color;
      gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
    }
  `;

  const fsSrc = `
    precision mediump float;
    varying vec4 v_color;
    void main() {
      gl_FragColor = vec4(v_color.rgb * v_color.a, v_color.a);
    }
  `;

  function getActiveBounds() {
    if (!mapRef) {
      return { minX: DOMAIN_MIN_X, maxX: DOMAIN_MAX_X, minY: DOMAIN_MIN_Y, maxY: DOMAIN_MAX_Y };
    }
    const b = mapRef.getBounds();
    const minX = Math.max(DOMAIN_MIN_X, lonToMercX(b.getWest()));
    const maxX = Math.min(DOMAIN_MAX_X, lonToMercX(b.getEast()));
    const minY = Math.max(DOMAIN_MIN_Y, latToMercY(b.getNorth()));
    const maxY = Math.min(DOMAIN_MAX_Y, latToMercY(b.getSouth()));
    if (maxX <= minX + 1e-6 || maxY <= minY + 1e-6) {
      return { minX: DOMAIN_MIN_X, maxX: DOMAIN_MAX_X, minY: DOMAIN_MIN_Y, maxY: DOMAIN_MAX_Y };
    }
    // Slight 6% padding so streamlines enter smoothly from viewport edges
    const padX = (maxX - minX) * 0.06;
    const padY = (maxY - minY) * 0.06;
    return {
      minX: Math.max(DOMAIN_MIN_X, minX - padX),
      maxX: Math.min(DOMAIN_MAX_X, maxX + padX),
      minY: Math.max(DOMAIN_MIN_Y, minY - padY),
      maxY: Math.min(DOMAIN_MAX_Y, maxY + padY),
    };
  }

  function sampleWindMerc(mx, my) {
    if (!weatherGrid) return null;
    const lon = mercXToLon(mx);
    const lat = mercYToLat(my);
    if (lat < LAT_MIN || lat > LAT_MAX || lon < LON_MIN || lon > LON_MAX) return null;

    const fy = (lat - LAT_MIN) / LAT_STEP;
    const fx = (lon - LON_MIN) / LON_STEP;
    const r0 = Math.max(0, Math.min(GRID_ROWS - 2, Math.floor(fy)));
    const c0 = Math.max(0, Math.min(GRID_COLS - 2, Math.floor(fx)));
    const ty = Math.max(0, Math.min(1, fy - r0));
    const tx = Math.max(0, Math.min(1, fx - c0));

    const i00 = r0 * GRID_COLS + c0;
    const i10 = i00 + 1;
    const i01 = (r0 + 1) * GRID_COLS + c0;
    const i11 = i01 + 1;

    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;

    const u =
      weatherGrid.u[i00] * w00 +
      weatherGrid.u[i10] * w10 +
      weatherGrid.u[i01] * w01 +
      weatherGrid.u[i11] * w11;
    const v =
      weatherGrid.v[i00] * w00 +
      weatherGrid.v[i10] * w10 +
      weatherGrid.v[i01] * w01 +
      weatherGrid.v[i11] * w11;
    return { u, v, speed: Math.hypot(u, v) };
  }

  function spawnParticle(p, bounds, randomAge = false) {
    const x = bounds.minX + Math.random() * (bounds.maxX - bounds.minX);
    const y = bounds.minY + Math.random() * (bounds.maxY - bounds.minY);
    p.maxAge = 55 + Math.floor(Math.random() * 55);
    p.age = randomAge ? Math.floor(Math.random() * p.maxAge) : 0;
    p.speed = 0;
    for (let k = 0; k < TRAIL_STEPS; k += 1) {
      p.xs[k] = x;
      p.ys[k] = y;
    }
  }

  function initParticles() {
    particles.length = 0;
    const bounds = getActiveBounds();
    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      const p = {
        xs: new Float64Array(TRAIL_STEPS),
        ys: new Float64Array(TRAIL_STEPS),
        age: 0,
        maxAge: 80,
        speed: 0,
      };
      spawnParticle(p, bounds, true);
      particles.push(p);
    }
    // Pre-warm trails so initial frame already shows graceful curved streamlines
    if (weatherGrid) {
      for (let step = 0; step < TRAIL_STEPS; step += 1) {
        stepParticles(16.7, true);
      }
    }
  }

  function speedToColor(spd) {
    // Semi-opaque cool slate -> mist ice-blue -> soft bright cyan in strong gusts
    if (spd < 4.5) {
      return [0.68, 0.76, 0.86, 0.30];
    }
    if (spd < 10.5) {
      const t = (spd - 4.5) / 6.0;
      return [
        0.68 + (0.58 - 0.68) * t,
        0.76 + (0.85 - 0.76) * t,
        0.86 + (0.99 - 0.86) * t,
        0.30 + 0.16 * t,
      ];
    }
    const t = Math.min(1.0, (spd - 10.5) / 9.5);
    return [
      0.58 + (0.42 - 0.58) * t,
      0.85 + (0.91 - 0.85) * t,
      0.99 + (1.0 - 0.99) * t,
      0.46 + 0.18 * t,
    ];
  }

  function stepParticles(dtMs, warmUp = false) {
    if (!weatherGrid || !particles.length) return;
    const bounds = getActiveBounds();
    const span = Math.max(1e-5, Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY));

    // If zoom changed dramatically (>1.8x), re-seed smoothly so density stays consistent
    if (!warmUp && lastViewSpan > 0 && (span / lastViewSpan > 1.8 || lastViewSpan / span > 1.8)) {
      lastViewSpan = span;
      initParticles();
      return;
    }
    lastViewSpan = span;

    // Viewport-proportional advection speed: gentle and consistent at zoom 5 AND zoom 12!
    const dtSec = Math.min(0.05, Math.max(0.005, dtMs / 1000.0));
    const speedFactor = span * 0.0046 * dtSec;

    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      const p = particles[i];
      p.age += 1;
      const hx = p.xs[0];
      const hy = p.ys[0];

      if (
        p.age > p.maxAge ||
        hx < bounds.minX ||
        hx > bounds.maxX ||
        hy < bounds.minY ||
        hy > bounds.maxY
      ) {
        spawnParticle(p, bounds, false);
        continue;
      }

      const w = sampleWindMerc(hx, hy);
      if (!w || w.speed < 0.25) {
        spawnParticle(p, bounds, false);
        continue;
      }

      // Shift trail positions back by 1 slot
      for (let k = TRAIL_STEPS - 1; k > 0; k -= 1) {
        p.xs[k] = p.xs[k - 1];
        p.ys[k] = p.ys[k - 1];
      }
      // East = +x, North = -y in Mercator coordinates
      p.xs[0] = hx + w.u * speedFactor;
      p.ys[0] = hy - w.v * speedFactor;
      p.speed = w.speed;
    }
  }

  function writeVertexBuffer() {
    let offset = 0;
    const domainW = DOMAIN_MAX_X - DOMAIN_MIN_X;
    const domainH = DOMAIN_MAX_Y - DOMAIN_MIN_Y;

    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      const p = particles[i];
      // Smooth lifetime envelope (fade in over first 12 frames, fade out over last 16 frames)
      const fadeIn = Math.min(1.0, p.age / 12.0);
      const fadeOut = Math.min(1.0, Math.max(0.0, (p.maxAge - p.age) / 16.0));
      const lifeEnv = fadeIn * fadeOut;

      // Soft domain-edge feather so streamlines vanish smoothly at the outer sea edge
      const ex = (p.xs[0] - DOMAIN_MIN_X) / domainW;
      const ey = (p.ys[0] - DOMAIN_MIN_Y) / domainH;
      const edgeFadeX = Math.max(0.0, Math.min(1.0, Math.min(ex, 1 - ex) / 0.08));
      const edgeFadeY = Math.max(0.0, Math.min(1.0, Math.min(ey, 1 - ey) / 0.08));
      const edgeFade = edgeFadeX * edgeFadeY;

      const [r, g, b, baseAlpha] = speedToColor(p.speed);
      const headAlpha = baseAlpha * lifeEnv * edgeFade;

      // Smooth tail taper keeping the leading half of each ribbon legible
      for (let s = 0; s < TRAIL_STEPS - 1; s += 1) {
        const f0 = 1.0 - s / (TRAIL_STEPS - 1);
        const f1 = 1.0 - (s + 1) / (TRAIL_STEPS - 1);
        const a0 = headAlpha * Math.pow(f0, 0.75);
        const a1 = headAlpha * Math.pow(f1, 0.75);

        vertexData[offset++] = p.xs[s];
        vertexData[offset++] = p.ys[s];
        vertexData[offset++] = r;
        vertexData[offset++] = g;
        vertexData[offset++] = b;
        vertexData[offset++] = a0;

        vertexData[offset++] = p.xs[s + 1];
        vertexData[offset++] = p.ys[s + 1];
        vertexData[offset++] = r;
        vertexData[offset++] = g;
        vertexData[offset++] = b;
        vertexData[offset++] = a1;
      }
    }
  }

  return {
    id: LAYER_WIND_STREAMS_ID,
    type: "custom",
    renderingMode: "2d",

    resetParticles() {
      initParticles();
      writeVertexBuffer();
    },

    advance(dtMs) {
      stepParticles(dtMs, false);
      writeVertexBuffer();
    },

    onAdd(map, gl) {
      program = createProgram(gl, vsSrc, fsSrc);
      if (!program) return;
      uMatrixLoc = gl.getUniformLocation(program, "u_matrix");
      aPosLoc = gl.getAttribLocation(program, "a_pos");
      aColorLoc = gl.getAttribLocation(program, "a_color");

      vbo = gl.createBuffer();
      initParticles();
      writeVertexBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, vertexData, gl.DYNAMIC_DRAW);
    },

    onRemove(map, gl) {
      if (vbo) gl.deleteBuffer(vbo);
      if (program) gl.deleteProgram(program);
      vbo = null;
      program = null;
    },

    render(gl, renderArgs) {
      const active = currentGbActive && (currentMode === "wind" || currentMode === "both");
      if (!active || !program || !weatherGrid || !vbo) return;
      const matrix = extractMainMatrix(renderArgs);
      if (!matrix) return;

      gl.useProgram(program);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.uniformMatrix4fv(uMatrixLoc, false, matrix);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertexData);

      const stride = FLOATS_PER_VERT * 4;
      gl.enableVertexAttribArray(aPosLoc);
      gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(aColorLoc);
      gl.vertexAttribPointer(aColorLoc, 4, gl.FLOAT, false, stride, 8);

      gl.drawArrays(gl.LINES, 0, PARTICLE_COUNT * VERTS_PER_PARTICLE);

      gl.disableVertexAttribArray(aPosLoc);
      gl.disableVertexAttribArray(aColorLoc);
    },
  };
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function shouldRunAnimation() {
  return (
    currentGbActive &&
    (currentMode === "wind" || currentMode === "both") &&
    currentAnimate &&
    !prefersReducedMotion() &&
    !(typeof document !== "undefined" && document.hidden)
  );
}

function stopLoop() {
  if (rafId != null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function startLoop() {
  if (rafId != null || !shouldRunAnimation()) return;
  lastFrameMs = performance.now();
  const tick = (now) => {
    if (!shouldRunAnimation()) {
      rafId = null;
      return;
    }
    const dt = now - lastFrameMs;
    lastFrameMs = now;
    if (weatherGrid && windLayer) {
      windLayer.advance(dt);
      if (mapRef) mapRef.triggerRepaint();
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

let onWeatherLoadedCallback = null;

export function initWeatherLayers(map, { onWeatherLoaded = null } = {}) {
  mapRef = map;
  onWeatherLoadedCallback = onWeatherLoaded;
  solarLayer = createSolarCloudLayer();
  windLayer = createWindStreamlineLayer();

  const beforeId = map.getLayer(BEFORE_GRID_LAYER_ID) ? BEFORE_GRID_LAYER_ID : undefined;
  if (!map.getLayer(LAYER_SOLAR_CLOUD_ID)) {
    map.addLayer(solarLayer, beforeId);
  }
  if (!map.getLayer(LAYER_WIND_STREAMS_ID)) {
    map.addLayer(windLayer, beforeId);
  }

  map.on("moveend", () => {
    if (
      currentGbActive &&
      (currentMode === "wind" || currentMode === "both") &&
      weatherGrid &&
      windLayer &&
      !shouldRunAnimation()
    ) {
      windLayer.resetParticles();
      map.triggerRepaint();
    }
  });

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopLoop();
      else startLoop();
    });
  }
}

export function setWeatherOverlayState(map, { mode, gbActive, animate }) {
  if (map) mapRef = map;
  if (mode !== undefined) currentMode = mode || "off";
  if (gbActive !== undefined) currentGbActive = Boolean(gbActive);
  if (animate !== undefined) currentAnimate = Boolean(animate);

  const needsData = currentGbActive && currentMode !== "off";
  if (needsData) {
    ensureWeatherField(false).then((grid) => {
      if (shouldRunAnimation()) startLoop();
      if (mapRef) mapRef.triggerRepaint();
      if (grid) onWeatherLoadedCallback?.(grid);
    });
  }

  if (shouldRunAnimation()) {
    startLoop();
  } else {
    stopLoop();
  }
  if (mapRef) mapRef.triggerRepaint();
}
