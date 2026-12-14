import type { CSSProperties } from 'react';
import { ButtonLink } from '../components/button';
import { SITE } from '@/lib/site';
import { stack } from '@/lib/data';
import { sectionProps } from '@/lib/sections';
import './hero.css';

const d = (s: string) => ({ '--d': s }) as CSSProperties;

/**
 * Home. The galaxy fills the screen behind it (drawn by the 3D scene). The copy says plainly what we are, and three
 * small product cards (code, dashboard, deployment) float beside it so a visitor sees software straight away.
 */
export function Hero() {
  return (
    <section {...sectionProps('hero')}>
      <div className="hero-copy">
        <div className="eyebrow reveal">Software development company</div>
        <h1 className="reveal" style={d('.1s')}>
          Software that takes your business <em>further.</em>
        </h1>
        <p className="blurb reveal" style={d('.25s')}>
          {SITE.name} designs, builds and supports custom software, web and mobile apps and cloud platforms for startups
          and enterprises. One team, from first idea to confident launch.
        </p>
        <div className="hero-cta reveal" style={d('.4s')}>
          <ButtonLink href="#contact">Start a project</ButtonLink>
          <ButtonLink href="#work" variant="ghost">
            See our work
          </ButtonLink>
        </div>
        <ul className="stack reveal" style={d('.55s')} aria-label="Technologies we work with">
          {stack.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>

      <div className="hero-cards" aria-hidden="true">
        <div className="pcard code">
          <div className="pbar">
            <i />
            <i />
            <i />
            <span>launch.ts</span>
          </div>
          <pre>
            <span className="k">const</span> site = <span className="k">await</span> <span className="f">build</span>({'{'}
            {'\n  '}idea: <span className="f">yours</span>,{'\n  '}stack: <span className="f">&quot;next+cloud&quot;</span>,
            {'\n'}
            {'}'});{'\n'}
            <span className="f">deploy</span>(site); <span className="c">// live</span>
          </pre>
        </div>
        <div className="pcard dash">
          <small>Conversions · 30 days</small>
          <b>+38%</b>
          <div className="bars">
            {[35, 50, 42, 60, 55, 78, 95].map((h, i) => (
              <i key={i} style={{ '--h': `${h}%` } as CSSProperties} />
            ))}
          </div>
        </div>
        <div className="pcard status">
          <i className="dot" />
          <div>
            <b>Deployed</b>
            <small>prod · 1.2s load</small>
          </div>
        </div>
      </div>

      <div className="scrollcue" aria-hidden="true">
        Scroll to explore
      </div>
    </section>
  );
}
