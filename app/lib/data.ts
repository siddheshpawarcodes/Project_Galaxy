import type { Capability, Chapter, Gauge, Project, Service, Stat } from './definitions';

/** Everything the page says lives in this file. Edit the words here, not in the components. */

export const chapters: Record<'ignition' | 'liftoff' | 'orbit' | 'landing' | 'mission', Chapter> = {
  "ignition": {
    "num": "01",
    "label": "Step 01 · Discovery",
    "title": "Every mission starts with a",
    "accent": "spark.",
    "after": "",
    "lead": "We sit down with you, ask the awkward questions, and turn your idea, goals and users into a clear plan. No jargon, no guesswork — just a launch-ready blueprint.",
    "chips": [
      "Workshops",
      "Roadmap",
      "Tech strategy"
    ],
    "side": "left"
  },
  "liftoff": {
    "num": "02",
    "label": "Step 02 · Design",
    "title": "Design that leaves the",
    "accent": "ground.",
    "after": "",
    "lead": "Interfaces and prototypes you can click before we write a single line of code. Clean, fast, and unmistakably yours.",
    "chips": [
      "UI / UX",
      "Prototypes",
      "Brand systems"
    ],
    "side": "right"
  },
  "orbit": {
    "num": "03",
    "label": "Step 03 · Development",
    "title": "Built to stay in",
    "accent": "orbit.",
    "after": "",
    "lead": "Websites, web apps and custom software engineered for performance, security and scale. Clean code today, easy to grow tomorrow.",
    "chips": [
      "Web apps",
      "Custom software",
      "APIs & integrations"
    ],
    "side": "left"
  },
  "landing": {
    "num": "04",
    "label": "Step 04 · Launch",
    "title": "Three. Two. One.",
    "accent": "Live.",
    "after": "",
    "lead": "We test, deploy and host — then stay on the pad until everything runs smoothly. Want to see a launch?",
    "chips": [],
    "side": null
  },
  "mission": {
    "num": "05",
    "label": "Step 05 · Support",
    "title": "We don’t disappear after",
    "accent": "launch.",
    "after": "",
    "lead": "Monitoring, updates and steady improvements — a team watching your product long after it’s gone live.",
    "chips": [
      "Monitoring",
      "Maintenance",
      "Growth"
    ],
    "side": "right"
  }
};

export const capabilities: Capability[] = [
  {
    "id": "web",
    "num": "01",
    "tag": "Web",
    "title": "Web platforms",
    "text": "Fast, accessible, search-ready sites that turn visitors into customers.",
    "chips": [
      "Design systems",
      "SEO",
      "CMS"
    ]
  },
  {
    "id": "apps",
    "num": "02",
    "tag": "Apps",
    "title": "Web & mobile apps",
    "text": "Dashboards, client portals, SaaS products and internal tools your team will actually enjoy using.",
    "chips": [
      "Dashboards",
      "Portals",
      "Real-time"
    ]
  },
  {
    "id": "software",
    "num": "03",
    "tag": "Software",
    "title": "Custom software",
    "text": "Software shaped around how your business really works — not the other way round.",
    "chips": [
      "Automation",
      "APIs",
      "Integrations"
    ]
  },
  {
    "id": "devices",
    "num": "04",
    "tag": "Devices",
    "title": "Cross-platform delivery",
    "text": "One product, every screen: responsive, installable and fast on whatever device your customers hold.",
    "chips": [
      "Responsive",
      "PWA",
      "Touch-first"
    ]
  },
  {
    "id": "cloud",
    "num": "05",
    "tag": "Cloud",
    "title": "Cloud & DevOps",
    "text": "Automated pipelines and secure hosting, so every release ships calmly.",
    "chips": [
      "CI / CD",
      "Hosting",
      "Monitoring"
    ]
  },
  {
    "id": "care",
    "num": "06",
    "tag": "Care",
    "title": "Care & support",
    "text": "Updates, monitoring and quick fixes long after launch day — we stay on watch.",
    "chips": [
      "Maintenance",
      "Security",
      "Growth"
    ]
  }
];

export const projects: Project[] = [
  {
    "id": "aster",
    "tag": "01 · Booking platform",
    "name": "Aster Travel",
    "text": "Rebuilt the booking flow from scratch so planning a trip feels as good as taking one.",
    "stats": [
      {
        "value": "+38%",
        "label": "Bookings"
      },
      {
        "value": "1.2s",
        "label": "Load time"
      },
      {
        "value": "4 wks",
        "label": "To launch"
      }
    ]
  },
  {
    "id": "nova",
    "tag": "02 · E-commerce",
    "name": "Nova Retail",
    "text": "A storefront that loads instantly and checks out in two taps — built to scale with every sale.",
    "stats": [
      {
        "value": "+52%",
        "label": "Conversion"
      },
      {
        "value": "2.4×",
        "label": "Faster pages"
      },
      {
        "value": "6 wks",
        "label": "To launch"
      }
    ]
  },
  {
    "id": "helio",
    "tag": "03 · Web app",
    "name": "Helio Energy",
    "text": "A live monitoring portal that turned a wall of spreadsheets into one calm, real-time dashboard.",
    "stats": [
      {
        "value": "24/7",
        "label": "Live data"
      },
      {
        "value": "-60%",
        "label": "Manual work"
      },
      {
        "value": "8 wks",
        "label": "To launch"
      }
    ]
  }
];

export const stats: Stat[] = [
  { value: 120, suffix: '+', label: 'Projects launched' },
  { value: 8, label: 'Years of engineering' },
  { value: 40, suffix: '+', label: 'Clients served' },
  { value: 99.9, decimals: 1, suffix: '%', label: 'Uptime' },
];

export const services: Service[] = [
  { title: 'Custom software development', text: 'Software shaped around how your business really works.' },
  { title: 'Web & mobile applications', text: 'Platforms, portals and apps your customers and teams rely on.' },
  { title: 'Digital transformation', text: 'Modernise legacy systems and automate manual work, safely.' },
  { title: 'Product engineering for startups', text: 'A technology partner to take your product from MVP to scale.' },
  { title: 'Cloud, DevOps & integrations', text: 'Secure hosting, automated releases and connected systems.' },
  { title: 'Support & maintenance', text: 'Monitoring, updates and steady improvement after launch.' },
];

/** Who the work is for. Shown on the Services panel. */
export const audiences = [
  { who: 'Businesses', what: 'Custom software that fits the way you work.' },
  { who: 'Startups', what: 'An engineering partner to build and scale your product.' },
  { who: 'Enterprises', what: 'Digital transformation without the disruption.' },
];

/** Technologies shown under the hero. Placeholder list: replace with the stack you really use. */
export const stack = ['React', 'Next.js', 'Node.js', 'Python', '.NET', 'Cloud', 'AI'];

/** The three pillars on the About section. */
export const pillars = [
  { title: 'Identity', text: 'Senior engineers, designers and product thinkers who stay hands-on from first workshop to final release.' },
  { title: 'Vision', text: 'Software that makes ambitious businesses faster, simpler and better connected to their customers.' },
  { title: 'Expertise', text: 'Web, mobile, cloud and AI, with security, performance and quality built in from day one.' },
];

export const gauges: Gauge[] = [
  { label: 'Speed', value: 98 },
  { label: 'Accessibility', value: 100 },
  { label: 'Security', value: 100 },
  { label: 'SEO', value: 99 },
];
