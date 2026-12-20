import type { Band, FindingType, Severity } from '@hussh/engine';
import type { AgentSetup, AgentView } from './agent.ts';
import type { DropView } from './drop.ts';

export type AccountType = 'company' | 'consumer' | 'personal' | 'unknown';

/** This laptop's own count of today. */
export type LocalSummary = Pick<Summary, 'exposure' | 'pastes' | 'cleaned' | 'filesCleaned' | 'destinations'>;

export interface Summary {
  whispers: WhispersProgress[];
  /** When the server last answered; null when these are only this laptop's numbers. */
  syncedAt: number | null;
  offline: boolean;
  /** Average risk of what was sent today, or null when nothing was. */
  exposure: number | null;
  pastes: number;
  cleaned: number;
  /** Files cleaned in the drop zone today. */
  filesCleaned: number;
  destinations: { name: string; pastes: number; risk: number }[];
}

export interface Notice {
  id: string;
  message: string;
  createdAt: string;
}

export interface Settings {
  serverUrl: string;
  registered: boolean;
}

export interface Status extends GuardView {
  notice: Notice | null;
  drop: DropView;
  agent: AgentView;
}

/** Everything the renderer can ask of the main process. */
export interface HusshApi {
  isDev: boolean;
  /** The system blurs what is behind the window. */
  blur: boolean;
  /** Which items to hide, by position in the list. */
  setHidden(hidden: number[]): Promise<void>;
  /** Paste the cleaned text, or leave it on the clipboard when no AI tool is in front. */
  paste(): Promise<void>;
  /** Put the original back for one paste, telling security why. */
  allowOriginal(reason: string): Promise<void>;
  openCompanyTool(): Promise<void>;
  /** Development only. */
  scoreAs(account: 'company' | 'personal' | null): Promise<void>;
  summary(): Promise<Summary>;
  status(): Promise<Status>;
  onStatus(listener: (status: Status) => void): () => void;
  onOpen(listener: () => void): () => void;
  dismissNotice(id: string): Promise<void>;
  /** Size of the island, so that the window can follow it. */
  resize(width: number, height: number): void;
  /** Whether the pointer is over the island; elsewhere clicks pass through. */
  setInteractive(interactive: boolean): void;
  settings(): Promise<Settings>;
  register(serverUrl: string, enrolmentCode: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Files dropped on the island, to be cleaned. */
  dropFiles(files: File[]): Promise<void>;
  /** The same, picked in the system's file dialog. */
  chooseFiles(): Promise<void>;
  cancelDrop(): Promise<void>;
  resetDrop(): Promise<void>;
  showInFolder(id: string): Promise<void>;
  /** Start dragging a cleaned copy out of the island. */
  dragOut(id: string): void;
  openSettings(): Promise<void>;
  /** Whether Agent Guard is in Claude Code's settings, and what installing would add. */
  agentSetup(): Promise<AgentSetup>;
  installAgent(): Promise<AgentSetup>;
  removeAgent(): Promise<AgentSetup>;
  /** Starting with Windows; not available to a development build. */
  startup(): Promise<Startup>;
  setStartup(on: boolean): Promise<Startup>;
}

export interface Startup {
  available: boolean;
  on: boolean;
}

export type Exposure = 0.4 | 0.7 | 1;

/** Where "Open in company AI" goes, from the policy. */
export interface CompanyTool {
  name: string;
  url: string;
}

export interface WhispersProgress {
  asset: string;
  destination: string;
  shared: number;
  total: number;
  /** The security team has an open case about it. */
  raised: boolean;
}

/** This laptop's day, as the server counts it. */
export interface DeviceSummary {
  exposure: number | null;
  pastes: number;
  cleaned: number;
  filesCleaned: number;
  whispers: WhispersProgress[];
  syncedAt: number;
  offline: boolean;
}

export interface ClipItem {
  type: FindingType;
  severity: Severity;
  /** Enough of the value to recognise it, on screen only. */
  shown: string;
  placeholder: string;
  hidden: boolean;
}

/** The copy the guard is holding, ready to show. */
export interface ClipView {
  id: string;
  items: ClipItem[];
  preview: string;
  score: number;
  asCopied: number;
  band: Band;
  /** The AI tool in front, if any. */
  tool: string | null;
}

export interface GuardView {
  pausedUntil: number | null;
  clip: ClipView | null;
  /** An AI tool is in front and policy holds what was copied. */
  held: boolean;
  companyTool: string | null;
  /** The context judge found something in the current copy that no pattern would. */
  judged: { title: string; score: number; tool: string } | null;
  /** Something that just happened. `seq` changes for each. */
  flash: { seq: number; kind: 'pasted' | 'filled' | 'ready' | 'original'; count: number; score: number } | null;
  /** A request to show or put away the clipboard. */
  surface: { seq: number; kind: 'caught' | 'clipboard' | 'leave' } | null;
}
