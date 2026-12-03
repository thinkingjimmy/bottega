/**
 * [INPUT]: Open Artifact type IDs and the Web icon library.
 * [OUTPUT]: Icons shared by composer actions, cards, and the artifact launcher.
 * [POS]: Keeps artifact imagery consistent in the Web and Electron clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { OpenArtifactTypeId } from "@t3tools/contracts";
import {
  BrushIcon,
  ChartColumnIcon,
  FileTextIcon,
  LayoutTemplateIcon,
  PaletteIcon,
  PresentationIcon,
  Table2Icon,
  VideoIcon,
  type LucideIcon,
} from "lucide-react";

export const artifactTypeIcons = {
  design: LayoutTemplateIcon,
  slides: PresentationIcon,
  docs: FileTextIcon,
  whiteboard: BrushIcon,
  sheets: Table2Icon,
  data: ChartColumnIcon,
  "design-system": PaletteIcon,
  motion: VideoIcon,
} satisfies Record<OpenArtifactTypeId, LucideIcon>;
