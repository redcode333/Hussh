import type { Finding } from '@hussh/engine';

export type AccountType = 'company' | 'personal';

export interface Analysis {
  findings: Finding[];
}

export interface Summary {
  /** Average risk of what was sent today, or null when nothing was. */
  exposure: number | null;
  pastes: number;
  cleaned: number;
  destinations: { name: string; pastes: number; risk: number }[];
}

export interface Notice {
  id: string;
  message: string;
  createdAt: string;
}

export interface CommitRequest {
  text: string;
  /** Positions, in the maskable findings, of the items to hide. */
  hidden: number[];
  destination: AccountType;
}

export interface CommitResult {
  hidden: number;
}

export interface Settings {
  serverUrl: string;
  registered: boolean;
}

export interface Status {
  pausedUntil: number | null;
  notice: Notice | null;
}

/** Everything the renderer can ask of the main process. */
export interface HusshApi {
  isDev: boolean;
  analyze(text: string): Promise<Analysis>;
  commit(request: CommitRequest): Promise<CommitResult>;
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
}
