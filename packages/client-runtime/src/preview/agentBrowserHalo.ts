/**
 * [INPUT]: A preview canvas and the document's motion and visibility state.
 * [OUTPUT]: The agent control halo shader and shared Web and WebView styles.
 * [POS]: Paints the agent control cue above a browser preview.
 * [PROTOCOL]: Update this header when making changes.
 */

export const agentBrowserHaloStyles = `
[data-browser-agent-halo] {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: inherit;
  pointer-events: none;
}
[data-browser-agent-halo-canvas] {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
[data-browser-agent-halo-fallback] {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 69% 26% at 44% 1%, #c8cfdd99, #e1e5ed55 58%, transparent 100%),
    radial-gradient(ellipse 53% 29% at 43% 100%, #c4cde19c, #d3deef2d 62%, transparent 100%);
}
[data-browser-agent-halo-fallback]::before {
  content: "";
  position: absolute;
  top: 50%;
  left: 0;
  width: 100%;
  aspect-ratio: 1;
  transform: translateY(-50%) scaleY(.55) rotate(0deg);
  background:
    radial-gradient(ellipse 25% 51% at 2% 49%, #7699efab, #abbff266 51%, transparent 99%),
    radial-gradient(ellipse 28% 46% at 99% 57%, #789af0b2, #b1c2f275 54%, transparent 100%);
  animation: browser-agent-mist-orbit 8.4s linear infinite;
}
[data-browser-agent-halo-canvas][data-painted] + [data-browser-agent-halo-fallback] { display: none; }
[data-browser-agent-halo-matrix] {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle, #fcfdffeb 0 .49px, #f8fbff88 .61px, transparent 1px) 0 0 / 5px 5px;
  mask-image:
    radial-gradient(ellipse 66% 32% at 44% 0%, #000c, #0007 52%, transparent 100%),
    radial-gradient(ellipse 33% 60% at 0% 55%, #000b, #0007 50%, transparent 100%),
    radial-gradient(ellipse 38% 64% at 99% 50%, #000d, #0006 54%, transparent 100%),
    radial-gradient(ellipse 67% 26% at 46% 100%, #000b, #0005 54%, transparent 100%),
    radial-gradient(ellipse 54% 26% at 43% 43%, #0003, transparent 99%);
}
@keyframes browser-agent-mist-orbit {
  to { transform: translateY(-50%) scaleY(.55) rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  [data-browser-agent-halo-fallback]::before { animation: none; }
}
`;

const vertexSource = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const fragmentSource = `#version 300 es
precision highp float;
out vec4 outColor;
uniform float uTime;
uniform vec2 uResolution;
const vec3 BLUE = vec3(113.0, 149.0, 236.0) / 255.0;
const vec3 MIST = vec3(197.0, 205.0, 218.0) / 255.0;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float inkNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 w = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), w.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), w.x),
    w.y
  );
}

float cloudNoise(vec2 p) {
  return 0.52 * inkNoise(p)
       + 0.31 * inkNoise(p * 2.04 + vec2(11.7, -4.3))
       + 0.17 * inkNoise(p * 4.19 + vec2(-7.4, 6.1));
}

float mistBank(vec2 p, vec2 center, vec2 spread, float tilt) {
  float c = cos(tilt), s = sin(tilt);
  vec2 delta = mat2(c, s, -s, c) * (p - center) / spread;
  return exp(-dot(delta, delta));
}

void main() {
  // Keep the center clear when the Browser pane is taller than the design.
  float aspect = 508.0 / 280.0;
  vec2 p = (gl_FragCoord.xy / uResolution - 0.5) * vec2(aspect, -1.0);
  float t = uTime;
  vec2 current = vec2(0.075, -0.053) * t;
  vec2 turbulence = vec2(
    cloudNoise(p * 2.8 + vec2(7.2, 3.9) + current),
    cloudNoise(p * 2.7 + vec2(-3.1, 7.4) - 0.77 * current)
  ) - 0.5;
  vec2 water = p + 0.39 * turbulence;
  float folds = cloudNoise(water * 5.8 + 0.43 * current + 2.1 * turbulence);
  float feather = smoothstep(0.13, 0.82, folds);

  float phase = (6.2831853 / 8.4) * t;
  vec2 radii = vec2(0.52 * aspect, 0.55);
  float c = cos(phase), s = sin(phase);
  vec2 movingWater = radii * (mat2(c, -s, s, c) * (water / radii));

  float left = mistBank(
    movingWater,
    vec2(-0.52 * aspect + 0.045 * sin(t * 0.37), -0.014 + 0.052 * sin(t * 0.31 + 0.3)),
    vec2(0.31, 0.36),
    -0.26
  );
  float right = mistBank(
    movingWater,
    vec2(0.54 * aspect + 0.050 * sin(t * 0.29 + 1.7), 0.09 + 0.052 * sin(t * 0.24 - 0.22)),
    vec2(0.36, 0.34),
    0.27
  );
  float upper = mistBank(
    water,
    vec2(-0.17 + 0.16 * sin(t * 0.28 + 0.7), -0.61 + 0.06 * cos(t * 0.21)),
    vec2(0.71, 0.26),
    0.08
  );
  float lower = mistBank(
    water,
    vec2(0.21 + 0.24 * sin(t * 0.19 + 0.6), 0.63 + 0.07 * sin(t * 0.28)),
    vec2(0.67, 0.29),
    -0.16
  );
  float leftTail = mistBank(movingWater, vec2(-0.54 * aspect, 0.48), vec2(0.48, 0.20), 0.36);

  float sky = (0.95 * left + 1.16 * right + 0.32 * leftTail) * (0.78 + 0.30 * feather);
  float veil = (0.08 + 0.56 * upper + 0.46 * lower + 0.14 * leftTail) * (0.91 + 0.16 * feather);
  float thickness = sky + veil;
  vec3 color = mix(MIST, BLUE, sky / thickness);
  float opacity = min(0.72, 1.0 - exp(-thickness * 1.30));
  outColor = vec4(color, opacity);
}
`;

const FRAME_INTERVAL_MS = 1_000 / 30;
const MAX_PIXELS = 64_000;

function linkProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) {
      gl.deleteProgram(program);
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}

export function drawAgentBrowserHalo(canvas: HTMLCanvasElement): (() => void) | undefined {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
  });
  if (!gl) return;
  const program = linkProgram(gl);
  if (!program) return;
  gl.useProgram(program);
  const resolution = gl.getUniformLocation(program, "uResolution");
  const time = gl.getUniformLocation(program, "uTime");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let lastFrame = 0;
  let elapsed = 0;
  let onScreen = false;
  let contextLost = false;

  const paint = () => {
    if (!canvas.width || !canvas.height || contextLost) return;
    gl.uniform1f(time, elapsed / 1_000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (canvas.dataset.painted === undefined) canvas.dataset.painted = "";
  };
  const tick = (now: number) => {
    const delta = now - lastFrame;
    if (delta >= FRAME_INTERVAL_MS) {
      elapsed += delta;
      lastFrame = now;
      paint();
    }
    frame = window.requestAnimationFrame(tick);
  };
  const pause = () => {
    window.cancelAnimationFrame(frame);
    frame = 0;
  };
  const update = () => {
    pause();
    if (!onScreen || document.hidden || contextLost) return;
    if (motion.matches) {
      paint();
      return;
    }
    lastFrame = performance.now();
    frame = window.requestAnimationFrame(tick);
  };
  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h || contextLost) return;
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(resolution, canvas.width, canvas.height);
    paint();
  };
  const visibility = new IntersectionObserver(([entry]) => {
    onScreen = entry?.isIntersecting ?? false;
    update();
  });
  const dimensions = new ResizeObserver(resize);
  const onContextLost = () => {
    contextLost = true;
    delete canvas.dataset.painted;
    pause();
  };

  visibility.observe(canvas);
  dimensions.observe(canvas);
  motion.addEventListener("change", update);
  document.addEventListener("visibilitychange", update);
  canvas.addEventListener("webglcontextlost", onContextLost);
  resize();

  return () => {
    pause();
    visibility.disconnect();
    dimensions.disconnect();
    motion.removeEventListener("change", update);
    document.removeEventListener("visibilitychange", update);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    gl.deleteProgram(program);
    delete canvas.dataset.painted;
  };
}
