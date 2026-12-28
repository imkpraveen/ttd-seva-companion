import { config } from '../config/env.js';
import { ConfirmationStatus } from '../types/domain.js';
import { buildIstTimestamp, toIstDateString } from '../utils/timezone.js';
import { ttdServiceClassifier } from './TTDServiceClassifier.js';

export interface ExtractedReleaseInfo {
  serviceId: string;
  serviceName: string;
  category: string;
  language: 'en' | 'te' | 'bilingual';
  bookingMonth: string;
  releaseDate: string; // YYYY-MM-DD
  releaseTime: string; // HH:mm
  releaseTimestampIst: string;
  registrationDeadline?: string | null;
  paymentDeadline?: string | null;
  officialBookingUrl: string;
  confirmationStatus: ConfirmationStatus;
  confidenceScore: number;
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

    // Optional LLM enhancement when API key is configured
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

    // 1. Extract explicit date (DD-MM-YYYY, DD/MM/YYYY, Month DD, YYYY, DD Month YYYY)
    const releaseDate = this.parseDate(text, nowYear) || toIstDateString();

    // 2. Extract time (e.g. "10:00 AM", "10 AM", "15:00", "3:00 PM", "ఉదయం 10 గంటలకు")
    const releaseTime = this.parseTime(text) || '10:00';

    // 3. Extract booking month (e.g., "for February 2027", "ఫిబ్రవరి నెల")
    const bookingMonth = this.parseBookingMonth(text, releaseDate);

    // 4. Registration & payment deadlines
    const registrationDeadline = this.parseDeadline(text, /(?:registration|last\s*date|నమోదు\s*చివరి\s*తేదీ)[^\n.]{0,60}/i, nowYear);
    const paymentDeadline = this.parseDeadline(text, /(?:payment|రుసుము\s*చెల్లింపు)[^\n.]{0,60}/i, nowYear);

    // 5. Official booking URL
    const urlMatch = text.match(/https?:\/\/ttdevasthanams\.ap\.gov\.in[^\s)"']*/i);
    const officialBookingUrl = urlMatch ? urlMatch[0] : 'https://ttdevasthanams.ap.gov.in/';

    // 6. Distinguish confirmed vs tentative
    const hasExplicitDateAndTime = Boolean(this.parseDate(text, nowYear) && this.parseTime(text));
    const isPredictedCue = /\b(?:expected|tentative|likely|estimated|predicted|probable)\b/i.test(text);
    const confirmationStatus: ConfirmationStatus =
      isOfficialPressRelease && hasExplicitDateAndTime && !isPredictedCue ? 'confirmed' : 'tentative';

    const confidenceScore = confirmationStatus === 'confirmed' ? 0.92 : 0.65;

    return {
      serviceId: classification.serviceId,
      serviceName: classification.serviceName,
      category: classification.category,
      language: classification.language,
      bookingMonth,
      releaseDate,
      releaseTime,
      releaseTimestampIst: buildIstTimestamp(releaseDate, releaseTime),
      registrationDeadline,
      paymentDeadline,
      officialBookingUrl,
      confirmationStatus,
      confidenceScore,
    };
  }

  private parseDate(text: string, fallbackYear: number): string | null {
    // Pattern 1: YYYY-MM-DD
    const iso = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
    if (iso) return iso[0];

    // Pattern 2: DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY
    const dmy = text.match(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2})\b/);
    if (dmy) {
      const dd = dmy[1].padStart(2, '0');
      const mm = dmy[2].padStart(2, '0');
      return `${dmy[3]}-${mm}-${dd}`;
    }

    // Pattern 3: Month DD, YYYY or DD Month YYYY (English or Telugu)
    const monthKeys = Object.keys(MONTH_MAP).join('|');
    const mdyRegex = new RegExp(`(${monthKeys})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?`, 'i');
    const mdy = text.match(mdyRegex);
    if (mdy) {
      const mm = MONTH_MAP[mdy[1].toLowerCase()];
      const dd = mdy[2].padStart(2, '0');
      const yyyy = mdy[3] || String(fallbackYear);
      if (mm) return `${yyyy}-${mm}-${dd}`;
    }

    const dmyTextRegex = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthKeys})(?:,?\\s*(20\\d{2}))?`, 'i');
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
    // English AM/PM: "10:00 AM", "10 AM", "3.00 PM"
    const enTime = text.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(AM|PM|a\.m\.|p\.m\.)\b/i);
    if (enTime) {
      let hour = Number(enTime[1]);
      const min = enTime[2] ? enTime[2] : '00';
      const meridiem = enTime[3].toLowerCase();
      if (meridiem.startsWith('p') && hour < 12) hour += 12;
      if (meridiem.startsWith('a') && hour === 12) hour = 0;
      return `${String(hour).padStart(2, '0')}:${min}`;
    }

    // Telugu time cues: "ఉదయం 10 గంటలకు" or "సాయంత్రం 3 గంటలకు"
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

  private parseBookingMonth(text: string, releaseDate: string): string {
    const monthKeys = Object.keys(MONTH_MAP).join('|');
    const targetRegex = new RegExp(`(?:for|quota\\s+of|month\\s+of|నెల)\\s+(${monthKeys})(?:\\s+(20\\d{2}))?`, 'i');
    const match = text.match(targetRegex);
    if (match) {
      const mm = MONTH_MAP[match[1].toLowerCase()];
      const idx = Number(mm) - 1;
      const year = match[2] || releaseDate.slice(0, 4);
      if (idx >= 0 && idx < 12) {
        return `${MONTH_NAMES[idx]} ${year}`;
      }
    }

    // Fallback: 2 months after releaseDate
    const d = new Date(releaseDate);
    if (!Number.isNaN(d.getTime())) {
      d.setMonth(d.getMonth() + 2);
      return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
    }
    return 'Upcoming Quota';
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
              'Extract TTD ticket release metadata from English or Telugu text. Return JSON with keys: bookingMonth, releaseDate (YYYY-MM-DD), releaseTime (HH:mm 24h IST), registrationDeadline (YYYY-MM-DD or null), paymentDeadline (YYYY-MM-DD or null), officialBookingUrl, confirmationStatus ("confirmed" or "tentative"), confidenceScore (0-1).',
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
    if (!parsed.releaseDate || !parsed.releaseTime) return null;
    return {
      serviceId: '',
      serviceName: '',
      category: '',
      language: 'en',
      bookingMonth: parsed.bookingMonth || 'Upcoming',
      releaseDate: parsed.releaseDate,
      releaseTime: parsed.releaseTime,
      releaseTimestampIst: buildIstTimestamp(parsed.releaseDate, parsed.releaseTime),
      registrationDeadline: parsed.registrationDeadline || null,
      paymentDeadline: parsed.paymentDeadline || null,
      officialBookingUrl: parsed.officialBookingUrl || 'https://ttdevasthanams.ap.gov.in/',
      confirmationStatus: parsed.confirmationStatus === 'confirmed' ? 'confirmed' : 'tentative',
      confidenceScore: parsed.confidenceScore ?? 0.85,
    };
  }
}

export const releaseDateExtractor = new ReleaseDateExtractor();
