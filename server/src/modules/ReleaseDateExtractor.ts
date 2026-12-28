import { config } from '../config/env.js';
import { ConfirmationStatus } from '../types/domain.js';
import { buildIstTimestamp } from '../utils/timezone.js';
import { ttdServiceClassifier } from './TTDServiceClassifier.js';

export interface ExtractedReleaseInfo {
  serviceId: string;
  serviceName: string;
  category: string;
  language: 'en' | 'te' | 'bilingual';
  bookingMonth: string;
  releaseDate: string | null;
  releaseTime: string | null;
  releaseTimestampIst: string | null;
  registrationDeadline?: string | null;
  paymentDeadline?: string | null;
  officialBookingUrl: string;
  confirmationStatus: ConfirmationStatus;
  confidenceScore: number;
  verificationNote?: string | null;
}

const MONTH_MAP: Record<string, string> = {
  january: '01', jan: '01', జనవరి: '01',
  february: '02', feb: '02', ఫిబ్రవరి: '02',
  march: '03', mar: '03', మార్చి: '03',
  april: '04', apr: '04', ఏప్రిల్: '04',
  may: '05', మే: '05',
  june: '06', jun: '06', జూన్: '06',
  july: '07', jul: '07', జూలై: '07',
  august: '08', aug: '08', ఆగస్టు: '08',
  september: '09', sep: '09', sept: '09', సెప్టెంబర్: '09',
  october: '10', oct: '10', అక్టోబర్: '10',
  november: '11', nov: '11', నవంబర్: '11',
  december: '12', dec: '12', డిసెంబర్: '12',
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export class ReleaseDateExtractor {
  async extract(
    title: string,
    rawText: string,
    sourceUrl: string,
    isOfficialPressRelease: boolean = true
  ): Promise<ExtractedReleaseInfo | null> {
    const combined = `${title}\n${rawText}`;
    const classification = ttdServiceClassifier.classify(combined);
    if (!classification) {
      return null;
    }

    if (config.openaiApiKey) {
      try {
        const llmResult = await this.extractWithLlm(combined, sourceUrl);
        if (llmResult) {
          return {
            ...llmResult,
            serviceId: classification.serviceId,
            serviceName: classification.serviceName,
            category: classification.category,
            language: classification.language,
          };
        }
      } catch {
        // Fall back gracefully to deterministic extractor
      }
    }

    return this.extractDeterministic(combined, classification, sourceUrl, isOfficialPressRelease);
  }

  extractDeterministic(
    text: string,
    classification: NonNullable<ReturnType<typeof ttdServiceClassifier.classify>>,
    sourceUrl: string,
    isOfficialPressRelease: boolean
  ): ExtractedReleaseInfo {
    const nowYear = new Date().getFullYear();

    // Never invent a release date if none is present in the announcement
    const releaseDate = this.parseDate(text, nowYear);
    const parsedTime = this.parseTime(text);
    const releaseTime = parsedTime || (releaseDate ? '10:00' : null);

    const bookingMonth = this.parseBookingMonth(text, releaseDate);
    const registrationDeadline = this.parseDeadline(
      text,
      /(?:registration|last\s*date|నమోదు\s*చివరి\s*తేదీ)[^\n.]{0,60}/i,
      nowYear
    );
    const paymentDeadline = this.parseDeadline(
      text,
      /(?:payment|రుసుము\s*చెల్లింపు)[^\n.]{0,60}/i,
      nowYear
    );

    const urlMatch = text.match(/https?:\/\/ttdevasthanams\.ap\.gov\.in[^\s)"']*/i);
    const officialBookingUrl = urlMatch ? urlMatch[0] : 'https://ttdevasthanams.ap.gov.in/';

    const isPredictedCue = /\b(?:expected|tentative|likely|estimated|predicted|probable)\b/i.test(text);

    let confirmationStatus: ConfirmationStatus;
    let confidenceScore: number;
    let verificationNote: string | null = null;

    if (!releaseDate) {
      confirmationStatus = 'needs_verification';
      confidenceScore = 0.4;
      verificationNote = 'No explicit release date found in announcement; requires human verification.';
    } else if (isPredictedCue || !isOfficialPressRelease) {
      confirmationStatus = 'tentative';
      confidenceScore = 0.6;
      verificationNote = 'Tentative estimate; awaiting official TTD confirmation.';
    } else if (!parsedTime) {
      confirmationStatus = 'needs_verification';
      confidenceScore = 0.72;
      verificationNote = 'Release date found, but exact IST release time was not specified; verify before relying on reminders.';
    } else {
      confirmationStatus = 'confirmed';
      confidenceScore = 0.94;
    }

    return {
      serviceId: classification.serviceId,
      serviceName: classification.serviceName,
      category: classification.category,
      language: classification.language,
      bookingMonth,
      releaseDate,
      releaseTime,
      releaseTimestampIst: releaseDate && releaseTime ? buildIstTimestamp(releaseDate, releaseTime) : null,
      registrationDeadline,
      paymentDeadline,
      officialBookingUrl,
      confirmationStatus,
      confidenceScore,
      verificationNote,
    };
  }

  private parseDate(text: string, fallbackYear: number): string | null {
    const iso = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
    if (iso) return iso[0];

    const dmy = text.match(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2})\b/);
    if (dmy) {
      const dd = dmy[1].padStart(2, '0');
      const mm = dmy[2].padStart(2, '0');
      return `${dmy[3]}-${mm}-${dd}`;
    }

    const monthKeys = Object.keys(MONTH_MAP).join('|');
    const mdyRegex = new RegExp(`\\b(${monthKeys})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(20\\d{2}))?`, 'i');
    const mdy = text.match(mdyRegex);
    if (mdy) {
      const mm = MONTH_MAP[mdy[1].toLowerCase()];
      const dd = mdy[2].padStart(2, '0');
      const yyyy = mdy[3] || String(fallbackYear);
      if (mm) return `${yyyy}-${mm}-${dd}`;
    }

    const dmyTextRegex = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthKeys})\\b(?:,?\\s*(20\\d{2}))?`, 'i');
    const dmyText = text.match(dmyTextRegex);
    if (dmyText) {
      const mm = MONTH_MAP[dmyText[2].toLowerCase()];
      const dd = dmyText[1].padStart(2, '0');
      const yyyy = dmyText[3] || String(fallbackYear);
      if (mm) return `${yyyy}-${mm}-${dd}`;
    }

    return null;
  }

  private parseTime(text: string): string | null {
    const enTime = text.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(AM|PM|a\.m\.|p\.m\.)\b/i);
    if (enTime) {
      let hour = Number(enTime[1]);
      const min = enTime[2] ? enTime[2] : '00';
      const meridiem = enTime[3].toLowerCase();
      if (meridiem.startsWith('p') && hour < 12) hour += 12;
      if (meridiem.startsWith('a') && hour === 12) hour = 0;
      return `${String(hour).padStart(2, '0')}:${min}`;
    }

    const teTime = text.match(/(ఉదయం|మధ్యాహ్నం|సాయంత్రం)\s*(\d{1,2})(?::(\d{2}))?\s*గంట/);
    if (teTime) {
      let hour = Number(teTime[2]);
      const min = teTime[3] || '00';
      if ((teTime[1] === 'మధ్యాహ్నం' || teTime[1] === 'సాయంత్రం') && hour < 12) {
        hour += 12;
      }
      return `${String(hour).padStart(2, '0')}:${min}`;
    }

    return null;
  }

  private parseBookingMonth(text: string, releaseDate: string | null): string {
    const monthKeys = Object.keys(MONTH_MAP).join('|');
    const targetRegex = new RegExp(`(?:for|quota\\s+of|month\\s+of|నెల)\\s+(${monthKeys})(?:\\s+(20\\d{2}))?`, 'i');
    const match = text.match(targetRegex);
    if (match) {
      const mm = MONTH_MAP[match[1].toLowerCase()];
      const idx = Number(mm) - 1;
      const year = match[2] || (releaseDate ? releaseDate.slice(0, 4) : String(new Date().getFullYear()));
      if (idx >= 0 && idx < 12) {
        return `${MONTH_NAMES[idx]} ${year}`;
      }
    }
    return 'Unspecified Quota';
  }

  private parseDeadline(text: string, cueRegex: RegExp, fallbackYear: number): string | null {
    const segment = text.match(cueRegex);
    if (!segment) return null;
    return this.parseDate(segment[0], fallbackYear);
  }

  private async extractWithLlm(text: string, sourceUrl: string): Promise<ExtractedReleaseInfo | null> {
    const resp = await fetch(`${config.openaiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openaiApiKey}`,
      },
      body: JSON.stringify({
        model: config.openaiModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Extract TTD ticket release metadata from English or Telugu text. Never invent dates. If releaseDate is missing, return null and confirmationStatus="needs_verification". Return JSON with keys: bookingMonth, releaseDate (YYYY-MM-DD or null), releaseTime (HH:mm 24h IST or null), registrationDeadline, paymentDeadline, officialBookingUrl, confirmationStatus ("confirmed"|"tentative"|"needs_verification"), confidenceScore (0-1).',
          },
          { role: 'user', content: `Source: ${sourceUrl}\n\n${text.slice(0, 3000)}` },
        ],
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content) as Partial<ExtractedReleaseInfo>;
    const releaseDate = parsed.releaseDate || null;
    const releaseTime = parsed.releaseTime || null;
    return {
      serviceId: '',
      serviceName: '',
      category: '',
      language: 'en',
      bookingMonth: parsed.bookingMonth || 'Unspecified Quota',
      releaseDate,
      releaseTime,
      releaseTimestampIst: releaseDate && releaseTime ? buildIstTimestamp(releaseDate, releaseTime) : null,
      registrationDeadline: parsed.registrationDeadline || null,
      paymentDeadline: parsed.paymentDeadline || null,
      officialBookingUrl: parsed.officialBookingUrl || 'https://ttdevasthanams.ap.gov.in/',
      confirmationStatus: !releaseDate
        ? 'needs_verification'
        : parsed.confirmationStatus === 'confirmed'
          ? 'confirmed'
          : parsed.confirmationStatus === 'needs_verification'
            ? 'needs_verification'
            : 'tentative',
      confidenceScore: parsed.confidenceScore ?? (releaseDate ? 0.85 : 0.4),
    };
  }
}

export const releaseDateExtractor = new ReleaseDateExtractor();
