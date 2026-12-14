'use server';

import { headers } from 'next/headers';
import { ContactSchema, type ContactInput, type ContactState } from './definitions';

const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 5;
/**
 * Very small in-memory rate limiter (per server instance). It stops casual spam; for real protection on
 * serverless hosting, add a shared store (e.g. Upstash Redis) or a captcha. See docs/deploy.md.
 */
const hits = new Map<string, number[]>();

function tooManyRequests(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > MAX_PER_WINDOW;
}

function clean(s: string, max: number): string {
  return s.replace(/[\r\n]+/g, ' ').slice(0, max);
}

async function deliver({ name, email, message }: ContactInput): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.CONTACT_TO_EMAIL;
  const from = process.env.CONTACT_FROM_EMAIL ?? 'Windomaker <onboarding@resend.dev>';

  if (!apiKey || !to) {
    if (process.env.NODE_ENV === 'production') throw new Error('Email is not configured (RESEND_API_KEY / CONTACT_TO_EMAIL).');
    console.info('[contact] Email not configured — message logged instead:', { name, email, message });
    return;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [to],
      reply_to: email,
      subject: `New project enquiry from ${clean(name, 60)}`,
      text: `Name: ${name}\nEmail: ${email}\n\n${message}\n`,
    }),
  });
  if (!res.ok) throw new Error(`Email provider responded ${res.status}`);
}

/** Server action behind the contact form (`useActionState` in `ContactForm`). */
export async function sendContactMessage(_prev: ContactState, formData: FormData): Promise<ContactState> {
  // Honeypot: real people never see or fill this field. Pretend success so bots learn nothing.
  if (String(formData.get('company') ?? '').trim() !== '') {
    return { status: 'success', message: 'Thank you, we have received your message and will be in touch shortly.' };
  }

  const raw = {
    name: String(formData.get('name') ?? ''),
    email: String(formData.get('email') ?? ''),
    message: String(formData.get('message') ?? ''),
  };
  const parsed = ContactSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Partial<Record<keyof ContactInput, string>> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof ContactInput;
      fieldErrors[key] ??= issue.message;
    }
    return { status: 'error', message: 'Please check the highlighted fields.', fieldErrors, values: raw };
  }

  const h = await headers();
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? h.get('x-real-ip') ?? 'unknown';
  if (tooManyRequests(ip)) {
    return { status: 'error', message: 'Too many messages from your connection. Please try again in an hour.', values: raw };
  }

  try {
    await deliver(parsed.data);
  } catch (err) {
    console.error('[contact] delivery failed', err);
    return { status: 'error', message: 'We could not send your message just now. Please try again in a moment.', values: raw };
  }
  return { status: 'success', message: 'Thank you, we have received your message and will be in touch shortly.' };
}
