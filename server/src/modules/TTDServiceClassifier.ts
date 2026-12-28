import { ServiceCategory } from '../types/domain.js';

export interface ClassificationResult {
  serviceId: string;
  serviceName: string;
  category: ServiceCategory;
  language: 'en' | 'te' | 'bilingual';
  matchedKeywords: string[];
}

interface ServiceRule {
  serviceId: string;
  serviceName: string;
  category: ServiceCategory;
  keywords: RegExp[];
}

const SERVICE_RULES: ServiceRule[] = [
  {
    serviceId: 'sed-300',
    serviceName: '₹300 Special Entry Darshan',
    category: 'darshan',
    keywords: [
      /300\s*special\s*entry/i,
      /special\s*entry\s*darshan/i,
      /seeghra\s*darshan/i,
      /sed\s*tickets?/i,
      /రూ\.?\s*300/,
      /ప్రత్యేక\s*ప్రవేశ\s*దర్శనం/,
    ],
  },
  {
    serviceId: 'ssd-tokens',
    serviceName: 'Slotted Sarva Darshan (SSD)',
    category: 'darshan',
    keywords: [
      /slotted\s*sarva\s*darshan/i,
      /\bssd\b\s*tokens?/i,
      /sarva\s*darshan\s*tokens?/i,
      /స్లాటెడ్\s*సర్వదర్శనం/,
      /సర్వదర్శన\s*టోకెన్లు/,
    ],
  },
  {
    serviceId: 'srivani-darshan',
    serviceName: 'SRIVANI Trust Darshan',
    category: 'darshan',
    keywords: [/srivani/i, /శ్రీవాణి/],
  },
  {
    serviceId: 'senior-citizen-darshan',
    serviceName: 'Senior Citizen Darshan',
    category: 'darshan',
    keywords: [/senior\s*citizen/i, /వయోవృద్ధుల/],
  },
  {
    serviceId: 'differently-abled-darshan',
    serviceName: 'Differently Abled Darshan',
    category: 'darshan',
    keywords: [/differently\s*abled/i, /physically\s*challenged/i, /దివ్యాంగుల/],
  },
  {
    serviceId: 'anga-pradakshina',
    serviceName: 'Anga Pradakshina',
    category: 'darshan',
    keywords: [/anga\s*pradakshina/i, /అంగప్రదక్షిణ/],
  },
  {
    serviceId: 'edip-electronic-dip',
    serviceName: 'e-DIP Registration & Results',
    category: 'edip',
    keywords: [/e-?dip/i, /electronic\s*dip/i, /lucky\s*dip/i, /ఈ-?డిప్/, /లక్కీ\s*డిప్/],
  },
  {
    serviceId: 'suprabhatam',
    serviceName: 'Suprabhatam',
    category: 'arjitha_seva',
    keywords: [/suprabhata/i, /సుప్రభాత/],
  },
  {
    serviceId: 'thomala-seva',
    serviceName: 'Thomala Seva',
    category: 'arjitha_seva',
    keywords: [/thomala/i, /తోమాల/],
  },
  {
    serviceId: 'archana',
    serviceName: 'Archana',
    category: 'arjitha_seva',
    keywords: [/\barchana\b/i, /అర్చన/],
  },
  {
    serviceId: 'ashtadala-pada-padmaradhana',
    serviceName: 'Ashtadala Pada Padmaradhana',
    category: 'arjitha_seva',
    keywords: [/ashtadala/i, /అష్టదళ/],
  },
  {
    serviceId: 'kalyanotsavam',
    serviceName: 'Kalyanotsavam',
    category: 'arjitha_seva',
    keywords: [/kalyanotsava/i, /కళ్యాణోత్సవం/],
  },
  {
    serviceId: 'unjal-seva',
    name_ignore: undefined,
    serviceName: 'Unjal Seva',
    category: 'arjitha_seva',
    keywords: [/unjal\s*seva/i, /ఊంజల్\s*సేవ/],
  } as ServiceRule,
  {
    serviceId: 'arjitha-brahmotsavam',
    serviceName: 'Arjitha Brahmotsavam',
    category: 'arjitha_seva',
    keywords: [/arjitha\s*brahmotsavam/i, /ఆర్జిత\s*బ్రహ్మోత్సవం/],
  },
  {
    serviceId: 'sahasra-deepalankara-seva',
    serviceName: 'Sahasra Deepalankara Seva',
    category: 'arjitha_seva',
    keywords: [/sahasra\s*deepalankara/i, /సహస్ర\s*దీపాలంకార/],
  },
  {
    serviceId: 'divya-darshan',
    serviceName: 'Divya Darshan',
    category: 'darshan',
    keywords: [/divya\s*darshan/i, /దివ్య\s*దర్శనం/],
  },
  {
    serviceId: 'sarva-darshan',
    serviceName: 'Sarva Darshan',
    category: 'darshan',
    keywords: [/\bsarva\s*darshan\b/i, /\bdharma\s*darshan\b/i, /సర్వదర్శనం/],
  },
  {
    serviceId: 'visesha-pooja',
    serviceName: 'Visesha Pooja',
    category: 'arjitha_seva',
    keywords: [/visesha\s*pooja/i, /vishesha\s*puja/i, /విశేష\s*పూజ/],
  },
  {
    serviceId: 'virtual-sevas',
    serviceName: 'Virtual Sevas',
    category: 'arjitha_seva',
    keywords: [/virtual\s*seva/i, /వర్చువల్\s*సేవ/],
  },
  {
    serviceId: 'srivari-seva',
    serviceName: 'Srivari Seva',
    category: 'voluntary_seva',
    keywords: [/srivari\s*seva/i, /శ్రీవారి\s*సేవ/],
  },
  {
    serviceId: 'parakamani-seva',
    serviceName: 'Parakamani Seva',
    category: 'voluntary_seva',
    keywords: [/parakamani/i, /పరకామణి/],
  },
  {
    serviceId: 'tirumala-accommodation',
    serviceName: 'Tirumala Accommodation',
    category: 'accommodation',
    keywords: [/tirumala\s*accommodation/i, /tirumala\s*rooms?/i, /తిరుమల\s*వసతి/, /గదుల\s*కోటా/],
  },
  {
    serviceId: 'tirupati-accommodation',
    serviceName: 'Tirupati Accommodation',
    category: 'accommodation',
    keywords: [/tirupati\s*accommodation/i, /srinivasam|madhavam|vishnu\s*nivasam/i, /తిరుపతి\s*వసతి/],
  },
  {
    serviceId: 'special-festival',
    serviceName: 'Special Festival Booking',
    category: 'festival',
    keywords: [
      /brahmotsavam/i,
      /vaikunta\s*ekadashi/i,
      /rathasapthami/i,
      /pavitrotsavam/i,
      /వైకుంఠ\s*ఏకాదశి/,
      /బ్రహ్మోత్సవాలు/,
    ],
  },
];

export class TTDServiceClassifier {
  detectLanguage(text: string): 'en' | 'te' | 'bilingual' {
    const hasTelugu = /[\u0C00-\u0C7F]/.test(text);
    const hasEnglish = /[a-zA-Z]{3,}/.test(text);
    if (hasTelugu && hasEnglish) return 'bilingual';
    if (hasTelugu) return 'te';
    return 'en';
  }

  classify(text: string): ClassificationResult | null {
    const language = this.detectLanguage(text);

    for (const rule of SERVICE_RULES) {
      const matched: string[] = [];
      for (const regex of rule.keywords) {
        const m = text.match(regex);
        if (m) {
          matched.push(m[0]);
        }
      }
      if (matched.length > 0) {
        return {
          serviceId: rule.serviceId,
          serviceName: rule.serviceName,
          category: rule.category,
          language,
          matchedKeywords: matched,
        };
      }
    }

    // Fallback for generic voluntary or arjitha seva mentions
    if (/voluntary|volunteer|స్వచ్ఛంద/i.test(text)) {
      return {
        serviceId: 'voluntary-other',
        serviceName: 'Other Voluntary Opportunities',
        category: 'voluntary_seva',
        language,
        matchedKeywords: ['voluntary'],
      };
    }

    if (/arjitha\s*seva|ఆర్జిత\s*సేవ/i.test(text)) {
      return {
        serviceId: 'kalyanotsavam',
        serviceName: 'Arjitha Sevas (General)',
        category: 'arjitha_seva',
        language,
        matchedKeywords: ['arjitha seva'],
      };
    }

    return null;
  }
}

export const ttdServiceClassifier = new TTDServiceClassifier();
