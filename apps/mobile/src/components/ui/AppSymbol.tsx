import IconGitBranch from "@tabler/icons-react-native/IconGitBranch";
import IconGitMerge from "@tabler/icons-react-native/IconGitMerge";
import IconGitCommit from "@tabler/icons-react-native/IconGitCommit";
import IconGitPullRequestClosed from "@tabler/icons-react-native/IconGitPullRequestClosed";
import IconGitPullRequestDraft from "@tabler/icons-react-native/IconGitPullRequestDraft";
import type { SFSymbol } from "expo-symbols";
import IconCircleDot from "@tabler/icons-react-native/IconCircleDot";
import IconGitPullRequest from "@tabler/icons-react-native/IconGitPullRequest";
import IconFileDiff from "@tabler/icons-react-native/IconFileDiff";
import IconRobot from "@tabler/icons-react-native/IconRobot";
import IconUserExclamation from "@tabler/icons-react-native/IconUserExclamation";
import { SymbolView as ExpoSymbolView } from "expo-symbols";
import { withUniwind } from "uniwind";
// bottega: Register bespoke Space and calibrated Pull Request dock glyphs.
import { SpaceTabIcon, SpaceTabIconFilled } from "../../features/apps/workspace/SpaceTabIcon";
import { TrackTabIcon, TrackTabIconFilled } from "../../features/apps/workspace/TrackTabIcon";
import IconCircleDotFilled from "@tabler/icons-react-native/IconCircleDotFilled";
import type { AppSymbolViewProps } from "./AppSymbol.android";

export type { SFSymbol } from "expo-symbols";
export type { AppSymbolName, AppSymbolViewProps } from "./AppSymbol.android";

const CUSTOM_ICONS = {
  "file.diff": IconFileDiff,
  "arrow.triangle.pull": IconGitPullRequest,
  "arrow.triangle.merge": IconGitMerge,
  "arrow.triangle.branch": IconGitBranch,
  "arrow.branch": IconGitBranch,
  "git.pull-request.closed": IconGitPullRequestClosed,
  "git.pull-request.draft": IconGitPullRequestDraft,
  "git.commit": IconGitCommit,
  "git.issue": IconCircleDot,
  // bottega: Register bespoke Space, Issue filled, and calibrated PR dock glyphs.
  "git.issue.fill": IconCircleDotFilled,
  "bottega.space": SpaceTabIcon,
  "bottega.space.fill": SpaceTabIconFilled,
  "git.track": TrackTabIcon,
  "git.track.fill": TrackTabIconFilled,
  robot: IconRobot,
  "user.exclamation": IconUserExclamation,
};

function AppSymbolView(props: AppSymbolViewProps) {
  const name = typeof props.name === "string" ? props.name : props.name.ios;
  const CustomIcon = CUSTOM_ICONS[name as keyof typeof CUSTOM_ICONS];
  if (CustomIcon) {
    return (
      <CustomIcon
        accessibilityLabel={props.accessibilityLabel}
        color={props.tintColor}
        size={props.size}
        // bottega: Tabler outlines use a 24-unit grid and need an explicit light weight.
        strokeWidth={props.weight === "light" ? 1.6 : 2}
        style={props.style}
        testID={props.testID}
      />
    );
  }

  return <ExpoSymbolView {...props} name={name as SFSymbol} />;
}

export const SymbolView = withUniwind(AppSymbolView);
