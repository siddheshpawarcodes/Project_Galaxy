import { ContactSchema, type ContactInput, type ContactState } from './definitions';

/**
 * Browser-only version of the contact action, used for the static GitHub Pages build (see next.config.mjs).
 * It posts the message to a form service (Formspree, Web3Forms, Getform...) whose URL is set in
 * NEXT_PUBLIC_FORM_ENDPOINT. That URL is public by design; the service itself keeps your email address private.
 */
export async function sendContactMessage(_prev: ContactState, formData: FormData): Promise<ContactState> {
  if (String(formData.get('company') ?? '').trim() !== '') {
    return { status: 'success', message: 'Thank you, we have received your message and will be in touch shortly.' }; // honeypot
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

  const endpoint = process.env.NEXT_PUBLIC_FORM_ENDPOINT;
  if (!endpoint) {
    return {
      status: 'error',
      message: 'The contact form is not connected yet. Please email us directly.',
      values: raw,
    };
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed.data),
    });
    if (!res.ok) throw new Error(`Form service responded ${res.status}`);
  } catch (err) {
    console.error('[contact] delivery failed', err);
    return { status: 'error', message: 'We could not send your message just now. Please try again in a moment.', values: raw };
  }
  return { status: 'success', message: 'Thank you, we have received your message and will be in touch shortly.' };
}
