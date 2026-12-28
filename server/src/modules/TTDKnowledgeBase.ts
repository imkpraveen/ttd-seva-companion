export interface KnowledgeArticle {
  id: string;
  category: 'darshan' | 'sevas' | 'booking_rules' | 'accommodation' | 'pilgrim_guidelines' | 'travel';
  title: string;
  summary: string;
  details: string[];
  officialCitation: { title: string; url: string };
  keywords: string[];
}

export const TTD_KNOWLEDGE_BASE: KnowledgeArticle[] = [
  {
    id: 'darshan-overview',
    category: 'darshan',
    title: 'TTD Darshan Categories & Reporting',
    summary: 'Overview of ₹300 Special Entry Darshan, SSD, SRIVANI, Senior Citizen, Differently Abled, and Anga Pradakshina.',
    details: [
      '₹300 Special Entry Darshan (Seeghra Darshanam): Released monthly via official TTD portal; pilgrims report at ATC / Vaikuntam Queue Complex at their allotted slot.',
      'Slotted Sarva Darshan (SSD): Free time-slotted tokens issued at designated Tirupati counters (e.g., Srinivasam, Vishnu Nivasam, Bhudevi Complex).',
      'SRIVANI Trust Darshan: Available to SRIVANI Trust donors (₹10,000 donation per pilgrim + ₹500 break darshan ticket) subject to daily quota.',
      'Senior Citizen (65+) & Differently Abled: Dedicated monthly quota with medical/age proof verification at reporting counter.',
    ],
    officialCitation: {
      title: 'TTD Official Darshan Information',
      url: 'https://www.tirumala.org/',
    },
    keywords: ['darshan', '300', 'sed', 'ssd', 'srivani', 'senior citizen', 'anga pradakshina', 'దర్శనం', 'தரிசனம்'],
  },
  {
    id: 'arjitha-edip',
    category: 'sevas',
    title: 'Arjitha Sevas & e-DIP Electronic Lucky Dip Rules',
    summary: 'How Suprabhatam, Thomala, Archana, Ashtadala, and other Arjitha Sevas are allotted.',
    details: [
      'Suprabhatam, Thomala Seva, Archana, and Ashtadala Pada Padmaradhana are allotted via e-DIP (Electronic Lucky Dip).',
      'Pilgrims register during the announced e-DIP window (typically 18th–20th of the month) without upfront payment.',
      'Selected devotees receive SMS/email notification and must complete payment before the announced payment deadline to confirm tickets.',
      'Kalyanotsavam, Unjal Seva, Arjitha Brahmotsavam, Sahasra Deepalankara Seva, and Virtual Sevas are released on first-come-first-served basis.',
    ],
    officialCitation: {
      title: 'TTD Online Booking Portal',
      url: 'https://ttdevasthanams.ap.gov.in/',
    },
    keywords: ['seva', 'suprabhatam', 'thomala', 'archana', 'kalyanotsavam', 'edip', 'e-dip', 'సేవ', 'சேவை'],
  },
  {
    id: 'booking-rules',
    category: 'booking_rules',
    title: 'Official Booking Rules, ID Proof & Dress Code',
    summary: 'Mandatory ID, cooling-off periods, and traditional dress code enforced by TTD.',
    details: [
      'Carry the original photo ID used during booking (Aadhaar / Passport / Voter ID) at the reporting gate.',
      'Traditional Indian attire is mandatory for Arjitha Sevas, ₹300 Special Entry Darshan, and Anga Pradakshina (Dhoti/Kurta or Pyjama for men; Saree or Salwar Kameez with Dupatta for women).',
      'Never share OTPs, Aadhaar numbers, or passwords with third-party automation tools; always book directly on ttdevasthanams.ap.gov.in.',
    ],
    officialCitation: {
      title: 'TTD Pilgrim Guidelines & Dress Code',
      url: 'https://www.tirumala.org/',
    },
    keywords: ['rules', 'dress code', 'id', 'aadhaar', 'guideline', 'నియమాలు', 'விதிகள்'],
  },
  {
    id: 'accommodation-rules',
    category: 'accommodation',
    title: 'Tirumala & Tirupati Accommodation Guidelines',
    summary: 'Booking rules for Tirumala cottages and Tirupati complexes (Srinivasam, Madhavam, Vishnu Nivasam).',
    details: [
      'Online accommodation quota is released monthly on ttdevasthanams.ap.gov.in for both Tirumala and Tirupati.',
      'Check-in requires the primary devotee with original photo ID; rooms are allotted for 24 hours.',
      'Only one room per devotee account is permitted during a booking cycle.',
    ],
    officialCitation: {
      title: 'TTD Accommodation Portal',
      url: 'https://ttdevasthanams.ap.gov.in/',
    },
    keywords: ['accommodation', 'room', 'cottage', 'tirumala', 'tirupati', 'srinivasam', 'వసతి', 'தங்குமிடம்'],
  },
  {
    id: 'travel-planning',
    category: 'travel',
    title: 'Tirumala Travel & Footpath Planning',
    summary: 'Reaching Tirumala via Tirupati Railway Station, Renigunta, Tirupati Airport, APSRTC buses, and footpaths.',
    details: [
      'By Air: Tirupati Airport (TIR, Renigunta) is ~40 km from Tirumala; APSRTC buses and taxis connect to Tirupati & Tirumala.',
      'By Train: Tirupati (TPTY) and Renigunta Junction (RU) are the primary railheads with frequent APSRTC Saptagiri buses to Tirumala (45–60 min ghat road).',
      'By Foot: Alipiri Mettu (~3,550 steps, ~3–4 hrs) and Srivari Mettu (~2,388 steps, ~1.5–2.5 hrs) footpaths with luggage counters at the base.',
      'Buffer Tip: Plan arrival in Tirupati at least 4–5 hours before your Tirumala reporting time to account for ghat transit and security checks.',
    ],
    officialCitation: {
      title: 'TTD Pilgrim Transport & Footpaths',
      url: 'https://www.tirumala.org/',
    },
    keywords: ['travel', 'train', 'flight', 'bus', 'alipiri', 'srivari mettu', 'plan', 'ప్రయాణం', 'பயணம்'],
  },
];
