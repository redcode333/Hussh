/**
 * Chrome's and Edge's address bar on Windows, through UI Automation. One
 * PowerShell process stays running, because loading UI Automation takes longer
 * than a single look may. It is sent window handles and answers with the text of
 * the address bar; page fields are never asked for.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';

// The address bar is the edit box with the Ctrl+L shortcut, in every language.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$A = [System.Windows.Automation.AutomationElement]
$bar = New-Object System.Windows.Automation.AndCondition(
  (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)),
  (New-Object System.Windows.Automation.PropertyCondition($A::AcceleratorKeyProperty, 'Ctrl+L')))
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $id, $window = $line.Split(' ')
  $text = ''
  try {
    $found = $A::FromHandle([IntPtr][long]$window).FindFirst([System.Windows.Automation.TreeScope]::Descendants, $bar)
    if ($found) { $text = $found.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value }
  } catch {}
  [Console]::Out.WriteLine("$id $text")
}
`;

const STUCK_MS = 5000;

export function createAddressBar() {
  let helper: ChildProcessWithoutNullStreams | null = null;
  const waiting = new Map<number, (text: string | null) => void>();
  let next = 0;

  function stop(): void {
    helper?.kill();
    helper = null;
    for (const answer of waiting.values()) answer(null);
    waiting.clear();
  }

  function start(): ChildProcessWithoutNullStreams {
    if (helper) return helper;
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true });
    helper = child;
    createInterface({ input: child.stdout }).on('line', (line) => {
      const space = line.indexOf(' ');
      const id = Number(line.slice(0, space));
      waiting.get(id)?.(line.slice(space + 1));
      waiting.delete(id);
    });
    child.stderr.resume();
    child.stdin.on('error', () => {});
    const gone = () => {
      if (helper === child) stop();
    };
    child.on('error', gone).on('exit', gone);
    return child;
  }

  return {
    /** Start the helper ahead of the first window. */
    warmUp: (): void => void start(),
    read(window: number): Promise<string> {
      return new Promise((resolve, reject) => {
        const id = ++next;
        // A helper that stops answering is replaced.
        const timer = setTimeout(stop, STUCK_MS);
        waiting.set(id, (text) => {
          clearTimeout(timer);
          if (text === null) reject(new Error('No answer'));
          else resolve(text);
        });
        start().stdin.write(`${id} ${Math.trunc(window)}\n`);
      });
    },
    stop,
  };
}
