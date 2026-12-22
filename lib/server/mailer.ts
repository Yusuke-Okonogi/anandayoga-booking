import 'server-only';
import nodemailer from 'nodemailer';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

export function createMailTransport() {
  if (process.env.SMTP_TRANSPORT_MODE === 'json') {
    return nodemailer.createTransport({ jsonTransport: true });
  }
  if (process.env.SMTP_TRANSPORT_MODE === 'local-smtp') {
    // Local mock SMTP (Supabase Mailpit). Refuses anything but loopback so a
    // misconfiguration can never deliver real mail.
    const host = process.env.SMTP_HOST || '127.0.0.1';
    if (!LOOPBACK.has(host)) throw new Error('local-smtp mode only allows a loopback SMTP host');
    return nodemailer.createTransport({ host, port: Number(process.env.SMTP_PORT || 54325), secure: false, ignoreTLS: true });
  }
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: true,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

export function mailFrom(name = 'Ananda Yoga') {
  const address = process.env.MAIL_FROM || process.env.SMTP_USER;
  if (!address) throw new Error('MAIL_FROM or SMTP_USER is required');
  return `"${name}" <${address}>`;
}
