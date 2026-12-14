import type { CSSProperties } from 'react';
import { ButtonLink } from '../components/button';
import { audiences, services } from '@/lib/data';
import { sectionProps } from '@/lib/sections';
import './services.css';

const d = (s: string) => ({ '--d': s }) as CSSProperties;

/** Services: who we help and what we build, on the sand-coloured panel. Mars rises behind it. */
export function Services() {
  return (
    <section {...sectionProps('services')}>
      <div className="panel">
        <div className="pgrid">
          <div>
            <div className="label reveal">Services · Solutions we deliver</div>
            <h2 className="reveal" style={d('.1s')}>
              Solutions for every stage of <em>growth.</em>
            </h2>
            <p className="sub reveal" style={d('.2s')}>
              Whether you need one custom system or a full product team, we plan, build, launch and look after software
              that does real work for your business.
            </p>
            <div className="who reveal" style={d('.3s')}>
              {audiences.map((a) => (
                <div key={a.who}>
                  <b>{a.who}</b>
                  <span>{a.what}</span>
                </div>
              ))}
            </div>
            <ButtonLink href="#contact" className="reveal" style={d('.4s')}>
              Book a consultation
            </ButtonLink>
          </div>
          <div className="build">
            <h3 className="reveal">What we build</h3>
            <ul>
              {services.map((s, i) => (
                <li className="reveal" style={i ? d(`${(i * 0.06).toFixed(2)}s`) : undefined} key={s.title}>
                  <i>{String(i + 1).padStart(2, '0')}</i>
                  <div>
                    <b>{s.title}</b>
                    <small>{s.text}</small>
                  </div>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M7 17L17 7M9 7h8v8" />
                  </svg>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
