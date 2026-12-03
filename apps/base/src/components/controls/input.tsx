/**
 * [INPUT]: React native input props, shared class merging and UI theme utilities.
 * [OUTPUT]: Provides Input with compact and large form sizes, native refs and accessible focus/error states.
 * [POS]: Base UI primitive ported from the legacy UI package.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as React from "react";

import { cn } from "../lib/utils";

type InputProps = Omit<React.ComponentProps<"input">, "size"> & {
  size?: "default" | "lg";
};

function Input({ className, size = "default", type, ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      data-size={size}
      className={cn(
        "h-7 w-full min-w-0 rounded-md border border-input bg-input/20 px-2 py-0.5 text-sm transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-xs/relaxed file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 md:text-xs/relaxed dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        size === "lg" && "h-10 px-3 text-[15px] md:text-[15px]",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
