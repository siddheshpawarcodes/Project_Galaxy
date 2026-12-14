import { SITE } from '@/lib/site';
import { sectionProps } from '@/lib/sections';
import { ContactForm } from './contact-form';
import './contact.css';

export function Contact() {
  return (
    <section {...sectionProps('contact')}>
      <div className="content">
        <div className="label reveal">Contact · Start a project</div>
        <h2 className="reveal" style={{ '--d': '.1s' } as React.CSSProperties}>
          Tell us what you want to <em>build.</em>
        </h2>
        <ContactForm />
        <footer>
          &copy; {SITE.copyright}
          <br />
          Mars map: NASA / JPL / USGS (Viking colour mosaic, public domain)
        </footer>
      </div>
    </section>
  );
}
