/**
 * [INPUT]: Uses Three.js, the fold shader, and the licensed chassis and localized Bottega textures.
 * [OUTPUT]: Provides one-shot playback with a fixed rear-camera wing, a shared display hinge, room-lit black finishes with one even rim, and a turn from the hinge edge to the front.
 * [POS]: WebGL renderer for the foldable homepage story.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Group,
  HemisphereLight,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { screenBezel, screenMaterial } from "./fold-shader";

const ASSETS = "/foldable";
const INNER_WIDTH = 0.757;
const COVER_WIDTH = 0.363;
const SCREEN_HEIGHT = 0.529;
const DISPLAY_Y = -0.00136;
const INNER_Z = 0.026;
const COVER_Z = 0;
const HINGE_Z = INNER_Z + 0.001;
const CHASSIS_DEPTH_SCALE = 0.55;
// The camera wing faces the lens with its back, whose rounder edge reads narrower and whose outline
// runs taller than the cover wing; these factors give the open phone one even rim.
const REAR_WING_FIT_X = 1.0073;
const REAR_WING_FIT_Y = 0.995;
const DISTANCE = 1.7;
const UNFOLD_MS = 3100;
const HOLD_MS = 700;
// The closed phone starts a quarter turn toward its hinge and squares up as it opens.
const CLOSED_YAW = 0.32;
const CLOSED_PITCH = -0.1;
const OPEN_PITCH = -0.035;
// Off to the left, so the glass only catches it as the cover swings away, never at rest.
const GLINT = new Vector3(-0.75, 0.2, 0.65).normalize();

export interface FoldableScene {
  play(onComplete: () => void): () => void;
  dispose(): void;
}

function theme() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export async function createFoldableScene(
  host: HTMLDivElement,
  locale: string,
  signal: AbortSignal,
  onContextLost: () => void,
): Promise<FoldableScene> {
  const textureLoader = new TextureLoader();
  async function loadAtlas(appearance: ReturnType<typeof theme>) {
    const texture = await textureLoader.loadAsync(`${ASSETS}/${appearance}/${locale}.webp`);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearMipmapLinearFilter;
    return texture;
  }

  const appearance = theme();
  const [model, initialAtlas] = await Promise.all([
    new GLTFLoader().loadAsync(`${ASSETS}/phone.glb`),
    loadAtlas(appearance),
  ]);
  if (signal.aborted) initialAtlas.dispose();
  signal.throwIfAborted();

  const coverWing = model.scene.getObjectByName("WingB");
  const rearCameraWing = model.scene.getObjectByName("WingA");
  const spine = model.scene.getObjectByName("Spine");
  if (!coverWing?.parent || !rearCameraWing || !spine) {
    throw new Error("The foldable model is missing a wing or hinge.");
  }

  // The asset has its camera housing on the left wing. Reflect the wings to keep it fixed on the right.
  const depthOffset = INNER_Z * (1 - CHASSIS_DEPTH_SCALE);
  for (const wing of [coverWing, rearCameraWing]) {
    wing.scale.set(-1, 1, CHASSIS_DEPTH_SCALE);
    wing.position.z = depthOffset;
  }
  rearCameraWing.scale.x *= REAR_WING_FIT_X;
  rearCameraWing.scale.y *= REAR_WING_FIT_Y;
  spine.scale.z *= CHASSIS_DEPTH_SCALE;
  spine.position.z = depthOffset + spine.position.z * CHASSIS_DEPTH_SCALE;

  // A black satin body; the room environment picks out its rounded edges.
  const finishes = new Map([
    ["chassis", { color: 0x151619, metalness: 0.2, roughness: 0.4 }],
    ["chassis-light", { color: 0x1b1c20, metalness: 0.2, roughness: 0.36 }],
    // Only the camera wing has a frame mesh; it matches the satin edge of the cover wing.
    ["frame", { color: 0x1b1c20, metalness: 0.2, roughness: 0.36 }],
  ]);
  // The cover wing faces the lens with its display side, where the asset puts a dark mask around the
  // display; the camera wing faces it with its plain back. Give both the same face around the glass.
  const coverParts = new Set<Object3D>();
  coverWing.traverse((part) => coverParts.add(part));
  model.scene.traverse((object) => {
    if (!(object instanceof Mesh) || !(object.material instanceof MeshStandardMaterial)) return;
    if (
      coverParts.has(object) &&
      (object.material.name === "black" || object.material.name === "trim")
    ) {
      object.material = object.material.clone();
      object.material.name = "chassis-light";
    }
    const { material } = object;
    if (material.name === "display" || material.name === "glass") object.visible = false;
    const finish = finishes.get(material.name);
    if (finish === undefined) return;
    material.color.setHex(finish.color);
    material.metalness = finish.metalness;
    material.roughness = finish.roughness;
  });

  const scene = new Scene();
  const keyLight = new DirectionalLight(0xfffcf5, 2.6);
  keyLight.position.set(-0.6, 1, 1.2);
  const rimLight = new DirectionalLight(0xe8edf5, 2);
  rimLight.position.set(0.6, 0.2, -0.6);
  scene.add(new HemisphereLight(0xffffff, 0xb5baa8, 1.8), keyLight, rimLight);
  const rig = new Group();
  const pivot = new Group();
  pivot.position.z = HINGE_Z;
  coverWing.parent.add(pivot);
  pivot.add(coverWing);
  coverWing.position.z -= HINGE_Z;
  rig.add(model.scene);
  scene.add(rig);

  const eye = new Vector3(0, 0, DISTANCE);
  const angle = { value: Math.PI };
  const atlas = { value: initialAtlas };
  const viewEye = { value: eye.clone() };
  const glintDirection = { value: GLINT.clone() };
  const projection = {
    atlas,
    angle,
    eye,
    hingeDepth: HINGE_Z,
    projectionDepth: INNER_Z,
    viewEye,
    glintDirection,
  };
  const innerCenter = new Vector3(0, DISPLAY_Y, INNER_Z);
  const coverCenter = new Vector3(-0.197, DISPLAY_Y, COVER_Z);
  const inner = new Mesh(
    new PlaneGeometry(
      INNER_WIDTH + 2 * screenBezel,
      SCREEN_HEIGHT + 2 * screenBezel,
      96,
      1,
    ).translate(innerCenter.x, innerCenter.y, innerCenter.z),
    screenMaterial({
      ...projection,
      size: new Vector2(INNER_WIDTH, SCREEN_HEIGHT),
      center: innerCenter,
    }),
  );
  inner.frustumCulled = false;
  rig.add(inner);

  const cover = new Mesh(
    new PlaneGeometry(COVER_WIDTH + 2 * screenBezel, SCREEN_HEIGHT + 2 * screenBezel),
    screenMaterial({
      ...projection,
      size: new Vector2(COVER_WIDTH, SCREEN_HEIGHT),
      center: coverCenter,
      cover: true,
    }),
  );
  cover.position.copy(coverCenter);
  cover.position.z -= HINGE_Z;
  cover.rotation.y = Math.PI;
  pivot.add(cover);

  // Supersampling keeps the thin screen edge smooth without multisample depth leaks.
  const renderer = new WebGLRenderer({ alpha: true });
  renderer.setPixelRatio(MathUtils.clamp(window.devicePixelRatio, 1.5, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 1.35;
  room.dispose();
  pmrem.dispose();
  renderer.debug.onShaderError = () => {
    throw new Error("Could not compile the foldable display shader.");
  };

  const camera = new PerspectiveCamera(32, 1, 0.1, 5);
  camera.position.z = DISTANCE;

  let currentTheme = appearance;
  let frame = 0;
  let openness = 0;
  let disposed = false;

  function render() {
    angle.value = (1 - openness) * Math.PI;
    pivot.rotation.y = angle.value;
    spine!.rotation.y = angle.value / 2;
    rig.rotation.set(
      MathUtils.lerp(CLOSED_PITCH, OPEN_PITCH, openness),
      CLOSED_YAW * (1 - openness),
      0,
    );
    rig.updateMatrixWorld();
    viewEye.value.copy(camera.position);
    rig.worldToLocal(viewEye.value);
    glintDirection.value.copy(GLINT).applyQuaternion(rig.quaternion.clone().invert());
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    // The cover swings toward the lens mid-fold, so leave room above and below the open phone.
    const pixelsPerUnit = Math.min(width / 0.94, height / 0.78);
    camera.aspect = width / height;
    camera.fov = MathUtils.radToDeg(2 * Math.atan(height / pixelsPerUnit / 2 / DISTANCE));
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    render();
  }

  const dimensions = new ResizeObserver(resize);
  function refreshAppearance() {
    const next = theme();
    if (next === currentTheme) return;
    currentTheme = next;
    void loadAtlas(next)
      .then((texture) => {
        if (disposed || next !== theme()) {
          texture.dispose();
          return;
        }
        atlas.value.dispose();
        atlas.value = texture;
        render();
      })
      .catch(onContextLost);
  }
  const appearanceChanges = new MutationObserver(refreshAppearance);

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    dimensions.disconnect();
    appearanceChanges.disconnect();
    renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
    renderer.domElement.remove();
    atlas.value.dispose();
    scene.environment?.dispose();
    const materials = new Set<Material>();
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      object.geometry.dispose();
      for (const material of [object.material].flat()) materials.add(material);
    });
    for (const material of materials) material.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  try {
    resize();
    host.append(renderer.domElement);
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    dimensions.observe(host);
    appearanceChanges.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    refreshAppearance();
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    play(onComplete) {
      cancelAnimationFrame(frame);
      openness = 0;
      render();
      let start: number | undefined;
      const tick = (time: number) => {
        start ??= time;
        const progress = MathUtils.clamp((time - start - HOLD_MS) / UNFOLD_MS, 0, 1);
        openness = (1 - Math.cos(Math.PI * progress)) / 2;
        render();
        if (progress < 1) frame = requestAnimationFrame(tick);
        else onComplete();
      };
      frame = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frame);
    },
    dispose,
  };
}
