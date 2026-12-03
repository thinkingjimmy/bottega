/**
 * [INPUT]: A canvas and grid overlay, the resolved appearance, and Bottega theme colors.
 * [OUTPUT]: createOnboardingSky with resize, appearance, playback, and disposal controls.
 * [POS]: Shared dot-matrix renderer for desktop onboarding and the website hero.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_COLORS } from "@t3tools/shared/bottega/theme";

type Rgb = readonly [number, number, number];
type Appearance = "dark" | "light";

// The band blends --bottega-sky-1 → 2 → 3; dense cores move toward --bottega-sky-core. Dark adds
// light onto the night sky, light lays ink onto paper.
const SKY = {
  dark: { gain: 0.95, inkOnPaper: false },
  light: { gain: 0.72, inkOnPaper: true },
} satisfies Record<Appearance, { gain: number; inkOnPaper: boolean }>;
const SKY_TOKENS = ["sky-1", "sky-2", "sky-3", "sky-core"] as const;

// One canvas pixel per dot, scaled up without smoothing; the grid overlay draws the gaps. So the
// GPU shades one pixel per dot (about 50k on a laptop screen), not one per screen pixel.
const CELL_PX = 5;
const FRAME_MS = 1000 / 30;

const VERTEX = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

// The band stays where it is; the cloud texture inside it moves along the band (down-left to
// up-right), about three dots a second, and a slow warp changes the shape of the clumps.
const FRAGMENT = `precision highp float;
uniform vec2 uRes; uniform float uT, uAspect, uGain, uInk;
uniform vec3 uBg, uS0, uS1, uS2, uCore;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);float a=hash(i),b=hash(i+vec2(1,0)),c=hash(i+vec2(0,1)),d=hash(i+vec2(1,1));return a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y;}
float fbm(vec2 p){return noise(p)*.5+noise(p*2.03+vec2(17.1,-4.3))*.3+noise(p*4.07+vec2(-9.7,6.1))*.2;}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; float nx=uv.x, ny=1.-uv.y, t=uT;
  vec2 p=vec2(nx*uAspect,ny);
  vec2 wind=vec2(t*.022,-t*.012);
  vec2 warp=vec2(fbm(p*1.3+wind*.6+vec2(0.,t*.006)),fbm(p*1.3+vec2(5.2,1.3)-wind*.4))-.5;
  float curve=.74-nx+.3*nx*nx;
  float width=.12+.08*noise(vec2(nx*2.5,3.3));
  float off=ny-curve;
  float band=exp(-(off*off)/(width*width));
  float halo=exp(-(off*off)/(width*width*7.))*.22;
  vec2 q=p-wind+warp*.45;
  float n=fbm(q*3.4);
  float detail=fbm(q*12.+40.);
  float lo=off+.03*(n-.5);
  float lane=1.-.6*exp(-(lo*lo)/(width*width*.07))*noise((q+vec2(8.,0.))*4.);
  float clump=smoothstep(.28,.72,n);
  float density=min(1.,band*(.12+1.25*clump*clump)*(.6+.8*detail)*lane+halo*clump*1.1+.012+.012*detail)*.95;
  float hue=noise(q*2.2+50.);
  vec3 col=hue<.5?mix(uS0,uS1,hue*2.):mix(uS1,uS2,(hue-.5)*2.);
  float dense=density>.62?(density-.62)/.38:0.;
  vec3 ink=mix(col,uCore,dense);
  float a=min(uInk>.5?.82:1.,density*uGain);
  vec3 o=uInk>.5?mix(uBg,ink,a):min(vec3(1.),uBg+ink*a);
  gl_FragColor=vec4(o,1.);
}`;

// Any CSS color, including oklch, read back through a 1×1 canvas.
function toRgb(color: string): Rgb {
  const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!probe) return [0, 0, 0];
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

// A tile in device pixels with a one-device-pixel gap on its right and bottom edges.
function gridTile(bg: Rgb) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = Math.round(CELL_PX * dpr);
  const gap = Math.max(1, Math.round(dpr));
  const tile = document.createElement("canvas");
  tile.width = tile.height = size;
  const context = tile.getContext("2d");
  if (context === null) return "none";
  context.fillStyle = `rgb(${bg.join(" ")})`;
  context.fillRect(size - gap, 0, gap, size);
  context.fillRect(0, size - gap, size, gap);
  return `url(${tile.toDataURL()})`;
}

function compile(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  if (program === null) return null;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (shader === null) {
      gl.deleteProgram(program);
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const buffer = gl.createBuffer();
  if (buffer === null) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  return {
    time: gl.getUniformLocation(program, "uT"),
    uniform: (name: string) => gl.getUniformLocation(program, name),
    dispose: () => {
      gl.useProgram(null);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

export interface OnboardingSky {
  readonly resize: () => void;
  readonly setAppearance: (appearance: Appearance) => void;
  readonly setAnimating: (value: boolean) => void;
  readonly dispose: () => void;
}

/**
 * Draws at up to 30 fps while visible and enabled. The caller shows its static backdrop until paint.
 */
export function createOnboardingSky(
  canvas: HTMLCanvasElement,
  grid: HTMLElement,
  onPainted: (painted: boolean) => void,
): OnboardingSky {
  const gl = canvas.getContext("webgl", {
    antialias: false,
    alpha: false,
    powerPreference: "low-power",
  });
  let renderer = gl === null ? null : compile(gl);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let lastDraw = 0;
  let elapsed = 0;
  let animating = true;
  let sized = false;
  let appearance: Appearance = "light";

  const draw = () => {
    if (gl === null || renderer === null || !sized) return;
    gl.uniform1f(renderer.time, elapsed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const moving = () => renderer !== null && animating && !reducedMotion.matches && !document.hidden;
  const tick = (now: number) => {
    if (!moving()) return;
    if (now - lastDraw >= FRAME_MS) {
      elapsed += (now - lastDraw) / 1000;
      draw();
      lastDraw = now;
    }
    frame = requestAnimationFrame(tick);
  };
  const loop = () => {
    cancelAnimationFrame(frame);
    if (!moving()) return;
    lastDraw = performance.now();
    frame = requestAnimationFrame(tick);
  };

  const resize = () => {
    const width = canvas.parentElement?.clientWidth ?? 0;
    const height = canvas.parentElement?.clientHeight ?? 0;
    if (gl === null || renderer === null || width === 0 || height === 0) return;
    const cols = Math.ceil(width / CELL_PX);
    const rows = Math.ceil(height / CELL_PX);
    canvas.width = cols;
    canvas.height = rows;
    canvas.style.width = `${cols * CELL_PX}px`;
    canvas.style.height = `${rows * CELL_PX}px`;
    gl.viewport(0, 0, cols, rows);
    gl.uniform2f(renderer.uniform("uRes"), cols, rows);
    gl.uniform1f(renderer.uniform("uAspect"), width / height);
    sized = true;
    draw();
    onPainted(true);
  };

  const setAppearance = (next: Appearance) => {
    appearance = next;
    if (gl === null || renderer === null) return;
    const styles = getComputedStyle(canvas);
    const bg = toRgb(styles.backgroundColor);
    grid.style.backgroundImage = gridTile(bg);
    grid.style.backgroundSize = `${CELL_PX}px ${CELL_PX}px`;
    const sky = SKY[appearance];
    const rgb = (color: Rgb) => color.map((channel) => channel / 255);
    const palette = BOTTEGA_COLORS[appearance];
    const [s0, s1, s2, core] = SKY_TOKENS.map((token) => {
      const color = styles.getPropertyValue(`--bottega-${token}`).trim() || palette[token];
      return rgb(toRgb(color));
    });
    const { uniform } = renderer;
    gl.uniform3fv(uniform("uBg"), rgb(bg));
    gl.uniform3fv(uniform("uS0"), s0!);
    gl.uniform3fv(uniform("uS1"), s1!);
    gl.uniform3fv(uniform("uS2"), s2!);
    gl.uniform3fv(uniform("uCore"), core!);
    gl.uniform1f(uniform("uGain"), sky.gain);
    gl.uniform1f(uniform("uInk"), sky.inkOnPaper ? 1 : 0);
    draw();
  };

  const onContextLost = (event: Event) => {
    event.preventDefault();
    renderer = null;
    sized = false;
    loop();
    onPainted(false);
  };
  const onContextRestored = () => {
    if (gl === null) return;
    renderer = compile(gl);
    setAppearance(appearance);
    resize();
    loop();
  };

  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  document.addEventListener("visibilitychange", loop);
  reducedMotion.addEventListener("change", loop);
  loop();
  return {
    resize,
    setAppearance,
    setAnimating: (value) => {
      if (animating === value) return;
      animating = value;
      loop();
    },
    dispose: () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      document.removeEventListener("visibilitychange", loop);
      reducedMotion.removeEventListener("change", loop);
      renderer?.dispose();
    },
  };
}
