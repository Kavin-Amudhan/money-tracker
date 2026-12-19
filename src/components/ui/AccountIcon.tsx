import {
  Banknote,
  Coins,
  CreditCard,
  Landmark,
  PiggyBank,
  Wallet,
} from 'lucide-react';
import type { AccountType } from '../../shared/types';

interface AccountIconProps {
  type: AccountType;
  className?: string;
}

export function AccountIcon({ type, className = 'w-4 h-4' }: AccountIconProps) {
  switch (type) {
    case 'upi_bank':
      return <Landmark className={className} />;
    case 'cash':
      return <Banknote className={className} />;
    case 'savings':
      return <PiggyBank className={className} />;
    case 'card':
      return <CreditCard className={className} />;
    case 'wallet':
      return <Wallet className={className} />;
    case 'other':
    default:
      return <Coins className={className} />;
  }
}
