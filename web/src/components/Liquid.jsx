import { useEffect, useId, useRef, useState } from 'react';

// Real-time 3D "liquid" blobs, ray-marched in one WebGL fragment shader (no library).
// CSS blobs show first and stay on screen if WebGL is missing or the context is lost.

// Each blob is [x, y, z, radius, group]. Neighbours in the same group melt together;
// different groups only overlap. The stage is 2.5 wide and 2 high, centred on 0,0; +z is nearer.
const SCENES = {
  hero: [
    [0.58, 0.26, -0.7, 0.4, 0], [0.84, -0.2, -0.7, 0.42, 0], [0.92, -0.74, -0.7, 0.34, 0],
    [-0.5, 0.46, 0, 0.32, 1], [-0.66, 0.04, 0, 0.36, 1], [-0.38, -0.38, 0, 0.37, 1], [0.12, -0.42, 0, 0.36, 1],
    [0.1, 0.4, 0.62, 0.35, 2],
    [-0.78, -0.64, 0.6, 0.19, 3],
    [0.5, -0.86, 0.4, 0.12, 4],
  ],
  page: [
    [0.7, 0.3, -0.6, 0.5, 0], [0.95, -0.35, -0.6, 0.46, 0],
    [-0.1, 0.05, 0, 0.42, 1], [0.3, -0.42, 0, 0.4, 1],
    [0.32, 0.42, 0.6, 0.3, 2],
    [-0.62, -0.42, 0.5, 0.17, 3],
    [-0.5, 0.62, 0.3, 0.1, 4],
  ],
  center: [
    [-0.95, 0.5, -0.4, 0.42, 0], [-1.05, 0, -0.4, 0.4, 0],
    [0.85, -0.3, 0, 0.44, 1], [1.05, 0.2, 0, 0.36, 1],
    [0.72, 0.62, 0.5, 0.22, 2],
    [-0.75, -0.66, 0.5, 0.2, 3],
    [0.3, -0.92, 0.3, 0.1, 4],
  ],
};
const MAX = 10;

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse;
uniform vec4 uBlob[${MAX}]; uniform float uGroup[${MAX}];

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float map(vec3 p) {
  float total = 9.0, d = 9.0, g = -1.0;
  for (int i = 0; i < ${MAX}; i++) {
    vec4 b = uBlob[i];
    if (b.w <= 0.0) continue;
    vec3 q = p - b.xyz;
    q.xy -= uMouse * (0.03 + 0.05 * (b.z + 0.7));
    float s = length(q) - b.w;
    if (uGroup[i] != g) { total = min(total, d); d = s; g = uGroup[i]; }
    else d = smin(d, s, 0.3);
  }
  total = min(total, d);
  float w = sin(p.x * 3.1 + uTime * 0.6) * sin(p.y * 2.7 - uTime * 0.5) * sin(p.z * 2.3 + uTime * 0.4);
  return total + w * 0.06;
}

vec3 normal(vec3 p) {
  vec2 e = vec2(0.004, -0.004);
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}

vec3 shade(vec3 p, vec3 n) {
  float edge = 1.0 - clamp(n.z, 0.0, 1.0);
  vec3 cyan = vec3(0.16, 0.85, 1.0);
  vec3 col = mix(vec3(0.07, 0.24, 0.50), vec3(0.15, 0.32, 0.74), smoothstep(0.0, 0.42, edge));
  float below = dot(n, normalize(vec3(0.18, -1.0, 0.05)));
  col = mix(col, cyan, 0.92 * pow(smoothstep(0.35, 1.0, below), 1.5));
  float above = dot(n, normalize(vec3(-0.6 + uMouse.x * 0.35, 0.85 + uMouse.y * 0.25, 0.1)));
  col = mix(col, cyan, 0.95 * pow(smoothstep(0.38, 0.95, above), 1.4));
  col = mix(col, vec3(1.0), smoothstep(0.86, 1.0, above));
  col += cyan * 0.22 * pow(edge, 4.0);
  float gloss = max(dot(n, normalize(vec3(-0.42, 0.6, 0.75))), 0.0);
  col += vec3(0.7, 0.95, 1.0) * 0.16 * pow(gloss, 40.0);
  float shadow = clamp(map(p + normalize(vec3(-0.25, 0.45, 0.8)) * 0.22) / 0.2, 0.0, 1.0);
  return col * mix(0.68, 1.0, shadow);
}

void main() {
  float unit = min(uRes.y, uRes.x / 1.25) * 0.5;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / unit;
  float px = 1.5 / unit;
  float z = 1.3, near = 9.0, nearZ = 0.0, hit = 0.0;
  for (int i = 0; i < 56; i++) {
    float d = map(vec3(uv, z));
    if (d < near) { near = d; nearZ = z; }
    if (d < 0.0015) { hit = 1.0; break; }
    z -= d * 0.85;
    if (z < -1.5) break;
  }
  float a = max(hit, 1.0 - clamp(near / px, 0.0, 1.0));
  if (a <= 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 p = vec3(uv, nearZ);
  gl_FragColor = vec4(min(shade(p, normal(p)), 1.0) * a, a);
}`;

function createRenderer(canvas, blobs, spread) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(program, n);
  const loc = { res: u('uRes'), time: u('uTime'), mouse: u('uMouse'), blob: u('uBlob'), group: u('uGroup') };
  const group = new Float32Array(MAX);
  blobs.forEach((b, i) => { group[i] = b[4]; });
  gl.uniform1fv(loc.group, group);
  const pos = new Float32Array(MAX * 4);

  return {
    draw(t, mouse) {
      // The centre scene frames text, so on wide boxes its two halves move out to the edges.
      const half = canvas.width / Math.min(canvas.height, canvas.width / 1.25);
      const push = spread ? Math.max(0, half - 1.25) : 0;
      blobs.forEach(([x, y, z, r], i) => {
        pos[i * 4] = x + Math.sign(x) * push + Math.sin(t * 0.42 + i * 1.7) * 0.045;
        pos[i * 4 + 1] = y + Math.cos(t * 0.36 + i * 2.3) * 0.05;
        pos[i * 4 + 2] = z + Math.sin(t * 0.3 + i) * 0.05;
        pos[i * 4 + 3] = r * (1 + Math.sin(t * 0.5 + i * 0.9) * 0.025);
      });
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(loc.res, canvas.width, canvas.height);
      gl.uniform1f(loc.time, t);
      gl.uniform2f(loc.mouse, mouse.x, mouse.y);
      gl.uniform4fv(loc.blob, pos);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

const MAX_PIXELS = 900_000;

/** Decorative 3D scene. Fills its positioned parent; purely visual, so hidden from assistive tech. */
export function LiquidScene({ scene = 'hero', animate = true }) {
  const host = useRef(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const el = host.current;
    const canvas = document.createElement('canvas');
    const renderer = createRenderer(canvas, SCENES[scene], scene === 'center');
    if (!renderer) return undefined;
    el.appendChild(canvas);

    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mouse = { x: 0, y: 0 }, aim = { x: 0, y: 0 };
    let quality = 1, frame = 0, visible = true, last = 0, time = 4, slow = 0, frozen = false, dead = false;

    const size = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return false;
      const fit = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (w * h))) * quality;
      const cw = Math.max(1, Math.round(w * fit)), ch = Math.max(1, Math.round(h * fit));
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      return true;
    };
    const paint = () => { if (!dead && size()) renderer.draw(time, mouse); };
    const running = () => animate && visible && !dead && !frozen && !still.matches && !document.hidden;

    const loop = (now) => {
      frame = 0;
      if (!running()) return;
      const dt = last ? now - last : 16;
      last = now;
      time += Math.min(dt, 60) / 1000;
      mouse.x += (aim.x - mouse.x) * 0.05;
      mouse.y += (aim.y - mouse.y) * 0.05;
      // Slow device: lower the resolution first, then hold a still image rather than drain it.
      slow = dt > 34 && dt < 1000 ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 12) {
        slow = 0;
        if (quality > 0.55) quality *= 0.75;
        else frozen = true;
      }
      paint();
      frame = requestAnimationFrame(loop);
    };
    const wake = () => {
      if (frame) return;
      last = 0;
      if (running()) frame = requestAnimationFrame(loop);
      else paint();
    };

    const onMove = (e) => {
      if (e.pointerType === 'touch') return;
      aim.x = (e.clientX / window.innerWidth) * 2 - 1;
      aim.y = 1 - (e.clientY / window.innerHeight) * 2;
    };
    const onLost = (e) => { e.preventDefault(); dead = true; setLive(false); };
    const ro = new ResizeObserver(wake);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); });
    ro.observe(el);
    io.observe(el);
    canvas.addEventListener('webglcontextlost', onLost);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('visibilitychange', wake);
    still.addEventListener('change', wake);
    paint();
    setLive(true);
    wake();

    return () => {
      dead = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', wake);
      still.removeEventListener('change', wake);
      renderer.dispose();
      canvas.remove();
    };
  }, [scene, animate]);

  return (
    <div ref={host} className={`liquid-scene liquid-${scene} ${live ? 'live' : ''}`} aria-hidden="true">
      <div className="liquid-fallback"><i className="blob" /><i className="blob" /><i className="blob" /><i className="blob" /></div>
    </div>
  );
}

/** Dot grids and thin flowing lines, plus the blob cut off by the top edge. */
export function Backdrop({ drop = true }) {
  const id = `flow${useId().replace(/\W/g, '')}`;
  return (
    <div className="backdrop" aria-hidden="true">
      <svg viewBox="0 0 1440 900" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id={id} x1="0" x2="1">
            <stop offset="0" stopColor="#22e6ff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#22e6ff" stopOpacity="0.85" />
            <stop offset="1" stopColor="#22e6ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g stroke={`url(#${id})`} strokeWidth="3">
          <path vectorEffect="non-scaling-stroke" d="M300 130C430 220 520 150 640 80S800 20 900-20" />
          <path vectorEffect="non-scaling-stroke" d="M-20 310C90 350 60 560 170 620S390 470 520 480 640 560 700 640" />
          <path vectorEffect="non-scaling-stroke" d="M660 910C800 800 960 850 1110 860S1390 700 1330 540 1290 260 1400 170" />
        </g>
      </svg>
      <i className="dots dots-right" /><i className="dots dots-left" />
      {drop && <i className="blob blob-top" />}
    </div>
  );
}
