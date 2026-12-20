/** What the Agents tab and the settings window show about coding agents. */

export interface AgentLine {
  ts: number;
  /** "read .env", with anything sensitive already masked. */
  summary: string;
  held: boolean;
}

export interface AgentView {
  /** 'error': the port could not be opened, so nothing is being checked. */
  state: 'listening' | 'off' | 'error';
  /** Project folder of the latest call; null until an agent has called. */
  folder: string | null;
  log: AgentLine[];
  held: { title: string; detail: string } | null;
  /** Something was held a moment ago. */
  alert: boolean;
}

export interface AgentSetup {
  installed: boolean;
  settingsPath: string;
  backupPath: string;
  /** The JSON that installing adds, for those who would rather add it themselves. */
  addition: string;
  /** Why Hussh will not touch the file. */
  problem?: string;
}

export const NO_AGENT: AgentView = { state: 'off', folder: null, log: [], held: null, alert: false };
