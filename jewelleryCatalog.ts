import type { JewelleryOption } from '../types';

export interface JewelleryCatalogItem {
  id: JewelleryOption;
  hindiTag: string;
  subtitle: string;
  craftNote: string;
  image: string;
  whatsappPitch: string;
}

export const HERO_RING_POSTER =
  '/src/assets/images/hero_diamond_ring_1795688740053.jpg';

export const SHOWROOM_BANNER_IMAGE =
  '/src/assets/images/heritage_showroom_banner_1795688741861.jpg';

export const JEWELLERY_OPTIONS: JewelleryCatalogItem[] = [
  {
    id: 'Solitaire Diamond Ring',
    hindiTag: 'Grand Draw Prize',
    subtitle: 'IGI Certified Solitaire · 18K Champagne Gold',
    craftNote: 'Precision-cut facets set in hand-burnished four-prong gallery.',
    image: '/src/assets/images/hero_diamond_ring_1795688740053.jpg',
    whatsappPitch:
      'Namaste {name} ji! Babu Jagdish Jewellers ki taraf se Vivah Utsav mein aapko Solitaire Diamond Rings ka exclusive bridal preview bhej rahe hain. Apna Ticket ID {ticket} showroom par dikhakar special offer aur free ring sizing paayein.',
  },
  {
    id: 'Gold Collection',
    hindiTag: 'BIS 916 HUID Gold',
    subtitle: '22K Hallmarked Necklaces, Chains & Heritage Craft',
    craftNote: 'Pure 916 BIS HUID hallmarked gold ornaments crafted for timeless celebrations.',
    image: '/src/assets/images/heritage_showroom_banner_1795688741861.jpg',
    whatsappPitch:
      'Namaste {name} ji! Babu Jagdish Jewellers ka naya 22K BIS HUID Gold Collection Vivah Utsav par taiyaar hai. Ticket ID {ticket} ke saath making charges par vishesh labh aur 100% old gold exchange value paayein.',
  },
  {
    id: 'Silver Collection',
    hindiTag: '925 & Fine Silver',
    subtitle: 'Handcrafted Payal, Silver Bangles & Puja Articles',
    craftNote: 'Fine filigree anklets, festive silverware, and timeless gifting pieces.',
    image: '/src/assets/images/silver_collection_set_1795693337056.jpg',
    whatsappPitch:
      'Namaste {name} ji! Aapne Vivah Utsav mein hamara Silver Collection pasand kiya hai. Babu Jagdish Jewellers showroom par naye payal, silver bangles aur gift sets par Ticket ID {ticket} ke saath special privilege paayein.',
  },
  {
    id: 'Diamond Collection',
    hindiTag: 'IGI Certified Diamonds',
    subtitle: 'VVS-EF Natural Diamonds · Rings, Bangles & Sets',
    craftNote: 'Contemporary diamond necklaces, kadas, and daily-wear brilliance.',
    image: '/src/assets/images/diamond_bangles_set_1795688741507.jpg',
    whatsappPitch:
      'Namaste {name} ji! Aapki pasand Diamond Collection par Babu Jagdish Jewellers Vivah Utsav mein flat making privilege de raha hai. Showroom visit par apna Pass {ticket} zaroor dikhayein.',
  },
  {
    id: 'Bridal Collection',
    hindiTag: 'Vivah Special',
    subtitle: 'Dulhan Kundan, Polki & Complete Trousseau Sets',
    craftNote: 'Heirloom bridal chokers and rani haars crafted for Indian wedding grandeur.',
    image: '/src/assets/images/bridal_kundan_necklace_1795688741290.jpg',
    whatsappPitch:
      'Namaste {name} ji! Aapne Vivah Utsav mein Bridal Collection pasand kiya hai. Hamare showroom mein naya Dulhan Trousseau Collection aaya hai—aapka Ticket ID {ticket} dikhane par special bridal privilege milega.',
  },
];

export interface GrowthTactic {
  index: string;
  title: string;
  hinglishSummary: string;
  impactMetric: string;
  executionSteps: string[];
}

export const VIVAH_GROWTH_PLAYBOOK: GrowthTactic[] = [
  {
    index: '01',
    title: 'Multi-Location QR Standees with Source Tracking',
    hinglishSummary:
      'Sirf showroom counter par nahi—bridal lehenga boutiques, mehndi artists, banquet halls, aur shaadi card printers ke paas alag QR source links rakhein taaki har jagah se leads aayein.',
    impactMetric: '3x–4x Daily Lead Volume',
    executionSteps: [
      'QR Studio tab se har partner location ke liye alag ?src= link download karein.',
      'Acrylic table standee par likhein: "Scan & Win a Solitaire Diamond Ring — Babu Jagdish Jewellers".',
      'Jo boutique sabse zyada leads bheje, unhe har converted bridal sale par referral incentive dein.',
    ],
  },
  {
    index: '02',
    title: 'Guaranteed Showroom Walk-In Hook (Ticket Dikhao, Offer Paao)',
    hinglishSummary:
      'Customer ko sirf lucky draw ke bharose na chhodein—unke Golden Entry Ticket (BJJ-VU-XXXX) par showroom visit karne par ek instant benefit dein taaki wo turant dukaan aayein.',
    impactMetric: '35%+ Showroom Footfall Conversion',
    executionSteps: [
      'Ticket dikhane par Free Ultrasonic Jewellery Cleaning + Free Gold Karatmeter Purity Check offer karein.',
      'Vivah Utsav bridal booking (Rs. 50,000+) par guaranteed silver coin ya 20% making charge waiver add karein.',
      'Draw date se 7 din pehle reminder WhatsApp bhejein taaki walk-ins peak karein.',
    ],
  },
  {
    index: '03',
    title: 'Favorite Jewellery ke Hisaab se Hyper-Targeted WhatsApp Follow-Up',
    hinglishSummary:
      'Har customer ne form mein apni Favorite Jewellery chuni hai—sabko ek hi message bhejne ke bajay unki pasand ke 4–5 naye designs aur price range bhejein.',
    impactMetric: '2.4x Higher Bridal Inquiry Rate',
    executionSteps: [
      'Google Sheet ko "Favorite Jewellery" column se filter karein (e.g., Bridal Collection vs Solitaire Diamond Ring).',
      'Growth Playbook mein diye ready-made WhatsApp templates use karein aur 30-second reel attach karein.',
      'Wedding Month field dekhkar agle 60 dinon mein shaadi wale families ko pehle call karein.',
    ],
  },
  {
    index: '04',
    title: 'Newspaper Insert, Hoarding & Shaadi Invitation Box QR',
    hinglishSummary:
      'Local wedding season newspaper ads aur showroom carry-bags par QR print karein. Ek family jab bag ghar le jaati hai to rishtedaar bhi scan karke register karte hain.',
    impactMetric: 'Zero Extra Ad Cost per Referral',
    executionSteps: [
      'Har gold/diamond purchase bill ke saath ek chhota "Vivah Utsav Privilege Card" pack karein.',
      'Instagram Reels mein Slow-Motion Diamond Ring video chalakar caption mein registration link aur QR lagayein.',
      'Live Lucky Draw event ko showroom mein Instagram Live par rakhein—is se trust aur agle season ki leads dono badhti hain.',
    ],
  },
];
