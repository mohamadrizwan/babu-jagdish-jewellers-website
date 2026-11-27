export type JewelleryOption =
  | 'Solitaire Diamond Ring'
  | 'Gold Collection'
  | 'Silver Collection'
  | 'Diamond Collection'
  | 'Bridal Collection';

export interface RegistrationEntry {
  id: string;
  ticketCode: string;
  name: string;
  contact: string;
  address: string;
  favoriteJewellery: JewelleryOption;
  weddingMonth: string;
  source: string;
  deviceToken: string;
  createdAt: string;
  sheetSynced: boolean;
  isWinner: boolean;
  drawnAt: string | null;
}

export interface CampaignSettings {
  spreadsheetId: string;
  spreadsheetName: string;
  sheetTabName: string;
  webhookUrl: string;
  drawDate: string;
  campaignTitle: string;
}

export interface PublicCampaignSummary {
  totalEntries: number;
  drawDate: string;
  campaignTitle: string;
  winner: {
    ticketCode: string;
    name: string;
    maskedContact: string;
    favoriteJewellery: JewelleryOption;
    drawnAt: string;
  } | null;
}
