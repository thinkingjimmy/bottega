/**
 * [INPUT]: Kubai Line artwork and an instance ID owned by the rendering surface.
 * [OUTPUT]: SVG paths with local mask references, for React controls and DOM menus.
 * [POS]: The two renderers share the exact same geometry without parsing SVG markup.
 * [PROTOCOL]: Update this header when making changes.
 */
import { artwork } from "./artwork";

export type Drawing = keyof typeof artwork;
type Attributes = Readonly<Record<string, string | number>>;
type ElementFactory<T> = (
  tag: "path" | "mask" | "rect" | "defs",
  attrs: Attributes,
  children?: T[],
) => T;

interface Layer {
  readonly d: string;
  readonly cutout?: readonly Attributes[];
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeLinecap?: string;
  readonly strokeWidth?: number;
  readonly transform?: string;
}

const bounds = { x: -6, y: -6, width: 36, height: 36 };

export function draw<T>(name: Drawing, instance: string, element: ElementFactory<T>): T[] {
  const layers: readonly (string | Layer)[] = artwork[name];
  const masks: T[] = [];
  const paths = layers.map((layer) => {
    if (typeof layer === "string") return element("path", { d: layer });
    const { cutout, ...path } = layer;
    if (!cutout) return element("path", path);
    // A hidden instance must never supply another instance's mask.
    const id = `${instance}-${masks.length}`;
    masks.push(
      element("mask", { id, maskUnits: "userSpaceOnUse", ...bounds }, [
        element("rect", { ...bounds, fill: "#fff", stroke: "none" }),
        ...cutout.map((attrs) => element("path", { stroke: "#000", ...attrs })),
      ]),
    );
    return element("path", { ...path, mask: `url(#${id})` });
  });
  if (masks.length) paths.unshift(element("defs", {}, masks));
  return paths;
}
