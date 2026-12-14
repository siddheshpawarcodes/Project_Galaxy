import type { CSSProperties } from 'react';
import { pillars, stats } from '@/lib/data';
import { sectionProps } from '@/lib/sections';
import './about.css';

const d = (s: string) => ({ '--d': s }) as CSSProperties;

/** About: identity, vision and expertise, with our numbers. The circuit world turns beside it. */
export function About() {
  return (
    <section {...sectionProps('about')}>
      <div className="content">
        <div className="label reveal">About · Who we are</div>
        <h2 className="reveal" style={d('.1s')}>
          Engineers who build <em>new worlds.</em>
        </h2>
        <p className="lead reveal" style={d('.2s')}>
          We are a software company with a simple habit: treat every product like a planet to be built. We map it, make
          it, launch it and keep it running, so our clients can get on with growing.
        </p>
        <div className="pillars">
          {pillars.map((p, i) => (
            <div className="pillar reveal" style={d(`${0.25 + i * 0.1}s`)} key={p.title}>
              <b>{p.title}</b>
              <span>{p.text}</span>
            </div>
          ))}
        </div>
        <div className="astats">
          {stats.map((s, i) => (
            <div className="astat reveal" style={d(`${0.3 + i * 0.08}s`)} key={s.label}>
              <b>
                <span data-count={s.value} data-dec={s.decimals} data-suffix={s.suffix}>
                  0
                </span>
              </b>
              <small>{s.label}</small>
            </div>
          ))}
        </div>
        <p className="anote">Placeholder numbers</p>
      </div>
    </section>
  );
}
