import type { Range } from '../api.ts';
import { useLoad } from '../hooks.ts';
import { barcode, deltaTone, plural } from '../words.ts';
import { Loaded, Panel } from './ui.tsx';

export function Exposure({ range }: { range: Range }) {
  const load = useLoad(async (api) => ({ stats: await api.stats(range), org: await api.org() }), range);
  return (
    <Panel label="Exposure" className="exposure">
      <Loaded load={load}>
        {({ stats, org }) => {
          const { marks, perMark } = barcode(stats);
          const held = stats.held + stats.blocked;
          const laptops = plural(org.devices, 'laptop');
          const numbers: [string, number, string][] = [
            ['Pastes into AI', stats.total, ''],
            ['Clean as is', stats.allowed, ''],
            ['Cleaned by Hussh', stats.cleaned, 'green'],
            ['Held for review', held, 'red'],
            ['Files cleaned', stats.filesCleaned, ''],
          ];
          return (
            <>
              <div className="score">
                <span className="label">Org exposure</span>
                <span className="big">
                  {stats.exposure}
                  <small>/100</small>
                </span>
                <span className="muted">
                  <span className={`chip chip-${deltaTone(stats.delta)}`}>
                    {stats.delta > 0 ? '+' : ''}
                    {stats.delta}
                  </span>{' '}
                  since last {range}
                </span>
              </div>
              <div className="counts">
                <dl>
                  {numbers.map(([name, value, tone]) => (
                    <div key={name}>
                      <dt className="label">{name}</dt>
                      <dd className={tone}>{value.toLocaleString('en-US')}</dd>
                    </div>
                  ))}
                </dl>
                <div className="barcode" role="img" aria-label={`${stats.allowed} clean as is, ${stats.cleaned} cleaned, ${held} held`}>
                  {marks.map((mark, i) => (
                    <span key={i} className={`mark-${mark}`} />
                  ))}
                </div>
                <div className="legend muted">
                  <span className="key-clean">Clean as is</span>
                  <span className="key-cleaned">Cleaned by Hussh</span>
                  <span className="key-held">Held</span>
                  <span className="per">
                    {marks.length === 0 ? `No pastes yet from ${laptops}` : `Each mark is ${perMark === 1 ? '1 paste' : `about ${perMark} pastes`} across ${laptops}`}
                  </span>
                </div>
              </div>
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}
