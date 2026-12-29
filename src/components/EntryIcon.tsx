import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BriefcaseBusiness,
  CarTaxiFront,
  Clapperboard,
  Gift,
  GraduationCap,
  HandCoins,
  HeartPulse,
  House,
  Laptop,
  PawPrint,
  Plane,
  ShoppingBag,
  ShoppingBasket,
  Sprout,
  UtensilsCrossed,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { TransactionType } from '../types';

/** Matched on the category name so renamed and user-added categories get an icon too. */
const CATEGORY_ICONS: Array<[RegExp, LucideIcon]> = [
  [/grocer|supermarket/i, ShoppingBasket],
  [/food|dining|lunch|dinner|restaurant|cafe|coffee/i, UtensilsCrossed],
  [/transport|taxi|tuk|fuel|petrol|\bbus\b|train|\bcar\b/i, CarTaxiFront],
  [/bill|utilit|electric|water|internet|phone|broadband/i, Zap],
  [/rent|hous|home|mortgage/i, House],
  [/health|medic|pharma|doctor|dental/i, HeartPulse],
  [/shop|cloth/i, ShoppingBag],
  [/school|educat|course|tuition/i, GraduationCap],
  [/entertain|movie|music|subscription/i, Clapperboard],
  [/travel|trip|holiday|flight/i, Plane],
  [/\bpets?\b/i, PawPrint],
  [/gift|donat/i, Gift],
  [/salary|wage|payroll/i, BriefcaseBusiness],
  [/repay|refund|reimburse/i, HandCoins],
  [/dividend|interest|invest/i, Sprout],
  [/freelance|consult|client/i, Laptop],
];

const TYPE_ICONS: Record<TransactionType, LucideIcon> = {
  expense: ArrowUpRight,
  income: ArrowDownLeft,
  transfer: ArrowLeftRight,
  gave: HandCoins,
  got: HandCoins,
  buy: Sprout,
  sell: Sprout,
};

/** Red is kept for problems (over budget, overdue, delete), so ordinary spending is neutral. */
const TYPE_TONES: Record<TransactionType, string> = {
  expense: 'bg-subtle text-ink-secondary',
  income: 'bg-income-soft text-income',
  transfer: 'bg-transfer-soft text-transfer',
  gave: 'bg-transfer-soft text-transfer',
  got: 'bg-transfer-soft text-transfer',
  buy: 'bg-transfer-soft text-transfer',
  sell: 'bg-transfer-soft text-transfer',
};

export function EntryIcon({
  type,
  categoryName = '',
}: {
  type: TransactionType;
  categoryName?: string;
}) {
  const Icon =
    type === 'expense' || type === 'income'
      ? CATEGORY_ICONS.find(([pattern]) => pattern.test(categoryName))?.[1] ?? TYPE_ICONS[type]
      : TYPE_ICONS[type];
  return (
    <span
      className={`size-10 rounded-xl shrink-0 inline-flex items-center justify-center ${TYPE_TONES[type]}`}
    >
      <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
    </span>
  );
}
