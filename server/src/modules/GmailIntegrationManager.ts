import { GMAIL_MIN_SCOPES, TTDAccountManager } from './TTDAccountManager.js';
import { ttdServiceClassifier } from './TTDServiceClassifier.js';

export interface ParsedTTDEmail {
  bookingReference: string | null;
  serviceName: string | null;
  bookingDate: string | null;
  isConfirmation: boolean;
}

export class GmailIntegrationManager {
  constructor(private readonly accounts: TTDAccountManager) {}

  buildOAuthConsentUrl(params: {
    gmailAddress: string;
    ttdAccountId: string;
    redirectUri: string;
    clientId?: string;
  }): string | null {
    const clientId = params.clientId || process.env.GOOGLE_OAUTH_CLIENT_ID || '';
    if (!clientId) return null;

    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', params.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', GMAIL_MIN_SCOPES.join(' '));
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('login_hint', params.gmailAddress);
    url.searchParams.set('state', params.ttdAccountId);
    return url.toString();
  }

  parseTTDEmailContent(subject: string, body: string): ParsedTTDEmail {
    const combined = `${subject}\n${body}`;
    const refMatch = combined.match(/\b(TTD[-A-Z0-9]{6,20})\b/i);
    const dateMatch = combined.match(/\b(20\d{2}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]20\d{2})\b/);
    const classified = ttdServiceClassifier.classify(combined);
    const isConfirmation = /confirmed|e-?ticket|allotted|darshan\s*ticket|seva\s*allotment/i.test(combined);

    return {
      bookingReference: refMatch ? refMatch[1].toUpperCase() : null,
      serviceName: classified?.serviceName || null,
      bookingDate: dateMatch ? dateMatch[1] : null,
      isConfirmation,
    };
  }

  async ingestAuthorizedEmail(input: {
    ownerId: string;
    ttdAccountId: string;
    subject: string;
    bodySnippet: string;
  }) {
    const parsed = this.parseTTDEmailContent(input.subject, input.bodySnippet);
    const event = await this.accounts.recordGmailBookingEvent(input);
    return { event, parsed };
  }
}
