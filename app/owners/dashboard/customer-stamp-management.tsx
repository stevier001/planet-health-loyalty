
"use client";

type Customer = {
  id: string;
  name: string;
  email: string;
  stamps?: number;
  allowance?: number | null;
  used?: number | null;
  available?: number | null;
  needsMigration?: boolean;
  legacyStamps?: number | null;
  cardStamps?: number | null;
  cardStampsNeedsMigration?: boolean;
  loyaltyMember: boolean;
  dateOfBirth: string | null;
};

type Props = {
  customers: Customer[];
  onUpdated: (
    customerId: string,
    available: number,
    allowance?: number,
    used?: number
  ) => void;
  onCardStampsUpdated?: (customerId: string, cardStamps: number) => void;
};

export default function CustomerStampManagement(_props: Props) {
  // Legacy six-stamp reward-card adjustments have been retired.
  // Visit Rewards are now earned through genuine staff-recorded visits.
  // Stamp allowance management and all other dashboard features remain separate.
  return null;
}
