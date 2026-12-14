import { ButtonLink } from '../components/button';
import { capabilities } from '@/lib/data';
import { sectionProps } from '@/lib/sections';
import { capabilityArt } from '../visuals/capability-art';
import { SvgDefs } from '../visuals/svg-defs';
import './capabilities.css';

/**
 * Earth settles at the top and the cards slide in from the right. The pinning and sideways travel are driven by
 * `useHorizontalScroll` (see `lib/hooks`), which finds the elements by the ids used here.
 */
export function Capabilities() {
  return (
    <section {...sectionProps('capabilities')} className="hscroll">
      <SvgDefs />
      <div className="hpin">
        <div className="htrack" id="htrack">
          <div className="hintro">
            <div className="label">Capabilities · Technical expertise</div>
            <h2>
              Engineering depth across the <em>whole stack.</em>
            </h2>
            <p className="lead">
              Six disciplines, one team. Keep scrolling to see the technical toolkit we bring to every build.
            </p>
            <div className="hhint">Keep scrolling</div>
          </div>

          {capabilities.map((c) => (
            <article className="hcard" key={c.id}>
              <div className="hcin">
                <div className="hnum">
                  {c.num} <small>{c.tag}</small>
                </div>
                {capabilityArt[c.id]}
                <h3>{c.title}</h3>
                <p>{c.text}</p>
                <div className="hchips">
                  {c.chips.map((chip) => (
                    <span key={chip}>{chip}</span>
                  ))}
                </div>
              </div>
            </article>
          ))}

          <div className="hend">
            <div className="label">Next · Services</div>
            <h2>
              Ready to <em>build?</em>
            </h2>
            <p className="lead">Here is how we turn that toolkit into solutions for your business.</p>
            <ButtonLink href="#services">See our services</ButtonLink>
          </div>
        </div>
        <div className="hmeta" id="hmeta" aria-hidden="true">
          Capabilities · 01 / {String(capabilities.length).padStart(2, '0')}
        </div>
        <div className="hbar" aria-hidden="true">
          <i id="hbar" />
        </div>
      </div>
    </section>
  );
}
