import { About } from '@/ui/sections/about';
import { Capabilities } from '@/ui/sections/capabilities';
import { Contact } from '@/ui/sections/contact';
import { Hero } from '@/ui/sections/hero';
import { Ignition } from '@/ui/sections/ignition';
import { Landing } from '@/ui/sections/landing';
import { Liftoff } from '@/ui/sections/liftoff';
import { Mission } from '@/ui/sections/mission';
import { Orbit } from '@/ui/sections/orbit';
import { Services } from '@/ui/sections/services';
import { Work } from '@/ui/sections/work';

/** The whole page, in story order: Home (galaxy), Capabilities (Earth), Services (Mars), Projects (gas giant), About (circuit world), Contact (gateway star). To reorder or remove a section, change it here and in lib/sections.ts. */
export default function Home() {
  return (
    <main id="main">
      <Hero />
      <Capabilities />
      <Services />
      <Ignition />
      <Liftoff />
      <Orbit />
      <Landing />
      <Mission />
      <Work />
      <About />
      <Contact />
    </main>
  );
}
