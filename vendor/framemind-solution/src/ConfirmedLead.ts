/** Browser-safe contract. SMTP, database credentials and recipient routing stay on the server. */
export interface ConfirmedLead {
  requestId: string;
  confirmed: true;
  name: string;
  email: string;
  message: string;
}

export function validateConfirmedLead(value: unknown): ConfirmedLead | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => !['requestId', 'confirmed', 'name', 'email', 'message'].includes(key))) return null;
  if (input.confirmed !== true || typeof input.requestId !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId)) return null;
  if (typeof input.name !== 'string' || typeof input.email !== 'string' || typeof input.message !== 'string') return null;
  const name = input.name.trim();
  const email = input.email.trim();
  const message = input.message.trim();
  if (name.length < 2 || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) return null;
  if (email.length > 120 || !/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) return null;
  if (message.length < 10 || message.length > 2000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message)) return null;
  return { requestId: input.requestId.toLowerCase(), confirmed: true, name, email, message };
}
