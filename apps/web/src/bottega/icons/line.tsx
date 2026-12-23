/**
 * [INPUT]: A local drawing name and standard icon component props.
 * [OUTPUT]: A ref-forwarding SVG that keeps the caller's size, color and accessible name.
 * [POS]: React adapter for Bottega icons. It does not intercept other Lucide imports.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { LucideIcon, LucideProps } from "lucide-react";
import { createElement, forwardRef, useId, type ReactElement } from "react";
import { artwork } from "./artwork";
import { draw, type Drawing } from "./drawing";

function paths(name: Drawing, instance: string) {
  let key = 0;
  return draw<ReactElement>(name, instance, (tag, attrs, children) =>
    createElement(tag, { ...attrs, key: key++ }, children),
  );
}

function MaskedPaths({ name }: { name: Drawing }) {
  return paths(name, useId());
}

export type LineIcon = LucideIcon & { readonly drawing: Drawing };

export function lineIcon(name: Drawing, weight = 2): LineIcon {
  // Most drawings have no masks. Reuse their immutable elements across repeated rows.
  const geometry = artwork[name].some((layer) => typeof layer !== "string" && "cutout" in layer) ? (
    <MaskedPaths name={name} />
  ) : (
    paths(name, "")
  );
  const Icon = forwardRef<SVGSVGElement, LucideProps>(function LineIcon(
    {
      size = 24,
      color = "currentColor",
      strokeWidth = weight,
      absoluteStrokeWidth,
      children,
      ...props
    },
    ref,
  ) {
    const decorative =
      !children && !props.role && !props["aria-label"] && !props["aria-labelledby"];
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke={color}
        strokeWidth={absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={decorative || undefined}
        data-bottega-icon={name}
        {...props}
      >
        {geometry}
        {children}
      </svg>
    );
  });
  Icon.displayName = `LineIcon(${name})`;
  return Object.assign(Icon, { drawing: name });
}
