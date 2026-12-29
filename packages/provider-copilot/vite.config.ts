// bottega: Keep defineConfig import so knip 6.34 recognizes vite-plus in this package.
import { defineConfig } from "vite-plus";
import packageConfig from "../../vite.package.config.ts";

export default defineConfig(packageConfig);
