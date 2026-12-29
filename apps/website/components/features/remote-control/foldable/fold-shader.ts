/**
 * [INPUT]: Uses the scene's hinge depth, the flexible strip from akashtdev/iphone-duo-animation, and the screen shader from chuspeeism/iphone-duo.
 * [OUTPUT]: Creates screen materials with a fixed front-view projection, edge-driven blur, and an orientation-driven glass sheen.
 * [POS]: Deforms the folding display in the Remote Control demo.
 * [PROTOCOL]: Update this header when making changes.
 */

// Copyright (c) 2026 Akash T and jadon7. MIT notices are in public/features/remote-control/NOTICE.txt.
import { ShaderMaterial, Vector2, Vector4, type Texture, type Vector3 } from "three";

// The glass edge meets the chassis front rim; a wider glass overhangs the body at an angle.
export const screenBezel = 0.0032;
const innerShare = 424 / (424 + 205);

const vertexShader = `
uniform float foldAngle;
uniform float hingeDepth;
uniform vec3 screenCenter;
varying vec2 vScreenUv;
varying vec3 vUIPosition;
varying vec3 vGlassNormal;

vec2 rotateHinge(vec2 p) {
  float c = cos(foldAngle), s = sin(foldAngle);
  p.y -= hingeDepth;
  return vec2(c * p.x + s * p.y, -s * p.x + c * p.y + hingeDepth);
}

#ifndef COVER
vec2 bendStrip(vec3 p) {
  float halfWidth = 0.018;
  if (p.x >= halfWidth) return vec2(p.x, p.z);
  if (p.x <= -halfWidth) return rotateHinge(p.xz);
  float t = (p.x + halfWidth) / (2.0 * halfWidth);
  float t2 = t*t, t3 = t2*t;
  vec2 a = rotateHinge(vec2(-halfWidth, p.z));
  vec2 b = vec2(halfWidth, p.z);
  vec2 ta = 2.0 * halfWidth * vec2(cos(foldAngle), -sin(foldAngle));
  vec2 tb = vec2(2.0 * halfWidth, 0.0);
  return (2.0*t3-3.0*t2+1.0)*a + (t3-2.0*t2+t)*ta + (-2.0*t3+3.0*t2)*b + (t3-t2)*tb;
}
#endif

void main() {
  vec3 p = position;
  #ifdef COVER
    vec3 flatCover = screenCenter + vec3(-p.x, p.y, 0.0);
    vec2 folded = rotateHinge(flatCover.xz);
    vUIPosition = vec3(folded.x, flatCover.y, folded.y);
    vGlassNormal = vec3(-sin(foldAngle), 0.0, -cos(foldAngle));
  #else
    p.xz = bendStrip(position);
    vUIPosition = p;
    float flatness = smoothstep(-0.018, 0.018, position.x);
    float tilt = foldAngle * (1.0 - flatness);
    vGlassNormal = vec3(sin(tilt), 0.0, cos(tilt));
  #endif
  vScreenUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const fragmentShader = `
uniform sampler2D screenAtlas;
uniform float innerShare;
uniform float screenRow;
uniform float foldAngle;
uniform float hingeDepth;
uniform vec3 uiReferenceEye;
uniform vec3 screenCenter;
uniform vec2 screenSize;
uniform vec4 uiFrame;
uniform vec2 uiPixel;
uniform float projectionDepth;
uniform float bezel;
uniform vec3 viewEye;
uniform vec3 glintDirection;
varying vec2 vScreenUv;
varying vec3 vUIPosition;
varying vec3 vGlassNormal;

float roundedCorner(vec2 position, vec2 size, float radius) {
  return length(max(abs(position) - 0.5 * size + radius, 0.0)) - radius;
}

// Display corners, concentric with the chassis; the cover's hinge side stays nearly square.
float displayRadius(float x) {
  #ifdef COVER
    return mix(0.008, 0.048, step(0.5, x));
  #else
    return 0.048;
  #endif
}

// The projected image keeps the display's rounded corners, so a tilted panel never shows a square one.
float imageCoverage(vec2 sourceUV, vec2 width) {
  vec2 edge = max(width * screenSize, vec2(1e-5));
  float outside = roundedCorner((sourceUV - 0.5) * screenSize, screenSize, displayRadius(sourceUV.x));
  return 1.0 - smoothstep(-max(edge.x, edge.y), max(edge.x, edge.y), outside);
}

vec3 sampleScreen(vec2 uv, float lod) {
  lod = min(lod, 6.0);
  // Keep mip samples inside their panel in the shared atlas.
  vec2 inset = uiPixel * 0.5 * exp2(ceil(lod));
  uv = clamp(uv, inset, 1.0 - inset);
  #ifdef COVER
    uv.x = innerShare + uv.x * (1.0 - innerShare);
  #else
    uv.x *= innerShare;
  #endif
  // Each row pairs the inner display with the cover. Texture coordinates start at the bottom.
  uv.y = (3.0 - screenRow + uv.y) * 0.25;
  return textureLod(screenAtlas, uv, lod).rgb;
}

vec3 projectDisplay() {
  float depth = (projectionDepth - uiReferenceEye.z) / (vUIPosition.z - uiReferenceEye.z);
  vec2 projected = uiReferenceEye.xy + (vUIPosition.xy - uiReferenceEye.xy) * depth;
  vec2 sourceUV = (projected - uiFrame.xy) / uiFrame.zw;
  #ifdef COVER
    float c = cos(foldAngle), s = sin(foldAngle);
    vec2 hingeEdge = vec2(screenCenter.x + screenSize.x * 0.5, screenCenter.z - hingeDepth);
    vec2 foldedEdge = vec2(c * hingeEdge.x + s * hingeEdge.y,
      -s * hingeEdge.x + c * hingeEdge.y + hingeDepth);
    float edgeDepth = (projectionDepth - uiReferenceEye.z) / (foldedEdge.y - uiReferenceEye.z);
    float anchorX = uiReferenceEye.x + (foldedEdge.x - uiReferenceEye.x) * edgeDepth;
    sourceUV.x = (projected.x - anchorX) / uiFrame.z;
    float progress = clamp((3.141592654 - foldAngle) / 1.570796327, 0.0, 1.0);
    float edge = sourceUV.x;
  #else
    float progress = clamp(foldAngle / 1.570796327, 0.0, 1.0);
    float edge = 1.0 - 2.0 * sourceUV.x;
  #endif
  float motion = smoothstep(0.0, 1.0, progress);
  float blurGradient = clamp(edge, 0.0, 1.0);
  float darkenGradient = clamp((edge - 0.2) / 0.8, 0.0, 1.0);
  float effect = motion * pow(darkenGradient, 1.35);
  float radius = (72.0 / 1878.0 / uiPixel.y) * motion * pow(blurGradient, 1.35);
  vec2 aa = max(fwidth(sourceUV), uiPixel * 0.5);
  vec2 dx = dFdx(sourceUV) / uiPixel;
  vec2 dy = dFdy(sourceUV) / uiPixel;
  float baseLod = log2(max(1.0, max(length(dx), length(dy))));
  vec3 color = sampleScreen(sourceUV, baseLod) * imageCoverage(sourceUV, aa);

  if (radius > 0.0) {
    float lod = max(baseLod, log2(max(1.0, radius)));
    vec2 footprint = max(aa, uiPixel * radius * 0.75);
    color = vec3(0.0);
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        float wx = x == 0 ? 6.0 : (abs(x) == 1 ? 4.0 : 1.0);
        float wy = y == 0 ? 6.0 : (abs(y) == 1 ? 4.0 : 1.0);
        vec2 sampleUV = sourceUV + vec2(float(x), float(y)) * uiPixel * radius;
        color += sampleScreen(sampleUV, lod) * imageCoverage(sampleUV, footprint) * wx * wy / 256.0;
      }
    }
  }
  return color * (1.0 - min(1.0, effect * 2.0));
}

// Cover glass: a grazing sheen and one catch light, both near zero when a panel faces the lens.
vec3 glass(vec3 color) {
  vec3 n = normalize(vGlassNormal);
  vec3 v = normalize(viewEye - vUIPosition);
  float fresnel = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  float glint = pow(max(dot(reflect(-v, n), glintDirection), 0.0), 24.0);
  return color + vec3(0.32 * fresnel + 0.5 * glint);
}

void main() {
  vec2 glassSize = screenSize + 2.0 * bezel;
  vec2 position = (vScreenUv - 0.5) * glassSize;
  vec2 uv = position / screenSize + 0.5;
  float radius = displayRadius(uv.x);
  if (roundedCorner(position, glassSize, radius + bezel) > 0.0) discard;
  if (roundedCorner(position, screenSize, radius) > 0.0) {
    gl_FragColor = vec4(glass(vec3(0.006, 0.007, 0.009)), 1.0);
    #include <colorspace_fragment>
    return;
  }

  gl_FragColor = vec4(glass(projectDisplay()), 1.0);
  #include <colorspace_fragment>
}
`;

export function screenMaterial({
  atlas,
  row,
  angle,
  eye,
  size,
  center,
  hingeDepth,
  projectionDepth,
  viewEye,
  glintDirection,
  cover = false,
}: {
  atlas: { value: Texture };
  row: number;
  angle: { value: number };
  eye: Vector3;
  size: Vector2;
  center: Vector3;
  hingeDepth: number;
  projectionDepth: number;
  viewEye: { value: Vector3 };
  glintDirection: { value: Vector3 };
  cover?: boolean;
}) {
  const { width, height } = atlas.value.image as HTMLImageElement;
  const closedDepth = 2 * hingeDepth - center.z;
  const scale = cover ? (eye.z - projectionDepth) / (eye.z - closedDepth) : 1;
  const frame = new Vector4(
    (center.x - size.x / 2) * scale,
    (center.y - size.y / 2) * scale,
    size.x * scale,
    size.y * scale,
  );

  return new ShaderMaterial({
    defines: cover ? { COVER: 1 } : {},
    uniforms: {
      screenAtlas: atlas,
      screenRow: { value: row },
      innerShare: { value: innerShare },
      foldAngle: angle,
      hingeDepth: { value: hingeDepth },
      uiReferenceEye: { value: eye },
      screenCenter: { value: center },
      screenSize: { value: size },
      uiFrame: { value: frame },
      uiPixel: {
        value: new Vector2(1 / (width * (cover ? 1 - innerShare : innerShare)), 4 / height),
      },
      projectionDepth: { value: projectionDepth },
      bezel: { value: screenBezel },
      viewEye,
      glintDirection,
    },
    vertexShader,
    fragmentShader,
    toneMapped: false,
    // The glass lies a hair above the chassis rim; the bias keeps it from flickering through at grazing angles.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
}
