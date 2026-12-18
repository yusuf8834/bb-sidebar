import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowTurnBackwardIcon,
  ArrowUp01Icon,
  ArrowUpDownIcon,
  ArrowUpRight01Icon,
  AtIcon,
  BrushCleaningIcon,
  Calendar03Icon,
  Cancel01Icon,
  CancelCircleIcon,
  Car05Icon,
  CheckListIcon,
  Clock01Icon,
  ComputerIcon,
  ComputerTerminal01Icon,
  Mail01Icon,
  MailOpen01Icon,
  Edit02Icon,
  FilterIcon,
  FolderGitIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  HelpCircleIcon,
  Loading03Icon,
  Megaphone01Icon,
  PauseCircleIcon,
  PinIcon,
  PinOffIcon,
  PlugSocketIcon,
  PlusSignIcon,
  Pulse01Icon,
  PulseRectangle01Icon,
  Search01Icon,
  StopCircleIcon,
  Tick02Icon,
  UserAdd01Icon,
  WorkflowCircle03Icon,
  Yoga02Icon,
} from "@hugeicons/core-free-icons";
import { cn } from "../lib/utils";

const ICON_MAP = {
  ArrowTurnBackward: ArrowTurnBackwardIcon,
  ArrowUpDown: ArrowUpDownIcon,
  Clean: BrushCleaningIcon,
  Calendar: Calendar03Icon,
  Car: Car05Icon,
  Check: Tick02Icon,
  ChevronDown: ArrowDown01Icon,
  ChevronLeft: ArrowLeft01Icon,
  ChevronRight: ArrowRight01Icon,
  ChevronUp: ArrowUp01Icon,
  CircleQuestion: HelpCircleIcon,
  CircleX: CancelCircleIcon,
  Clock: Clock01Icon,
  Close: Cancel01Icon,
  Computer: ComputerIcon,
  Edit: Edit02Icon,
  ExternalLink: ArrowUpRight01Icon,
  Filter: FilterIcon,
  FolderGit: FolderGitIcon,
  GitBranch: GitBranchIcon,
  GitPullRequest: GitPullRequestIcon,
  ListTodo: CheckListIcon,
  Loading: Loading03Icon,
  Mail: Mail01Icon,
  MailOpen: MailOpen01Icon,
  Meditation: Yoga02Icon,
  Megaphone: Megaphone01Icon,
  Mention: AtIcon,
  PauseCircle: PauseCircleIcon,
  Pin: PinIcon,
  PinOff: PinOffIcon,
  Plug: PlugSocketIcon,
  Plus: PlusSignIcon,
  Pulse: Pulse01Icon,
  Working: PulseRectangle01Icon,
  Search: Search01Icon,
  StopCircle: StopCircleIcon,
  Terminal: ComputerTerminal01Icon,
  UserRoundPlus: UserAdd01Icon,
  Workflow: WorkflowCircle03Icon,
} as const satisfies Record<string, IconSvgElement>;

export type IconName = keyof typeof ICON_MAP;

export function Icon({
  name,
  className,
  "aria-hidden": ariaHidden,
  "aria-label": ariaLabel,
}: {
  name: IconName;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
  "aria-label"?: string;
}) {
  return (
    <HugeiconsIcon
      icon={ICON_MAP[name]}
      className={cn(className)}
      aria-hidden={ariaHidden}
      aria-label={ariaLabel}
      data-icon={name}
    />
  );
}
