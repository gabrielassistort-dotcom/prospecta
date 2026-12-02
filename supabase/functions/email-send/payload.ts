// A montagem do e-mail mora em _shared/email.ts (Compor e follow-up usam a mesma). Aqui só reexporta.
export {
  buildResendPayload,
  buildUnsubscribeHeaders,
  contactEmail,
  escapeHtml,
  formatFrom,
  isValidEmail,
  textToHtml,
  unsubscribeUrl,
} from "../_shared/email.ts";
export type { ResendPayload } from "../_shared/email.ts";
