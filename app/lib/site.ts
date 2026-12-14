/** Company-wide details. "Windomaker" is a placeholder name: change it here (and in the README) when the final name is chosen. */
export const SITE = {
  name: 'Windomaker',
  title: 'Windomaker — Custom software development company',
  tagline: 'Software that takes your business further',
  description:
    'Windomaker is a software development company. We design, build and support custom software, web and mobile apps and cloud platforms for startups and enterprises, from the first idea to a confident launch.',
  url: process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
  copyright: 'Windomaker · Placeholder name',
} as const;

/** Links in the top bar. */
export const MENU = [
  { href: '#capabilities', label: 'Capabilities' },
  { href: '#services', label: 'Services' },
  { href: '#work', label: 'Projects' },
  { href: '#about', label: 'About' },
  { href: '#contact', label: 'Contact' },
] as const;
