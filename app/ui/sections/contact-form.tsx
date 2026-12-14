'use client';

import { useActionState } from 'react';
import { sendContactMessage } from '@/lib/actions';
import type { ContactState } from '@/lib/definitions';
import { Button } from '../components/button';

const initial: ContactState = { status: 'idle' };

/** The contact form. Runs the `sendContactMessage` server action and shows its answer. */
export function ContactForm() {
  const [state, action, pending] = useActionState(sendContactMessage, initial);

  if (state.status === 'success') {
    return (
      <div className="sent" role="status">
        {state.message}
      </div>
    );
  }

  const errors = state.status === 'error' ? (state.fieldErrors ?? {}) : {};
  const values = state.status === 'error' ? (state.values ?? {}) : {};

  return (
    <form action={action} className="reveal" style={{ '--d': '.2s' } as React.CSSProperties} noValidate={false}>
      <input
        type="text" name="name" placeholder="Your name" aria-label="Your name" autoComplete="name"
        required minLength={2} maxLength={80} defaultValue={values.name}
        aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'err-name' : undefined}
      />
      {errors.name && <p className="ferr" id="err-name" role="alert">{errors.name}</p>}
      <input
        type="email" name="email" placeholder="Email address" aria-label="Email address" autoComplete="email"
        required maxLength={120} defaultValue={values.email}
        aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'err-email' : undefined}
      />
      {errors.email && <p className="ferr" id="err-email" role="alert">{errors.email}</p>}
      <textarea
        name="message" rows={2} placeholder="What are we building?" aria-label="What are we building?"
        required minLength={10} maxLength={4000} defaultValue={values.message}
        aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? 'err-message' : undefined}
      />
      {errors.message && <p className="ferr" id="err-message" role="alert">{errors.message}</p>}
      {/* Honeypot: hidden from people, tempting to bots. */}
      <input className="hp" type="text" name="company" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      {state.status === 'error' && !state.fieldErrors && (
        <p className="ferr" role="alert">{state.message}</p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? 'Sending…' : 'Send enquiry'}
      </Button>
    </form>
  );
}
