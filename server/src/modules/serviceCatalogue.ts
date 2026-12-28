import { DatabaseSync } from 'node:sqlite';
import { TTDServiceItem } from '../types/domain.js';

export const DEFAULT_TTD_SERVICES: TTDServiceItem[] = [
  // Darshan
  {
    id: 'sed-300',
    name: '₹300 Special Entry Darshan',
    teluguName: 'రూ.300 ప్రత్యేక ప్రవేశ దర్శనం',
    category: 'darshan',
    description: 'Seeghra Darshanam (Special Entry Darshan) tickets released monthly by TTD.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Usually released around the 24th of each month at 10:00 AM IST for the 3rd subsequent month.',
    enabled: true,
  },
  {
    id: 'ssd-tokens',
    name: 'Slotted Sarva Darshan (SSD)',
    teluguName: 'స్లాటెడ్ సర్వదర్శనం (SSD)',
    category: 'darshan',
    description: 'Free time-slotted Sarva Darshan tokens issued at Tirupati counters or via official announcements.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Issued daily at Tirupati counters or announced via TTD press releases for special days.',
    enabled: true,
  },
  {
    id: 'srivani-darshan',
    name: 'SRIVANI Trust Darshan',
    teluguName: 'శ్రీవాణి ట్రస్ట్ దర్శనం',
    category: 'darshan',
    description: 'Break Darshan privileges for SRIVANI Trust donors.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released monthly around the 23rd at 11:00 AM IST.',
    enabled: true,
  },
  {
    id: 'senior-citizen-darshan',
    name: 'Senior Citizen Darshan',
    teluguName: 'వయోవృద్ధుల దర్శనం',
    category: 'darshan',
    description: 'Special quota for senior citizens (65+ years) and medically assisted pilgrims.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 23rd of each month at 3:00 PM IST.',
    enabled: true,
  },
  {
    id: 'differently-abled-darshan',
    name: 'Differently Abled Darshan',
    teluguName: 'దివ్యాంగుల దర్శనం',
    category: 'darshan',
    description: 'Special quota for physically challenged / differently abled pilgrims.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released alongside Senior Citizen quota around the 23rd at 3:00 PM IST.',
    enabled: true,
  },
  {
    id: 'anga-pradakshina',
    name: 'Anga Pradakshina',
    teluguName: 'అంగప్రదక్షిణ టోకెన్లు',
    category: 'darshan',
    description: 'Sacred Anga Pradakshina tokens at Tirumala temple.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 23rd of each month at 10:00 AM IST.',
    enabled: true,
  },

  // Arjitha Sevas
  {
    id: 'suprabhatam',
    name: 'Suprabhatam',
    teluguName: 'సుప్రభాత సేవ',
    category: 'arjitha_seva',
    description: 'Early morning awakening seva inside Tirumala sanctum (usually via e-DIP lucky dip).',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'e-DIP registration typically opens 18th–20th of each month at 10:00 AM IST.',
    enabled: true,
    requiresEdip: true,
  },
  {
    id: 'thomala-seva',
    name: 'Thomala Seva',
    teluguName: 'తోమాల సేవ',
    category: 'arjitha_seva',
    description: 'Garland decoration seva (typically allotted via e-DIP electronic dip).',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'e-DIP registration typically opens 18th–20th of each month.',
    enabled: true,
    requiresEdip: true,
  },
  {
    id: 'archana',
    name: 'Archana',
    teluguName: 'అర్చన సేవ',
    category: 'arjitha_seva',
    description: 'Recitation of Sahasranama Archana (typically allotted via e-DIP).',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'e-DIP registration typically opens 18th–20th of each month.',
    enabled: true,
    requiresEdip: true,
  },
  {
    id: 'ashtadala-pada-padmaradhana',
    name: 'Ashtadala Pada Padmaradhana',
    teluguName: 'అష్టదళ పాద పద్మారాధన',
    category: 'arjitha_seva',
    description: 'Weekly Tuesday golden lotus worship seva (typically via e-DIP).',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'e-DIP registration typically opens 18th–20th of each month.',
    enabled: true,
    requiresEdip: true,
  },
  {
    id: 'kalyanotsavam',
    name: 'Kalyanotsavam',
    teluguName: 'కళ్యాణోత్సవం',
    category: 'arjitha_seva',
    description: 'Celestial wedding seva of Lord Venkateswara.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 21st of each month at 10:00 AM IST.',
    enabled: true,
  },
  {
    id: 'unjal-seva',
    name: 'Unjal Seva',
    teluguName: 'ఊంజల్ సేవ',
    category: 'arjitha_seva',
    description: 'Swing seva in Tirumala temple.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 21st of each month at 10:00 AM IST.',
    enabled: true,
  },
  {
    id: 'arjitha-brahmotsavam',
    name: 'Arjitha Brahmotsavam',
    teluguName: 'ఆర్జిత బ్రహ్మోత్సవం',
    category: 'arjitha_seva',
    description: 'Daily mini-Brahmotsavam ritual seva.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 21st of each month at 10:00 AM IST.',
    enabled: true,
  },
  {
    id: 'sahasra-deepalankara-seva',
    name: 'Sahasra Deepalankara Seva',
    teluguName: 'సహస్ర దీపాలంకార సేవ',
    category: 'arjitha_seva',
    description: 'Evening thousand-lamp illumination seva.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 21st of each month at 10:00 AM IST.',
    enabled: true,
  },
  {
    id: 'sarva-darshan',
    name: 'Sarva Darshan',
    teluguName: 'సర్వదర్శనం',
    category: 'darshan',
    description: 'Free Dharma Darshan for all devotees via Vaikuntam Queue Complex II (no advance online ticket required).',
    officialUrl: 'https://www.tirumala.org/',
    typicalReleasePattern: 'Walk-in queue at Tirumala Vaikuntam Queue Complex II; wait times vary by crowd.',
    enabled: true,
  },
  {
    id: 'divya-darshan',
    name: 'Divya Darshan',
    teluguName: 'దివ్య దర్శనం',
    category: 'darshan',
    description: 'Free footpath darshan tokens issued to pedestrians walking up Alipiri Mettu or Srivari Mettu.',
    officialUrl: 'https://www.tirumala.org/',
    typicalReleasePattern: 'Issued at Alipiri / Srivari Mettu counters subject to daily quota.',
    enabled: true,
  },
  {
    id: 'visesha-pooja',
    name: 'Visesha Pooja',
    teluguName: 'విశేష పూజ',
    category: 'arjitha_seva',
    description: 'Weekly Monday special ritual seva at Tirumala temple.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released with monthly Arjitha Sevas around the 21st at 10:00 AM IST.',
    enabled: true,
  },
  {
    id: 'virtual-sevas',
    name: 'Virtual Sevas',
    teluguName: 'వర్చువల్ సేవలు',
    category: 'arjitha_seva',
    description: 'Online virtual participation sevas with linked Darshan slot option.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 21st of each month at 3:00 PM IST.',
    enabled: true,
  },

  // Voluntary Service
  {
    id: 'srivari-seva',
    name: 'Srivari Seva',
    teluguName: 'శ్రీవారి సేవ',
    category: 'voluntary_seva',
    description: 'Voluntary service for pilgrims at Tirumala & Tirupati.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 27th of each month (varies by official press release).',
    enabled: true,
  },
  {
    id: 'parakamani-seva',
    name: 'Parakamani Seva',
    teluguName: 'పరకామణి సేవ',
    category: 'voluntary_seva',
    description: 'Voluntary hundi counting service at Tirumala.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Released periodically via official TTD Srivari Seva portal announcements.',
    enabled: true,
  },
  {
    id: 'voluntary-other',
    name: 'Other Voluntary Opportunities',
    teluguName: 'ఇతర స్వచ్ఛంద సేవలు',
    category: 'voluntary_seva',
    description: 'Navaneeta Seva and other officially announced TTD volunteer programs.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'As announced in official TTD press releases.',
    enabled: true,
  },

  // Accommodation, Festivals, e-DIP
  {
    id: 'tirumala-accommodation',
    name: 'Tirumala Accommodation',
    teluguName: 'తిరుమల వసతి గదులు',
    category: 'accommodation',
    description: 'Cottages and guest house rooms on Tirumala hills.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 24th of each month at 3:00 PM IST.',
    enabled: true,
  },
  {
    id: 'tirupati-accommodation',
    name: 'Tirupati Accommodation',
    teluguName: 'తిరుపతి వసతి గదులు',
    category: 'accommodation',
    description: 'Srinivasam, Madhavam, and Vishnu Nivasam rooms in Tirupati.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Typically released around the 24th of each month at 3:00 PM IST.',
    enabled: true,
  },
  {
    id: 'special-festival',
    name: 'Special Festival Booking',
    teluguName: 'ప్రత్యేక ఉత్సవ బుకింగ్స్',
    category: 'festival',
    description: 'Brahmotsavam, Vaikunta Ekadashi, Rathasapthami, and Pavitrotsavam special releases.',
    officialUrl: 'https://news.tirumala.org/',
    typicalReleasePattern: 'Announced 1–2 months prior via official TTD press releases.',
    enabled: true,
  },
  {
    id: 'edip-electronic-dip',
    name: 'e-DIP Registration & Results',
    teluguName: 'ఈ-డిప్ (లక్కీ డిప్) నమోదు & ఫలితాలు',
    category: 'edip',
    description: 'Electronic Dip registration window and allotment result announcements for Suprabhatam, Thomala, Archana, and Ashtadala.',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    typicalReleasePattern: 'Registration 18th–20th; results & payment window 20th–22nd of each month.',
    enabled: true,
    requiresEdip: true,
  },
];

export class ServiceCatalogueManager {
  constructor(private readonly db: DatabaseSync) {
    this.seedDefaults();
  }

  private seedDefaults(): void {
    const insert = this.db.prepare(`
      INSERT OR IGNORE INTO services (
        id, name, telugu_name, category, description, official_url, typical_release_pattern, enabled, requires_edip
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const svc of DEFAULT_TTD_SERVICES) {
      insert.run(
        svc.id,
        svc.name,
        svc.teluguName || null,
        svc.category,
        svc.description,
        svc.officialUrl,
        svc.typicalReleasePattern,
        svc.enabled ? 1 : 0,
        svc.requiresEdip ? 1 : 0
      );
    }
  }

  listServices(): TTDServiceItem[] {
    const rows = this.db.prepare(`SELECT * FROM services ORDER BY category, name`).all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      teluguName: r.telugu_name ? String(r.telugu_name) : undefined,
      category: r.category as TTDServiceItem['category'],
      description: String(r.description),
      officialUrl: String(r.official_url),
      typicalReleasePattern: String(r.typical_release_pattern),
      enabled: Boolean(r.enabled),
      requiresEdip: Boolean(r.requires_edip),
    }));
  }

  toggleService(id: string, enabled: boolean): TTDServiceItem | null {
    this.db.prepare(`UPDATE services SET enabled = ? WHERE id = ?`).run(enabled ? 1 : 0, id);
    return this.listServices().find((s) => s.id === id) || null;
  }
}
