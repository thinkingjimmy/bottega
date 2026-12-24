/**
 * [INPUT]: Open Artifact type IDs and the Web icon library.
 * [OUTPUT]: Icons shared by composer actions, cards, and the artifact launcher.
 * [POS]: Keeps artifact imagery consistent in the Web and Electron clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import type { LucideIcon } from "lucide-react";
import {
  WhiteboardIcon,
  ChartBarIcon,
  FileIcon,
  LayoutTemplateIcon,
  SwatchBookIcon,
  PresentationIcon,
  TableIcon,
  ClapperboardIcon,
} from "~/bottega/icons";

export const artifactTypeIcons = {
  design: LayoutTemplateIcon,
  slides: PresentationIcon,
  docs: FileIcon,
  whiteboard: WhiteboardIcon,
  sheets: TableIcon,
  data: ChartBarIcon,
  "design-system": SwatchBookIcon,
  motion: ClapperboardIcon,
} satisfies Record<OpenArtifactTypeId, LucideIcon>;
